import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { FormattedMessage, useIntl } from '../../../util/reactIntl';
import { getTradeState, TRADE_EMAIL_UNVERIFIED } from '../../../util/trades';
import { tradeLabelUrl } from '../../../util/api';
import { transitions as tradeTransitions } from '../../../transactions/transactionProcessTrade';
import useMarketplaceEntities from '../../../util/useMarketplaceEntities';
import {
  fetchTradeDetailsThunk,
  fetchOwnTradeFiguresThunk,
  fetchMemberTradeFiguresThunk,
  acceptTradeThunk,
  requestTradeChangesThunk,
  updateTradeOfferThunk,
  transitionTradeThunk,
  syncTradeShippingThunk,
  cancelTradeThunk,
  clearTradeActionError,
} from '../../../ducks/trades.duck';
import { manageDisableScrolling, openEmailVerificationPrompt } from '../../../ducks/ui.duck';

import {
  AspectRatioWrapper,
  ResponsiveImage,
  NamedLink,
  ExternalLink,
  Modal,
  PrimaryButton,
  SecondaryButton,
  InlineTextButton,
} from '../../../components';
import TradeFigurePicker from '../../../components/TradeFigurePicker/TradeFigurePicker';
import ReviewForm from '../ReviewForm/ReviewForm';
import ShippingPayment from './ShippingPayment';

import css from './TradeSection.module.css';

const NO_IDS = [];
// Focus goes back here when the email reminder that Accept opened closes
const ACCEPT_BUTTON_ID = 'TradeAccept';
const NEGOTIATION_STATES = ['requested', 'changes-requested'];
const ENDED_BEFORE_ACCEPT_STATES = ['declined', 'withdrawn', 'expired'];
const PARCEL_STATES = [
  'label-ready',
  'in-transit',
  'delivered',
  'problem-reported',
  'received',
  'reviewed',
  'completed',
];

// Before the labels: a member can still cancel
const PAYMENT_STATES = ['awaiting-payment', 'shipping-paid'];
// Ended before shipping: card holds are released
const ENDED_BEFORE_SHIPPING_STATES = ['payment-expired', 'cancelled'];
// The sender may still need the label
const LABEL_STATES = ['label-ready', 'in-transit'];

const PAID_STATES = [
  'shipping-paid',
  'label-ready',
  'in-transit',
  'delivered',
  'problem-reported',
  'received',
  'reviewed',
  'completed',
];

const FigureCard = ({ labelId, listing }) => {
  const title = listing?.attributes?.title;
  const image = listing?.images?.[0];
  const content = (
    <>
      <AspectRatioWrapper className={css.figureImage} width={1} height={1}>
        {image ? (
          <ResponsiveImage
            rootClassName={css.image}
            alt={title}
            image={image}
            variants={['listing-card', 'listing-card-2x']}
            sizes="120px"
          />
        ) : null}
      </AspectRatioWrapper>
      <span className={css.figureTitle}>{title || '…'}</span>
    </>
  );
  return (
    <div className={css.figure}>
      <p className={css.figureLabel}>
        <FormattedMessage id={labelId} />
      </p>
      {listing ? (
        <NamedLink
          className={css.figureLink}
          name="ListingPageCanonical"
          params={{ id: listing.id.uuid }}
        >
          {content}
        </NamedLink>
      ) : (
        <div className={css.figureLink}>{content}</div>
      )}
    </div>
  );
};

const ActionError = ({ error }) =>
  error ? (
    <p className={css.error} role="alert">
      <FormattedMessage id={`TradeSection.error.${error.code}`} />
    </p>
  ) : null;

// The requester's or the owner's choice of figure while negotiating
const FigureChoice = props => {
  const {
    figures,
    highlightId,
    submitTextId,
    optional = false,
    inProgress,
    onSubmit,
    onCancel,
    emptyMessage,
  } = props;
  const [selectedId, setSelectedId] = useState(null);
  return (
    <div className={css.choice}>
      {figures.length > 0 ? (
        <TradeFigurePicker
          name="trade-figure-choice"
          figures={figures}
          selectedId={selectedId}
          onSelect={setSelectedId}
          highlightId={highlightId}
          disabled={inProgress}
        />
      ) : (
        <p className={css.note}>
          {emptyMessage || <FormattedMessage id="TradeSection.noFiguresToChoose" />}
        </p>
      )}
      <div className={css.buttons}>
        <PrimaryButton
          type="button"
          onClick={() => onSubmit(selectedId)}
          disabled={!optional && !selectedId}
          inProgress={inProgress}
        >
          <FormattedMessage id={submitTextId} />
        </PrimaryButton>
        {onCancel ? (
          <InlineTextButton type="button" onClick={onCancel}>
            <FormattedMessage id="TradeSection.cancel" />
          </InlineTextButton>
        ) : null}
      </div>
    </div>
  );
};

/**
 * Negotiation: the owner accepts, declines or asks for a different figure; the requester waits,
 * updates the offer or withdraws.
 */
const Negotiation = props => {
  const { transaction, isOwner, tradeState, requestedListingId, otherName } = props;
  const dispatch = useDispatch();
  const { actionInProgress, actionError, ownFigureIds, memberFigureIdsByUserId } = useSelector(
    state => state.trades
  );
  const requesterId = transaction.customer?.id?.uuid;
  // The figure on offer now isn't a different one, so neither picker lists it
  const offeredId = transaction.attributes.metadata?.offeredListingId;
  const notOffered = figure => figure.id.uuid !== offeredId;
  const ownFigures = useMarketplaceEntities('ownListing', ownFigureIds).filter(notOffered);
  const requesterFigures = useMarketplaceEntities(
    'listing',
    memberFigureIdsByUserId[requesterId] || NO_IDS
  ).filter(notOffered);
  const [isAskingForChanges, setIsAskingForChanges] = useState(false);
  const isRequested = tradeState === 'requested';
  const isChangesRequested = tradeState === 'changes-requested';

  useEffect(() => {
    if (!isOwner && isChangesRequested) {
      dispatch(fetchOwnTradeFiguresThunk());
    }
  }, [dispatch, isOwner, isChangesRequested]);

  const txId = transaction.id.uuid;
  // The trade shown here, null once it's gone: an answer that comes after the member has moved on
  // doesn't open the email reminder over another page
  const shownTradeIdRef = useRef(null);
  useEffect(() => {
    shownTradeIdRef.current = txId;
    return () => {
      shownTradeIdRef.current = null;
    };
  }, [txId]);

  const run = (thunk, returnFocusId) =>
    dispatch(thunk)
      .unwrap()
      .catch(e => {
        // Accepting needs a verified email address: the reminder shows how to verify it
        if (e?.code === TRADE_EMAIL_UNVERIFIED && shownTradeIdRef.current === txId) {
          dispatch(openEmailVerificationPrompt({ returnFocusId }));
        }
      });
  const transition = name =>
    run(transitionTradeThunk({ transactionId: transaction.id, transition: name }));

  if (isOwner && isRequested) {
    if (isAskingForChanges) {
      return (
        <div className={css.block}>
          <p className={css.text}>
            <FormattedMessage id="TradeSection.askForChangesInfo" values={{ otherName }} />
          </p>
          <FigureChoice
            figures={requesterFigures}
            optional
            submitTextId="TradeSection.sendChangeRequest"
            inProgress={actionInProgress === 'requestChanges'}
            onSubmit={requestedId =>
              run(
                requestTradeChangesThunk({ transactionId: txId, requestedListingId: requestedId })
              )
            }
            onCancel={() => setIsAskingForChanges(false)}
          />
          <ActionError error={actionError} />
        </div>
      );
    }
    return (
      <div className={css.block}>
        <p className={css.text}>
          <FormattedMessage id="TradeSection.ownerRequestedInfo" values={{ otherName }} />
        </p>
        <div className={css.buttons}>
          <PrimaryButton
            id={ACCEPT_BUTTON_ID}
            type="button"
            onClick={() => run(acceptTradeThunk(txId), ACCEPT_BUTTON_ID)}
            inProgress={actionInProgress === 'accept'}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.accept" />
          </PrimaryButton>
          <SecondaryButton
            type="button"
            onClick={() => {
              dispatch(clearTradeActionError());
              dispatch(fetchMemberTradeFiguresThunk(requesterId));
              setIsAskingForChanges(true);
            }}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.askForChanges" />
          </SecondaryButton>
          <InlineTextButton
            type="button"
            className={css.declineButton}
            onClick={() => transition(tradeTransitions.DECLINE)}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.decline" />
          </InlineTextButton>
        </div>
        <ActionError error={actionError} />
      </div>
    );
  }

  if (!isOwner && isChangesRequested) {
    return (
      <div className={css.block}>
        <p className={css.text}>
          <FormattedMessage id="TradeSection.requesterChangesInfo" values={{ otherName }} />
        </p>
        <FigureChoice
          figures={ownFigures}
          highlightId={requestedListingId}
          submitTextId="TradeSection.updateOffer"
          emptyMessage={
            <>
              <FormattedMessage id="TradeSection.noOtherFigure" />{' '}
              <NamedLink name="NewListingPage">
                <FormattedMessage id="TradeSection.addFigure" />
              </NamedLink>
            </>
          }
          inProgress={actionInProgress === 'updateOffer'}
          onSubmit={offeredListingId =>
            run(updateTradeOfferThunk({ transactionId: txId, offeredListingId }))
          }
        />
        <InlineTextButton
          type="button"
          className={css.declineButton}
          onClick={() => transition(tradeTransitions.WITHDRAW_AFTER_CHANGES_REQUESTED)}
          disabled={!!actionInProgress}
        >
          <FormattedMessage id="TradeSection.withdraw" />
        </InlineTextButton>
        <ActionError error={actionError} />
      </div>
    );
  }

  if (isRequested || isChangesRequested) {
    // Waiting for the other member
    const withdrawOrDecline = isOwner
      ? tradeTransitions.DECLINE_AFTER_CHANGES_REQUESTED
      : tradeTransitions.WITHDRAW;
    return (
      <div className={css.block}>
        <p className={css.text}>
          <FormattedMessage
            id={isOwner ? 'TradeSection.ownerWaitingInfo' : 'TradeSection.requesterWaitingInfo'}
            values={{ otherName }}
          />
        </p>
        <InlineTextButton
          type="button"
          className={css.declineButton}
          onClick={() => transition(withdrawOrDecline)}
          disabled={!!actionInProgress}
        >
          <FormattedMessage id={isOwner ? 'TradeSection.decline' : 'TradeSection.withdraw'} />
        </InlineTextButton>
        <ActionError error={actionError} />
      </div>
    );
  }
  return null;
};

/**
 * One parcel of the trade: its status and, for the member it comes to, confirming receipt,
 * reporting a problem and reviewing the sender.
 */
const Parcel = props => {
  const { tradeId, parcelTx, figure, isIncoming, otherName } = props;
  const dispatch = useDispatch();
  const { actionInProgress, actionError } = useSelector(state => state.trades);
  const state = getTradeState(parcelTx);
  const tracking = parcelTx?.attributes?.metadata?.label;
  const run = (transition, params) =>
    dispatch(transitionTradeThunk({ transactionId: parcelTx.id, transition, params }))
      .unwrap()
      .catch(() => null);
  const t = tradeTransitions;
  const canConfirm = isIncoming && ['in-transit', 'delivered'].includes(state);
  const showLabel = !isIncoming && LABEL_STATES.includes(state) && !!tracking?.trackingNumber;
  const canReview = isIncoming && state === 'received';
  const fromInTransit = state === 'in-transit';

  return (
    <div className={css.parcel}>
      <p className={css.parcelTitle}>
        <FormattedMessage
          id={isIncoming ? 'TradeSection.parcelIncoming' : 'TradeSection.parcelOutgoing'}
          values={{ figure: figure?.attributes?.title || '…', otherName }}
        />
      </p>
      <p className={css.parcelStatus}>
        <FormattedMessage
          id={`TradeSection.parcelStatus.${state || 'unknown'}`}
          values={{ otherName, direction: isIncoming ? 'incoming' : 'outgoing' }}
        />
      </p>
      {tracking?.trackingNumber ? (
        <p className={css.note}>
          <FormattedMessage id="TradeSection.tracking" />{' '}
          {tracking.trackingUrl ? (
            <a href={tracking.trackingUrl} target="_blank" rel="noopener noreferrer">
              {tracking.trackingNumber}
            </a>
          ) : (
            tracking.trackingNumber
          )}
        </p>
      ) : null}
      {showLabel ? (
        <p className={css.note}>
          <ExternalLink href={tradeLabelUrl(tradeId)} className={css.labelLink}>
            <FormattedMessage id="TradeSection.printLabel" />
          </ExternalLink>
        </p>
      ) : null}
      {canConfirm ? (
        <div className={css.buttons}>
          <PrimaryButton
            type="button"
            onClick={() => run(fromInTransit ? t.MARK_RECEIVED_FROM_IN_TRANSIT : t.MARK_RECEIVED)}
            inProgress={actionInProgress === 'transition'}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.markReceived" />
          </PrimaryButton>
          <InlineTextButton
            type="button"
            className={css.declineButton}
            onClick={() => run(fromInTransit ? t.REPORT_PROBLEM_FROM_IN_TRANSIT : t.REPORT_PROBLEM)}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.reportProblem" />
          </InlineTextButton>
        </div>
      ) : null}
      {canReview ? (
        <ReviewForm
          formId={`TradeReviewForm.${parcelTx.id.uuid}`}
          onSubmit={({ reviewRating, reviewContent }) =>
            run(t.REVIEW_BY_CUSTOMER, { reviewRating: Number(reviewRating), reviewContent })
          }
          reviewSent={false}
          sendReviewInProgress={actionInProgress === 'transition'}
          sendReviewError={null}
        />
      ) : null}
      {actionError?.action === 'transition' ? <ActionError error={actionError} /> : null}
    </div>
  );
};

// Either member can cancel until the labels exist. The confirmation opens in a modal.
const CANCEL_MODAL_ID = 'TradeCancelModal';
const CANCEL_BUTTON_ID = 'TradeCancelOpen';

const CancelTrade = ({ tradeId }) => {
  const intl = useIntl();
  const dispatch = useDispatch();
  const { actionInProgress, actionError } = useSelector(state => state.trades);
  const [isOpen, setIsOpen] = useState(false);
  const onManageDisableScrolling = useCallback(
    (componentId, disableScrolling) =>
      dispatch(manageDisableScrolling(componentId, disableScrolling)),
    [dispatch]
  );
  // The trade then leaves the payment step, and this modal with it
  const cancel = () =>
    dispatch(cancelTradeThunk(tradeId))
      .unwrap()
      .catch(() => null);

  return (
    <div className={css.cancel}>
      <InlineTextButton
        id={CANCEL_BUTTON_ID}
        type="button"
        className={css.declineButton}
        onClick={() => setIsOpen(true)}
      >
        <FormattedMessage id="TradeSection.cancelTrade" />
      </InlineTextButton>
      <Modal
        id={CANCEL_MODAL_ID}
        containerClassName={css.modalContainer}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        onManageDisableScrolling={onManageDisableScrolling}
        focusElementId={CANCEL_BUTTON_ID}
        usePortal
        closeButtonMessage={intl.formatMessage({ id: 'TradeSection.shipping.close' })}
      >
        <h2 className={css.modalTitle}>
          <FormattedMessage id="TradeSection.cancelTitle" />
        </h2>
        <p className={css.note}>
          <FormattedMessage id="TradeSection.cancelConfirm" />
        </p>
        <div className={css.modalButtons}>
          <SecondaryButton
            type="button"
            onClick={cancel}
            inProgress={actionInProgress === 'cancel'}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.cancelYes" />
          </SecondaryButton>
          <InlineTextButton
            type="button"
            className={css.declineButton}
            onClick={() => setIsOpen(false)}
            disabled={!!actionInProgress}
          >
            <FormattedMessage id="TradeSection.cancelNo" />
          </InlineTextButton>
        </div>
        {actionError?.action === 'cancel' ? <ActionError error={actionError} /> : null}
      </Modal>
    </div>
  );
};

/**
 * Where the trade stands for this member, from both parcels. Parcel 1 (the trade) takes the
 * owner's figure to the requester, parcel 2 (the shipment) the other way.
 *
 * @param {Object} params
 * @param {Object} params.transaction The trade (T1)
 * @param {boolean} params.isOwner The member owns the wanted figure
 * @param {Object} [params.shipmentTx] The linked shipment (T2), once loaded
 * @returns {Object}
 */
const tradeViewOf = ({ transaction, isOwner, shipmentTx }) => {
  const tradeState = getTradeState(transaction);
  const incomingTx = isOwner ? shipmentTx : transaction;
  const outgoingTx = isOwner ? transaction : shipmentTx;
  const incomingState = getTradeState(incomingTx);
  const outgoingState = getTradeState(outgoingTx);
  const isNegotiating = NEGOTIATION_STATES.includes(tradeState);
  const isAccepted = !isNegotiating && !ENDED_BEFORE_ACCEPT_STATES.includes(tradeState);
  const isPaying = isAccepted && PAYMENT_STATES.includes(incomingState);
  const labelsDue = incomingState === 'shipping-paid' && outgoingState === 'shipping-paid';
  const hasLabelError = [incomingTx, outgoingTx].some(tx => !!tx?.attributes?.metadata?.labelError);
  const endedBeforeShipping = ENDED_BEFORE_SHIPPING_STATES.includes(incomingState);
  const myHold = incomingTx?.attributes?.metadata?.shippingPayment;
  return {
    tradeState,
    incomingTx,
    outgoingTx,
    isNegotiating,
    isPaying,
    mustPay: isPaying && incomingState === 'awaiting-payment',
    iHavePaid: PAID_STATES.includes(incomingState),
    otherHasPaid: PAID_STATES.includes(outgoingState),
    canCancel: isPaying && PAYMENT_STATES.includes(outgoingState),
    labelsDue,
    labelProblem: labelsDue && hasLabelError,
    holdReleased: endedBeforeShipping && !!myHold?.releasedAt,
    holdToRelease: endedBeforeShipping && !!myHold && !myHold.releasedAt,
    parcelsStarted: PARCEL_STATES.includes(incomingState),
  };
};

// The offered figure and the linked shipment, loaded again when the trade moves on, e.g. a new
// offer, or the shipment after accepting
const useTradeDetails = transaction => {
  const dispatch = useDispatch();
  const tradeId = transaction.id.uuid;
  const lastTransition = transaction.attributes.lastTransition;
  const details = useSelector(state => state.trades.detailsByTradeId[tradeId]) || {};
  const [offeredListing] = useMarketplaceEntities('listing', [details.offeredListingId]);
  const [shipmentTx] = useMarketplaceEntities('transaction', [details.shipmentId]);

  useEffect(() => {
    dispatch(fetchTradeDetailsThunk(transaction));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, tradeId, lastTransition]);

  return { offeredListing, shipmentTx };
};

// Sharetribe doesn't tell the server when a trade expires, and a label purchase can fail: when the
// page shows either, the server brings the trade up to date (labels, or released holds)
const useShippingSync = (tradeId, needsSync) => {
  const dispatch = useDispatch();
  useEffect(() => {
    if (needsSync) {
      dispatch(syncTradeShippingThunk({ transactionId: tradeId }))
        .unwrap()
        .catch(() => null);
    }
  }, [dispatch, needsSync, tradeId]);
};

// Where both payments stand, then the labels once both are in
const ShippingNotices = ({ view, otherName }) => (
  <>
    {view.isPaying ? (
      <p className={css.note}>
        <FormattedMessage
          id={view.iHavePaid ? 'TradeSection.youPaid' : 'TradeSection.youHaveNotPaid'}
        />{' '}
        <FormattedMessage
          id={view.otherHasPaid ? 'TradeSection.otherPaid' : 'TradeSection.otherHasNotPaid'}
          values={{ otherName }}
        />
      </p>
    ) : null}
    {view.labelsDue ? (
      <p className={css.note}>
        <FormattedMessage
          id={view.labelProblem ? 'TradeSection.labelProblem' : 'TradeSection.makingLabels'}
        />
      </p>
    ) : null}
  </>
);

/**
 * The trade's section on the trade page (T1): both figures, the negotiation, and once accepted,
 * shipping: payments, then both parcels. The linked shipment (T2) is loaded from the trade's
 * metadata; it has no page of its own.
 *
 * @component
 * @param {Object} props
 * @param {Object} props.transaction The trade (T1), with listing, customer and provider
 * @param {'customer'|'provider'} props.transactionRole
 * @returns {JSX.Element}
 */
const TradeSection = props => {
  const { transaction, transactionRole } = props;
  const dispatch = useDispatch();
  const tradeId = transaction.id.uuid;
  const metadata = transaction.attributes.metadata || {};

  // The last action's error is shared by every trade. One left from another trade, or from before
  // the member came back to this one (e.g. after verifying their email address), is stale; errors
  // from actions on this page come after this runs.
  useEffect(() => {
    dispatch(clearTradeActionError());
  }, [dispatch, tradeId]);

  const { offeredListing, shipmentTx } = useTradeDetails(transaction);

  const isOwner = transactionRole === 'provider';
  const otherParty = isOwner ? transaction.customer : transaction.provider;
  const otherName = otherParty?.attributes?.profile?.displayName || '';
  // Until the details load again after a new offer, the old figure isn't shown
  const offeredFigure =
    offeredListing?.id?.uuid === metadata.offeredListingId ? offeredListing : null;
  const incomingFigure = isOwner ? offeredFigure : transaction.listing;
  const outgoingFigure = isOwner ? transaction.listing : offeredFigure;
  const view = tradeViewOf({ transaction, isOwner, shipmentTx });
  useShippingSync(tradeId, view.labelsDue || view.holdToRelease);

  return (
    <section className={css.root}>
      <div className={css.figures}>
        <FigureCard labelId="TradeSection.youGet" listing={incomingFigure} />
        <span className={css.swap} aria-hidden="true">
          ⇄
        </span>
        <FigureCard labelId="TradeSection.youGive" listing={outgoingFigure} />
      </div>

      {view.isNegotiating ? (
        <Negotiation
          transaction={transaction}
          isOwner={isOwner}
          tradeState={view.tradeState}
          requestedListingId={metadata.requestedListingId}
          otherName={otherName}
        />
      ) : null}

      {view.mustPay ? (
        <ShippingPayment
          transaction={transaction}
          otherName={otherName}
          otherHasPaid={view.otherHasPaid}
        />
      ) : null}

      <ShippingNotices view={view} otherName={otherName} />

      {view.canCancel ? <CancelTrade tradeId={tradeId} /> : null}

      {view.holdReleased ? (
        <p className={css.note}>
          <FormattedMessage id="TradeSection.holdReleased" />
        </p>
      ) : null}

      {view.parcelsStarted ? (
        <div className={css.parcels}>
          <Parcel
            tradeId={tradeId}
            parcelTx={view.outgoingTx}
            figure={outgoingFigure}
            isIncoming={false}
            otherName={otherName}
          />
          <Parcel
            tradeId={tradeId}
            parcelTx={view.incomingTx}
            figure={incomingFigure}
            isIncoming
            otherName={otherName}
          />
        </div>
      ) : null}
    </section>
  );
};

export default TradeSection;
