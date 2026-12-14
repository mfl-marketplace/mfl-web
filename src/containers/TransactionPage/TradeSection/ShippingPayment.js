import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { useConfiguration } from '../../../context/configurationContext';
import { FormattedMessage, useIntl } from '../../../util/reactIntl';
import { formatMoney } from '../../../util/currency';
import { types as sdkTypes } from '../../../util/sdkLoader';
import { STRIPE_JS_LOADED_EVENT } from '../../../util/includeScripts';
import {
  formatAddressLines,
  getShipToAddress,
  getShipFromAddress,
} from '../../../util/shippingAddress';
import {
  quoteTradeShippingThunk,
  payTradeShippingThunk,
  syncTradeShippingThunk,
} from '../../../ducks/trades.duck';
import { manageDisableScrolling } from '../../../ducks/ui.duck';

import { Modal, PrimaryButton, InlineTextButton, ShippingAddressTabs } from '../../../components';

import css from './TradeSection.module.css';

const { Money } = sdkTypes;

const oneLine = address =>
  address ? [address.name, ...formatAddressLines(address)].filter(Boolean).join(', ') : null;

// Stripe.js, once the template's script has loaded
const useStripe = publishableKey => {
  const [stripe, setStripe] = useState(null);
  useEffect(() => {
    if (!publishableKey || typeof window === 'undefined') {
      return undefined;
    }
    const init = () => {
      if (window.Stripe) {
        setStripe(current => current || window.Stripe(publishableKey));
      }
    };
    init();
    window.addEventListener(STRIPE_JS_LOADED_EVENT, init);
    return () => window.removeEventListener(STRIPE_JS_LOADED_EVENT, init);
  }, [publishableKey]);
  return stripe;
};

// Stripe's Payment Element in "deferred" mode: it collects the card (or offers the one saved with
// the membership) before any payment exists. The server makes the payment from a
// ConfirmationToken, at the price it checks then.
const usePaymentElement = ({
  stripe,
  mountRef,
  amount,
  customerSessionClientSecret,
  paymentMethodConfiguration,
  color,
}) => {
  const elementsRef = useRef(null);
  const [isReady, setIsReady] = useState(false);
  const canMount = !!stripe && !!customerSessionClientSecret && amount > 0;

  useEffect(() => {
    if (!canMount || !mountRef.current || elementsRef.current) {
      return undefined;
    }
    // The server's card-only payment method configuration: the hold uses the same one, as
    // Stripe requires. The server refuses anything but a card anyway.
    const elements = stripe.elements({
      mode: 'payment',
      amount,
      currency: 'usd',
      captureMethod: 'manual',
      ...(paymentMethodConfiguration ? { paymentMethodConfiguration } : {}),
      customerSessionClientSecret,
      appearance: { theme: 'stripe', variables: color ? { colorPrimary: color } : {} },
    });
    const paymentElement = elements.create('payment', {
      layout: 'tabs',
      // Members are in the US
      defaultValues: { billingDetails: { address: { country: 'US' } } },
    });
    paymentElement.on('ready', () => setIsReady(true));
    paymentElement.mount(mountRef.current);
    elementsRef.current = elements;
    return () => {
      paymentElement.destroy();
      elementsRef.current = null;
      setIsReady(false);
    };
    // The element is made once; a new price only updates its amount (below)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canMount]);

  useEffect(() => {
    if (elementsRef.current && amount > 0) {
      elementsRef.current.update({ amount });
    }
  }, [amount]);

  return { elementsRef, isReady };
};

const errorMessageId = code =>
  [
    'trade-payment-closed',
    'trade-card-required',
    'trade-payment-invalid',
    'trade-card-declined',
    'trade-price-changed',
    'trade-no-shipping-rate',
    'trade-other-address-missing',
    'trade-shipping-not-configured',
  ].includes(code)
    ? `TradeSection.shipping.error.${code}`
    : `TradeSection.error.${code || 'trade-failed'}`;

const formatCents = (intl, cents, currency) =>
  formatMoney(intl, new Money(cents, (currency || 'usd').toUpperCase()));

// The price of the member's parcel. It depends on where the parcel goes: asked again when the
// ship-to address changes.
const useShippingQuote = (tradeId, shipToLine) => {
  const dispatch = useDispatch();
  const [quoted, setQuoted] = useState(null);
  const [quoteErrorCode, setQuoteErrorCode] = useState(null);

  useEffect(() => {
    if (!shipToLine) {
      return;
    }
    setQuoteErrorCode(null);
    dispatch(quoteTradeShippingThunk(tradeId))
      .unwrap()
      .then(result => setQuoted(result))
      .catch(e => setQuoteErrorCode(e?.code || 'trade-failed'));
  }, [dispatch, tradeId, shipToLine]);

  return { quoted, setQuoted, quoteErrorCode };
};

// Collects the card, has the server hold the price, and runs the bank's check when it asks for
// one. Returns Stripe.js's message when the card can't be used, null once paid; throws the
// server's trade errors.
const payWithStripe = async ({ stripe, elements, dispatch, tradeId, totalCents }) => {
  const submitted = await elements.submit();
  if (submitted.error) {
    return submitted.error.message;
  }
  const { error, confirmationToken } = await stripe.createConfirmationToken({ elements });
  if (error) {
    return error.message;
  }
  const result = await dispatch(
    payTradeShippingThunk({
      transactionId: tradeId,
      confirmationTokenId: confirmationToken.id,
      expectedTotalCents: totalCents,
    })
  ).unwrap();
  if (result.status === 'requires_action') {
    const checked = await stripe.handleNextAction({ clientSecret: result.clientSecret });
    if (checked.error) {
      return checked.error.message;
    }
    await dispatch(
      syncTradeShippingThunk({ transactionId: tradeId, paymentIntentId: result.paymentIntentId })
    ).unwrap();
  }
  return null;
};

const usePayShipping = ({ stripe, elementsRef, quoted, setQuoted, tradeId, onPaid }) => {
  const intl = useIntl();
  const dispatch = useDispatch();
  const [payError, setPayError] = useState(null);
  const [isPaying, setIsPaying] = useState(false);

  const handlePay = async () => {
    const elements = elementsRef.current;
    if (!stripe || !elements || !quoted) {
      return;
    }
    setPayError(null);
    setIsPaying(true);
    try {
      const totalCents = quoted.quote.totalCents;
      const message = await payWithStripe({ stripe, elements, dispatch, tradeId, totalCents });
      if (message) {
        setPayError(message);
      } else {
        onPaid();
      }
    } catch (e) {
      // A new price: show it, so the member can pay that
      if (e?.code === 'trade-price-changed' && e.quote) {
        setQuoted(current => ({ ...current, quote: e.quote }));
      }
      setPayError(intl.formatMessage({ id: errorMessageId(e?.code) }));
    } finally {
      setIsPaying(false);
    }
  };

  return { handlePay, isPaying, payError };
};

// The member's addresses, with the Shipping address page's tabs to change them
const AddressSummary = props => {
  const { currentUser, shipToLine, shipFromLine } = props;
  const [isEditing, setIsEditing] = useState(!shipToLine);
  return (
    <div className={css.shippingAddresses}>
      <p className={css.note}>
        <FormattedMessage
          id="TradeSection.shipping.shipTo"
          values={{ address: shipToLine || '–' }}
        />
        <br />
        <FormattedMessage
          id="TradeSection.shipping.shipFrom"
          values={{ address: shipFromLine || '–' }}
        />
      </p>
      <InlineTextButton
        type="button"
        className={css.declineButton}
        onClick={() => setIsEditing(editing => !editing)}
      >
        <FormattedMessage
          id={
            isEditing
              ? 'TradeSection.shipping.doneEditingAddresses'
              : 'TradeSection.shipping.editAddresses'
          }
        />
      </InlineTextButton>
      {isEditing ? (
        <ShippingAddressTabs
          className={css.shippingAddressTabs}
          currentUser={currentUser}
          formIdPrefix="TradeShipping"
        />
      ) : null}
    </div>
  );
};

// The price: total, carrier and service, postage and fee, and the deadline
const PriceSummary = props => {
  const { quote, payBy } = props;
  const intl = useIntl();
  const money = cents => formatCents(intl, cents, quote.currency);
  const payByText = payBy
    ? intl.formatDate(payBy, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <div className={css.shippingPrice}>
      <p className={css.shippingTotal}>
        <FormattedMessage
          id="TradeSection.shipping.total"
          values={{ total: money(quote.totalCents) }}
        />
      </p>
      <p className={css.note}>
        <FormattedMessage
          id="TradeSection.shipping.breakdown"
          values={{
            carrier: quote.carrier,
            service: quote.serviceName,
            days: quote.estimatedDays,
            hasDays: quote.estimatedDays ? 'yes' : 'no',
            postage: money(quote.rateCents),
            fee: money(quote.markupCents),
          }}
        />
      </p>
      {payByText ? (
        <p className={css.note}>
          <FormattedMessage id="TradeSection.shipping.payBy" values={{ payBy: payByText }} />
        </p>
      ) : null}
    </div>
  );
};

/**
 * The member pays for the parcel coming to them: their addresses (with the same tabs as the
 * Shipping address page), the price from Shippo plus the markup, and the card. The card is held,
 * and charged only once both members have paid and both labels exist.
 *
 * @param {Object} props
 * @param {Object} props.transaction The trade (T1)
 * @param {string} props.otherName The other member's display name
 * @param {boolean} props.otherHasPaid The other member has paid for their parcel
 * @param {Function} props.onPaid Called once the payment is recorded
 * @returns {JSX.Element}
 */
const ShippingPaymentContent = props => {
  const { transaction, otherName, otherHasPaid, onPaid } = props;
  const config = useConfiguration();
  const intl = useIntl();
  const currentUser = useSelector(state => state.user.currentUser);
  const tradeId = transaction.id.uuid;
  const shipToLine = oneLine(getShipToAddress(currentUser));
  const shipFromLine = oneLine(getShipFromAddress(currentUser));

  const { quoted, setQuoted, quoteErrorCode } = useShippingQuote(tradeId, shipToLine);
  const quote = quoted?.quote;

  const stripe = useStripe(config.stripe?.publishableKey);
  const mountRef = useRef(null);
  const { elementsRef, isReady } = usePaymentElement({
    stripe,
    mountRef,
    amount: quote?.totalCents || 0,
    customerSessionClientSecret: quoted?.customerSessionClientSecret,
    paymentMethodConfiguration: quoted?.paymentMethodConfiguration,
    color: config.branding?.marketplaceColor,
  });
  const { handlePay, isPaying, payError } = usePayShipping({
    stripe,
    elementsRef,
    quoted,
    setQuoted,
    tradeId,
    onPaid,
  });
  const isLoadingPrice = !quote && !quoteErrorCode && !!shipToLine;

  return (
    <div className={css.shipping}>
      <h2 className={css.modalTitle}>
        <FormattedMessage id="TradeSection.shipping.title" />
      </h2>

      <AddressSummary
        currentUser={currentUser}
        shipToLine={shipToLine}
        shipFromLine={shipFromLine}
      />

      {quoteErrorCode ? (
        <p className={css.error}>
          <FormattedMessage id={errorMessageId(quoteErrorCode)} values={{ otherName }} />
        </p>
      ) : null}

      {isLoadingPrice ? (
        <p className={css.note}>
          <FormattedMessage id="TradeSection.shipping.loadingPrice" />
        </p>
      ) : null}

      {quote ? (
        <>
          <PriceSummary quote={quote} payBy={quoted.payBy} />
          <div className={css.paymentElement} ref={mountRef} />
          {payError ? <p className={css.error}>{payError}</p> : null}
          <PrimaryButton
            type="button"
            className={css.payButton}
            onClick={handlePay}
            inProgress={isPaying}
            disabled={!isReady || isPaying}
          >
            <FormattedMessage
              id="TradeSection.shipping.pay"
              values={{ total: formatCents(intl, quote.totalCents, quote.currency) }}
            />
          </PrimaryButton>
          <p className={css.finePrint}>
            <FormattedMessage
              id="TradeSection.shipping.finePrint"
              values={{ otherName, otherPaid: otherHasPaid ? 'yes' : 'no' }}
            />
          </p>
        </>
      ) : null}
    </div>
  );
};

const MODAL_ID = 'TradeShippingPaymentModal';
const OPEN_BUTTON_ID = 'TradeShippingPaymentOpen';

/**
 * The shipping payment, opened in a modal from the trade page.
 *
 * @component
 * @param {Object} props
 * @param {Object} props.transaction The trade (T1)
 * @param {string} props.otherName The other member's display name
 * @param {boolean} props.otherHasPaid The other member has paid for their parcel
 * @returns {JSX.Element}
 */
const ShippingPayment = props => {
  const { transaction, otherName, otherHasPaid } = props;
  const intl = useIntl();
  const dispatch = useDispatch();
  const [isOpen, setIsOpen] = useState(false);
  const onManageDisableScrolling = useCallback(
    (componentId, disableScrolling) =>
      dispatch(manageDisableScrolling(componentId, disableScrolling)),
    [dispatch]
  );
  const close = () => setIsOpen(false);

  return (
    <div className={css.shippingCta}>
      <h3 className={css.shippingCtaTitle}>
        <FormattedMessage id="TradeSection.shipping.title" />
      </h3>
      <p className={css.note}>
        <FormattedMessage
          id="TradeSection.shipping.ctaText"
          values={{ otherName, otherPaid: otherHasPaid ? 'yes' : 'no' }}
        />
      </p>
      <PrimaryButton
        id={OPEN_BUTTON_ID}
        type="button"
        className={css.payButton}
        onClick={() => setIsOpen(true)}
      >
        <FormattedMessage id="TradeSection.shipping.open" />
      </PrimaryButton>
      <Modal
        id={MODAL_ID}
        containerClassName={css.modalContainer}
        isOpen={isOpen}
        onClose={close}
        onManageDisableScrolling={onManageDisableScrolling}
        focusElementId={OPEN_BUTTON_ID}
        usePortal
        closeButtonMessage={intl.formatMessage({ id: 'TradeSection.shipping.close' })}
      >
        {isOpen ? (
          <ShippingPaymentContent
            transaction={transaction}
            otherName={otherName}
            otherHasPaid={otherHasPaid}
            onPaid={close}
          />
        ) : null}
      </Modal>
    </div>
  );
};

export default ShippingPayment;
