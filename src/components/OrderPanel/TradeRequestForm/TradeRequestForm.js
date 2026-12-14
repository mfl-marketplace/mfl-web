import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useHistory, useLocation } from 'react-router-dom';

import { useRouteConfiguration } from '../../../context/routeConfigurationContext';
import { FormattedMessage } from '../../../util/reactIntl';
import { createResourceLocatorString } from '../../../util/routes';
import { getShipToAddress } from '../../../util/shippingAddress';
import {
  TRADE_NOT_MEMBER,
  TRADE_ALLOWANCE_USED,
  TRADE_ADDRESS_MISSING,
  TRADE_EMAIL_UNVERIFIED,
} from '../../../util/trades';
import useMarketplaceEntities from '../../../util/useMarketplaceEntities';
import {
  fetchOwnTradeFiguresThunk,
  requestTradeThunk,
  clearTradeActionError,
} from '../../../ducks/trades.duck';
import { openEmailVerificationPrompt } from '../../../ducks/ui.duck';

import NamedLink from '../../NamedLink/NamedLink';
import { PrimaryButton } from '../../Button/Button';
import TradeFigurePicker from '../../TradeFigurePicker/TradeFigurePicker';

import css from './TradeRequestForm.module.css';

// Focus goes back here when the email reminder that this button opened closes
const SUBMIT_BUTTON_ID = 'TradeRequestSubmit';

// Where the member can fix what stops them from trading
const FIX_LINKS = {
  [TRADE_NOT_MEMBER]: 'ManageSubscriptionPage',
  [TRADE_ALLOWANCE_USED]: 'ManageSubscriptionPage',
  [TRADE_ADDRESS_MISSING]: 'ShippingAddressPage',
  [TRADE_EMAIL_UNVERIFIED]: 'ContactDetailsPage',
};

const TradeError = ({ code }) => {
  const fixPage = FIX_LINKS[code];
  return (
    <p className={css.error} role="alert">
      <FormattedMessage id={`TradeRequestForm.error.${code}`} />{' '}
      {fixPage ? (
        <NamedLink name={fixPage}>
          <FormattedMessage id={`TradeRequestForm.fix.${code}`} />
        </NamedLink>
      ) : null}
    </p>
  );
};

// Stops the member before they try: no plan or no ship-to address
const getBlocker = currentUser => {
  const metadata = currentUser?.attributes?.profile?.metadata || {};
  if (!(metadata.tradesPerMonth > 0)) {
    return TRADE_NOT_MEMBER;
  }
  return getShipToAddress(currentUser) ? null : TRADE_ADDRESS_MISSING;
};

/**
 * The listing page's order form for trade listings: the member picks one of their own figures to
 * offer and sends a trade request. The server checks the membership, allowance, address and
 * figures (server/api/trades/request-trade.js).
 *
 * @component
 * @param {Object} props
 * @param {Object} props.listing The wanted figure
 * @param {boolean} props.isOwnListing
 * @param {number} [props.currentStock]
 * @returns {JSX.Element}
 */
const TradeRequestForm = props => {
  const { listing, isOwnListing, currentStock } = props;
  const dispatch = useDispatch();
  const history = useHistory();
  const location = useLocation();
  const routeConfiguration = useRouteConfiguration();

  const isAuthenticated = useSelector(state => state.auth.isAuthenticated);
  const currentUser = useSelector(state => state.user.currentUser);
  const { ownFigureIds, fetchOwnFiguresInProgress, actionInProgress, actionError } = useSelector(
    state => state.trades
  );
  const figures = useMarketplaceEntities('ownListing', ownFigureIds);
  const [offeredListingId, setOfferedListingId] = useState(null);
  const listingId = listing.id.uuid;

  const isTradeable = !isOwnListing && currentStock !== 0;
  const blocker = currentUser ? getBlocker(currentUser) : null;

  useEffect(() => {
    if (isAuthenticated && isTradeable) {
      dispatch(clearTradeActionError());
      dispatch(fetchOwnTradeFiguresThunk());
    }
  }, [dispatch, isAuthenticated, isTradeable]);

  if (isOwnListing) {
    return (
      <p className={css.note}>
        <FormattedMessage id="TradeRequestForm.ownListing" />
      </p>
    );
  }
  if (currentStock === 0) {
    return (
      <p className={css.note}>
        <FormattedMessage id="TradeRequestForm.inAnotherTrade" />
      </p>
    );
  }
  if (!isAuthenticated) {
    return (
      <NamedLink
        className={css.loginLink}
        name="LoginPage"
        to={{ state: { from: `${location.pathname}${location.search}${location.hash}` } }}
      >
        <FormattedMessage id="TradeRequestForm.logIn" />
      </NamedLink>
    );
  }
  if (blocker) {
    return <TradeError code={blocker} />;
  }

  const requestInProgress = actionInProgress === 'request';
  const requestError = actionError?.action === 'request' ? actionError : null;
  const selectedId = figures.some(f => f.id.uuid === offeredListingId) ? offeredListingId : null;

  const handleRequest = () => {
    // An answer that comes after the member has left this page doesn't open the email reminder
    // over another one. The page is checked rather than this form, which is drawn again when the
    // phone order panel closes.
    const requestedFrom = history.location.pathname;
    dispatch(requestTradeThunk({ listingId, offeredListingId: selectedId }))
      .unwrap()
      .then(({ transactionId }) => {
        history.push(
          createResourceLocatorString('OrderDetailsPage', routeConfiguration, { id: transactionId })
        );
      })
      .catch(e => {
        // Requests need a verified email address: the reminder shows how to verify it
        if (e?.code === TRADE_EMAIL_UNVERIFIED && history.location.pathname === requestedFrom) {
          dispatch(openEmailVerificationPrompt({ returnFocusId: SUBMIT_BUTTON_ID }));
        }
      });
  };

  return (
    <div className={css.root}>
      <p className={css.heading}>
        <FormattedMessage id="TradeRequestForm.pickFigure" />
      </p>
      {fetchOwnFiguresInProgress && figures.length === 0 ? (
        <p className={css.note}>
          <FormattedMessage id="TradeRequestForm.loadingFigures" />
        </p>
      ) : figures.length === 0 ? (
        <p className={css.note}>
          <FormattedMessage id="TradeRequestForm.noFigures" />{' '}
          <NamedLink name="NewListingPage">
            <FormattedMessage id="TradeRequestForm.addFigure" />
          </NamedLink>
        </p>
      ) : (
        <TradeFigurePicker
          name={`offer-for-${listing.id.uuid}`}
          figures={figures}
          selectedId={selectedId}
          onSelect={setOfferedListingId}
          disabled={requestInProgress}
        />
      )}
      {requestError ? <TradeError code={requestError.code} /> : null}
      <PrimaryButton
        id={SUBMIT_BUTTON_ID}
        className={css.submit}
        type="button"
        onClick={handleRequest}
        disabled={!selectedId}
        inProgress={requestInProgress}
      >
        <FormattedMessage id="TradeRequestForm.submit" />
      </PrimaryButton>
      <p className={css.finePrint}>
        <FormattedMessage id="TradeRequestForm.finePrint" />
      </p>
    </div>
  );
};

export default TradeRequestForm;
