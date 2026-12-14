const log = require('../../log');
const stripe = require('../stripe');
const sharetribe = require('../sharetribe');
const membership = require('../membership');
const { getShipToAddress, getShipFromAddress } = require('../shipping');
const { assertCanTrade } = require('./allowance');
const { loadForMember, readAsOperator } = require('./context');
const { quoteParcel, toPublicQuote } = require('./rates');
const { withContact } = require('./contact');
const { PAYMENT_KIND, releaseHold } = require('./holds');
const { settleTrade } = require('./settlement');
const { withTradeLock } = require('./lock');
const { transitions, states } = require('./processes');
const settings = require('./shippingSettings');
const errors = require('./errors');

const { TradeError } = errors;

/**
 * Shipping payments. Each member pays for the parcel coming to them: the Shippo rate plus the
 * markup, as a card hold (a PaymentIntent with manual capture) on the platform's Stripe account.
 * The browser collects the card with Stripe's Payment Element and sends a ConfirmationToken; the
 * server creates and confirms the PaymentIntent, so the price and the trade's state are checked
 * at the moment of payment. Holds are charged when both members have paid (labels.js).
 */

// The member may pay now: their parcel waits for payment and the deadline isn't minutes away
const assertPayable = (ctx, now) => {
  if (ctx.incoming.state !== states.AWAITING_PAYMENT) {
    throw new TradeError(errors.WRONG_STATE, 409);
  }
  if (now.getTime() > ctx.payBy.getTime() - settings.PAYMENT_CUTOFF_MS) {
    throw new TradeError(errors.PAYMENT_CLOSED, 409);
  }
};

const addressesOf = user => ({
  shipTo: getShipToAddress(user),
  shipFrom: getShipFromAddress(user),
});

// Where the member's parcel starts: the other member's ship-from address, as frozen when they
// paid, or else as saved in their profile. With their contact details, for the label.
const senderAddressOf = async ctx => {
  const other = await sharetribe.showUser(ctx.otherUserId);
  if (!other || other.attributes.deleted) {
    return null;
  }
  const address = ctx.outgoing.protectedData.payerAddresses?.shipFrom || getShipFromAddress(other);
  return address ? withContact(address, other) : null;
};

const quoteFor = async (ctx, currentUser) => {
  const destination = getShipToAddress(currentUser);
  if (!destination) {
    throw new TradeError(errors.ADDRESS_MISSING, 409);
  }
  const origin = await senderAddressOf(ctx);
  if (!origin) {
    throw new TradeError(errors.OTHER_ADDRESS_MISSING, 409);
  }
  return quoteParcel({
    origin,
    destination: withContact(destination, currentUser),
    reference: `MFL transaction ${ctx.incoming.id}`,
  });
};

/**
 * The price of the member's parcel, and a Customer Session for the Payment Element, which then
 * offers the card saved with the membership.
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {Object} params.currentUser With private data (the member's addresses)
 * @param {string} params.transactionId The trade (T1)
 * @param {Date} [params.now]
 * @returns {Promise<Object>} { quote, payBy, customerSessionClientSecret,
 *   paymentMethodConfiguration } (the last is null when it isn't set)
 */
const quoteShipping = async ({ sdk, currentUser, transactionId, now = new Date() }) => {
  const ctx = await loadForMember({ sdk, tradeId: transactionId, userId: currentUser.id.uuid });
  assertPayable(ctx, now);
  // Independent: the member's Stripe customer is ready while the parcel is priced. A missing
  // address is still reported first, as quoteFor throws before it asks Shippo.
  const [quote, customerId] = await Promise.all([
    quoteFor(ctx, currentUser),
    membership.ensureStripeCustomer(currentUser),
  ]);
  const customerSession = await stripe.createCustomerSession({
    customer: customerId,
    components: {
      payment_element: {
        enabled: true,
        features: {
          payment_method_redisplay: 'enabled',
          // Cards saved with a membership aren't marked to show 'always'
          payment_method_allow_redisplay_filters: ['always', 'limited', 'unspecified'],
          payment_method_save: 'disabled',
          payment_method_remove: 'disabled',
        },
      },
    },
  });
  return {
    quote: toPublicQuote(quote),
    payBy: ctx.payBy.toISOString(),
    customerSessionClientSecret: customerSession.client_secret,
    paymentMethodConfiguration: settings.paymentMethodConfiguration(),
  };
};

// Stripe metadata of a shipping payment: the webhook and the hold sweep work from it
const paymentMetadata = (ctx, quote) => ({
  kind: PAYMENT_KIND,
  trade_id: ctx.trade.id,
  transaction_id: ctx.incoming.id,
  user_id: ctx.userId,
  pay_by: ctx.payBy.toISOString(),
  rate_id: quote.rateId,
  shipment_id: quote.shipmentId,
  carrier: quote.carrier || '',
  service: quote.service || '',
  service_name: quote.serviceName || '',
  rate_cents: String(quote.rateCents),
  markup_cents: String(quote.markupCents),
  origin_key: quote.originKey,
  destination_key: quote.destinationKey,
});

// The payment as the transaction's metadata keeps it
const shippingPaymentOf = (paymentIntent, now) => {
  const m = paymentIntent.metadata;
  return {
    paymentIntentId: paymentIntent.id,
    amountCents: paymentIntent.amount,
    currency: paymentIntent.currency,
    rateCents: Number(m.rate_cents),
    markupCents: Number(m.markup_cents),
    carrier: m.carrier || null,
    service: m.service || null,
    serviceName: m.service_name || null,
    rateId: m.rate_id,
    shipmentId: m.shipment_id,
    originKey: m.origin_key,
    destinationKey: m.destination_key,
    paidAt: now.toISOString(),
  };
};

/**
 * Records an authorized hold on the parcel it pays for: the transaction moves to "shipping paid"
 * and the payer's ship-to and ship-from addresses are frozen into its protected data. A hold that
 * can't be recorded (the trade ended, or the parcel was already paid) is released.
 *
 * @param {Object} params
 * @param {Object} params.paymentIntent A trade shipping PaymentIntent
 * @param {Object} [params.addresses] { shipTo, shipFrom } of the payer; read from their profile
 *   when not given
 * @param {Date} [params.now]
 * @returns {Promise<Object>} { status: 'recorded' | 'released' | 'ignored' | <PaymentIntent status> }
 */
const recordPayment = ({ paymentIntent, addresses, now = new Date() }) => {
  const { kind, trade_id: tradeId, transaction_id: transactionId, user_id: userId } =
    paymentIntent.metadata || {};
  if (kind !== PAYMENT_KIND || !tradeId || !transactionId) {
    return Promise.resolve({ status: 'ignored' });
  }

  return withTradeLock(tradeId, async () => {
    const transaction = await readAsOperator(transactionId);
    const recordedId = transaction?.metadata.shippingPayment?.paymentIntentId;
    if (recordedId === paymentIntent.id) {
      return { status: 'recorded' };
    }
    if (paymentIntent.status !== 'requires_capture') {
      return { status: paymentIntent.status };
    }

    const canRecord =
      !!transaction &&
      !recordedId &&
      transaction.state === states.AWAITING_PAYMENT &&
      transaction.customerId === userId;
    const payer = canRecord ? addresses || addressesOf(await sharetribe.showUser(userId)) : null;
    if (!payer?.shipTo || !payer?.shipFrom) {
      await releaseHold(paymentIntent.id, recordedId ? 'duplicate' : 'abandoned');
      return { status: 'released' };
    }

    try {
      await sharetribe.transitionTransaction(transaction.id, transitions.OPERATOR_RECORD_PAYMENT, {
        protectedData: { payerAddresses: payer },
        metadata: { shippingPayment: shippingPaymentOf(paymentIntent, now) },
      });
    } catch (e) {
      if (e?.status !== 409) {
        // Stripe sends the webhook again, and the member can retry
        throw e;
      }
      // The trade moved on a moment ago, e.g. it expired
      log.error(e, 'trade-payment-not-recorded', {
        transactionId,
        paymentIntentId: paymentIntent.id,
      });
      await releaseHold(paymentIntent.id, 'abandoned');
      return { status: 'released' };
    }
    return { status: 'recorded' };
  });
};

// After a hold is recorded, the labels may be due. A failure there doesn't undo the payment.
const settleAfterPayment = tradeId =>
  settleTrade(tradeId).catch(e => {
    log.error(e, 'trade-settle-failed', { tradeId });
    return { status: 'settle-failed' };
  });

const finishPayment = async (paymentIntent, addresses) => {
  if (paymentIntent.status === 'requires_action') {
    // The bank wants a check (3-D Secure): the browser shows it, then calls sync
    return {
      status: 'requires_action',
      paymentIntentId: paymentIntent.id,
      clientSecret: paymentIntent.client_secret,
    };
  }
  if (paymentIntent.status !== 'requires_capture') {
    throw new TradeError(errors.CARD_DECLINED, 402);
  }
  const recorded = await recordPayment({ paymentIntent, addresses });
  if (recorded.status !== 'recorded') {
    throw new TradeError(errors.PAYMENT_CLOSED, 409);
  }
  await settleAfterPayment(paymentIntent.metadata.trade_id);
  return { status: 'paid' };
};

/**
 * The member pays for their parcel: a hold for the current price, which must be the one they saw.
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {Object} params.currentUser
 * @param {string} params.transactionId The trade (T1)
 * @param {string} params.confirmationTokenId From stripe.createConfirmationToken in the browser
 * @param {number} params.expectedTotalCents The price the member saw
 * @param {Date} [params.now]
 * @returns {Promise<Object>} { transactionId, status: 'paid' } or, when the bank wants a check,
 *   { transactionId, status: 'requires_action', paymentIntentId, clientSecret }
 * @throws {TradeError} PAYMENT_INVALID, NOT_MEMBER, ALLOWANCE_USED, WRONG_STATE, PAYMENT_CLOSED,
 *   ADDRESS_MISSING, PRICE_CHANGED (with { quote }), CARD_REQUIRED, CARD_DECLINED
 */
const payShipping = async ({
  sdk,
  currentUser,
  transactionId,
  confirmationTokenId,
  expectedTotalCents,
  now = new Date(),
}) => {
  if (
    typeof confirmationTokenId !== 'string' ||
    !confirmationTokenId.startsWith('ctoken_') ||
    !Number.isInteger(expectedTotalCents)
  ) {
    throw new TradeError(errors.PAYMENT_INVALID, 400);
  }
  assertCanTrade(currentUser, now);
  const ctx = await loadForMember({ sdk, tradeId: transactionId, userId: currentUser.id.uuid });
  assertPayable(ctx, now);

  const quote = await quoteFor(ctx, currentUser);
  if (quote.totalCents !== expectedTotalCents) {
    throw new TradeError(errors.PRICE_CHANGED, 409, { quote: toPublicQuote(quote) });
  }
  // Holds are on cards only (the payment method configuration offers nothing else)
  const token = await stripe.retrieveConfirmationToken(confirmationTokenId);
  if (!token) {
    throw new TradeError(errors.PAYMENT_INVALID, 400);
  }
  if (!settings.PAYMENT_METHOD_TYPES.includes(token.payment_method_preview?.type)) {
    throw new TradeError(errors.CARD_REQUIRED, 400);
  }
  const customerId = await membership.ensureStripeCustomer(currentUser);
  // The same configuration as the Payment Element: Stripe requires them to match
  const configuration = settings.paymentMethodConfiguration();

  let paymentIntent;
  try {
    paymentIntent = await stripe.createPaymentIntent(
      {
        amount: quote.totalCents,
        currency: quote.currency,
        customer: customerId,
        capture_method: 'manual',
        // Cards only: nothing leaves the page (the bank's check opens in it), so no return_url
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
        ...(configuration ? { payment_method_configuration: configuration } : {}),
        confirm: true,
        confirmation_token: confirmationTokenId,
        use_stripe_sdk: true,
        description: `Trade shipping ${ctx.incoming.id}`,
        metadata: paymentMetadata(ctx, quote),
      },
      { idempotencyKey: `trade-shipping-${ctx.incoming.id}-${confirmationTokenId}` }
    );
  } catch (e) {
    if (e?.type === 'StripeCardError') {
      throw new TradeError(errors.CARD_DECLINED, 402);
    }
    throw e;
  }
  const result = await finishPayment(paymentIntent, addressesOf(currentUser));
  return { transactionId: ctx.trade.id, ...result };
};

/**
 * Brings the member's trade up to date: records their payment after the bank's check, when given,
 * then settles the trade (labels when both have paid, released holds when it ended).
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {Object} params.currentUser
 * @param {string} params.transactionId The trade (T1)
 * @param {string} [params.paymentIntentId] The member's payment after a 3-D Secure check
 * @returns {Promise<Object>} { transactionId, status }
 * @throws {TradeError} NOT_FOUND, PAYMENT_INVALID, CARD_DECLINED, PAYMENT_CLOSED
 */
const syncShipping = async ({ sdk, currentUser, transactionId, paymentIntentId }) => {
  const userId = currentUser.id.uuid;
  const ctx = await loadForMember({ sdk, tradeId: transactionId, userId });

  if (paymentIntentId != null) {
    if (typeof paymentIntentId !== 'string' || !paymentIntentId.startsWith('pi_')) {
      throw new TradeError(errors.PAYMENT_INVALID, 400);
    }
    const paymentIntent = await stripe.retrievePaymentIntent(paymentIntentId);
    const metadata = paymentIntent?.metadata || {};
    if (metadata.trade_id !== ctx.trade.id || metadata.user_id !== userId) {
      throw new TradeError(errors.NOT_FOUND, 404);
    }
    if (['requires_payment_method', 'canceled'].includes(paymentIntent.status)) {
      throw new TradeError(errors.CARD_DECLINED, 402);
    }
    const recorded = await recordPayment({ paymentIntent, addresses: addressesOf(currentUser) });
    if (recorded.status === 'released') {
      throw new TradeError(errors.PAYMENT_CLOSED, 409);
    }
  }

  const settled = await settleTrade(ctx.trade.id);
  return { transactionId: ctx.trade.id, status: settled.status };
};

/**
 * Stripe events for trade shipping: a hold authorized after the bank's check, when the browser
 * didn't call sync (e.g. the member closed the page). Other events are ignored.
 *
 * @param {Object} event Verified Stripe event
 * @returns {Promise<Object>} { handled }
 */
const handleStripeEvent = async event => {
  const object = event?.data?.object || {};
  if (
    event?.type !== 'payment_intent.amount_capturable_updated' ||
    object.metadata?.kind !== PAYMENT_KIND
  ) {
    return { handled: false };
  }
  // Events can arrive late or twice: work from the PaymentIntent as it is now
  const paymentIntent = await stripe.retrievePaymentIntent(object.id);
  if (paymentIntent) {
    const recorded = await recordPayment({ paymentIntent });
    if (recorded.status === 'recorded') {
      await settleAfterPayment(paymentIntent.metadata.trade_id);
    }
  }
  return { handled: true };
};

module.exports = {
  quoteShipping,
  payShipping,
  syncShipping,
  recordPayment,
  handleStripeEvent,
};
