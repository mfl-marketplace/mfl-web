const Stripe = require('stripe');

/**
 * Stripe for MiniFigLand: Billing for memberships, and card holds for trade shipping. Domain
 * services call these functions instead of the Stripe SDK. The secret key (STRIPE_SECRET_KEY) must
 * belong to the Stripe account that has the membership products and prices, and the publishable
 * key (REACT_APP_STRIPE_PUBLISHABLE_KEY) to the same account.
 *
 * Never send Stripe API errors to the browser.
 */

let stripeClient = null;

const isStripeConfigured = () => !!process.env.STRIPE_SECRET_KEY;

const getStripe = () => {
  const { STRIPE_SECRET_KEY } = process.env;
  if (!STRIPE_SECRET_KEY) {
    throw new Error('STRIPE_SECRET_KEY is not set.');
  }
  if (!stripeClient) {
    stripeClient = new Stripe(STRIPE_SECRET_KEY);
  }
  return stripeClient;
};

// Stripe returns an id string, or the object when the field was expanded.
const toId = value => (value && typeof value === 'object' ? value.id : value) || null;

const isMissingResource = e => e?.code === 'resource_missing';

// Resolves to null instead of throwing when the object doesn't exist.
const nullWhenMissing = promise =>
  promise.catch(e => {
    if (isMissingResource(e)) {
      return null;
    }
    throw e;
  });

/**
 * Active prices with the given lookup keys, each with its product expanded.
 *
 * @param {Array<string>} lookupKeys
 * @returns {Promise<Array<Object>>}
 */
const listPricesByLookupKeys = async lookupKeys => {
  const result = await getStripe().prices.list({
    lookup_keys: lookupKeys,
    active: true,
    expand: ['data.product'],
    limit: Math.min(lookupKeys.length, 100),
  });
  return result.data;
};

/**
 * @param {Object} params
 * @param {string} [params.email]
 * @param {string} [params.name]
 * @param {Object} params.metadata
 * @param {string} params.idempotencyKey
 * @returns {Promise<Object>} The customer
 */
const createCustomer = ({ email, name, metadata, idempotencyKey }) =>
  getStripe().customers.create({ email, name, metadata }, { idempotencyKey });

/**
 * @param {string} customerId
 * @returns {Promise<Object|null>} The customer, null when it doesn't exist. A deleted customer has
 *   `deleted: true`.
 */
const retrieveCustomer = customerId => nullWhenMissing(getStripe().customers.retrieve(customerId));

/**
 * All the customer's subscriptions, newest first, whatever their status.
 *
 * @param {string} customerId
 * @returns {Promise<Array<Object>>}
 */
const listCustomerSubscriptions = async customerId => {
  const result = await getStripe().subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  });
  return result.data;
};

/**
 * Cancels a subscription right away, without crediting the unused time.
 *
 * @param {string} subscriptionId
 * @returns {Promise<Object>} The cancelled subscription
 */
const cancelSubscription = subscriptionId => getStripe().subscriptions.cancel(subscriptionId);

/**
 * Cancels a subscription right away and credits the unused time to the customer's balance, so it
 * pays towards their next invoice.
 *
 * @param {string} subscriptionId
 * @returns {Promise<Object>} The cancelled subscription
 */
const cancelSubscriptionWithCredit = subscriptionId =>
  getStripe().subscriptions.cancel(subscriptionId, { prorate: true, invoice_now: true });

/**
 * The subscription schedule with the prices of its phases expanded. The customer portal uses a
 * schedule for plan changes that wait until the end of the billing period.
 *
 * @param {string} scheduleId
 * @returns {Promise<Object|null>} The schedule, null when it doesn't exist
 */
const retrieveSubscriptionSchedule = scheduleId =>
  nullWhenMissing(
    getStripe().subscriptionSchedules.retrieve(scheduleId, { expand: ['phases.items.price'] })
  );

/**
 * @param {Object} params Stripe Checkout Session params
 * @returns {Promise<Object>} The session
 */
const createCheckoutSession = params => getStripe().checkout.sessions.create(params);

/**
 * @param {string} sessionId
 * @returns {Promise<Object|null>} The session, null when it doesn't exist
 */
const retrieveCheckoutSession = sessionId =>
  nullWhenMissing(getStripe().checkout.sessions.retrieve(sessionId));

/**
 * The customer's Checkout Sessions that can still be paid.
 *
 * @param {string} customerId
 * @returns {Promise<Array<Object>>}
 */
const listOpenCheckoutSessions = async customerId => {
  const result = await getStripe().checkout.sessions.list({
    customer: customerId,
    status: 'open',
    limit: 100,
  });
  return result.data;
};

/**
 * @param {string} sessionId
 * @returns {Promise<Object>} The expired session
 */
const expireCheckoutSession = sessionId => getStripe().checkout.sessions.expire(sessionId);

/**
 * A customer portal session. What the portal allows is set in the Stripe Dashboard
 * (Settings > Billing > Customer portal).
 *
 * @param {Object} params Stripe billing portal session params
 * @returns {Promise<Object>} The session, with the `url` to send the customer to
 */
const createBillingPortalSession = params => getStripe().billingPortal.sessions.create(params);

// Stripe's request options, when an idempotency key is given
const requestOptions = idempotencyKey => (idempotencyKey ? { idempotencyKey } : undefined);

/**
 * A PaymentIntent. With `confirm: true` it's confirmed in the same call; a declined card then
 * throws a StripeCardError.
 *
 * @param {Object} params Stripe PaymentIntent params
 * @param {Object} [options]
 * @param {string} [options.idempotencyKey] Makes a retried request return the same PaymentIntent
 * @returns {Promise<Object>} The PaymentIntent
 */
const createPaymentIntent = (params, { idempotencyKey } = {}) =>
  getStripe().paymentIntents.create(params, requestOptions(idempotencyKey));

/**
 * @param {string} paymentIntentId
 * @returns {Promise<Object|null>} The PaymentIntent, null when it doesn't exist
 */
const retrievePaymentIntent = paymentIntentId =>
  nullWhenMissing(getStripe().paymentIntents.retrieve(paymentIntentId));

/**
 * Charges the full amount of a card hold (a PaymentIntent in `requires_capture`).
 *
 * @param {string} paymentIntentId
 * @param {Object} [options]
 * @param {string} [options.idempotencyKey]
 * @returns {Promise<Object>} The PaymentIntent
 */
const capturePaymentIntent = (paymentIntentId, { idempotencyKey } = {}) =>
  getStripe().paymentIntents.capture(paymentIntentId, {}, requestOptions(idempotencyKey));

/**
 * Releases a card hold, or cancels a PaymentIntent that was never paid.
 *
 * @param {string} paymentIntentId
 * @param {string} [cancellationReason] 'abandoned', 'duplicate', 'requested_by_customer' or
 *   'fraudulent'
 * @returns {Promise<Object>} The PaymentIntent
 */
const cancelPaymentIntent = (paymentIntentId, cancellationReason) =>
  getStripe().paymentIntents.cancel(
    paymentIntentId,
    cancellationReason ? { cancellation_reason: cancellationReason } : {}
  );

/**
 * PaymentIntents matching a Stripe search query, e.g.
 * "status:'requires_capture' AND metadata['kind']:'trade_shipping'". Search results can be about a
 * minute behind.
 *
 * @param {string} query Stripe search query
 * @param {Object} [options]
 * @param {number} [options.max] Stop after this many results
 * @returns {Promise<Array<Object>>}
 */
const searchPaymentIntents = async (query, { max = 1000 } = {}) => {
  const results = [];
  for await (const paymentIntent of getStripe().paymentIntents.search({ query, limit: 100 })) {
    results.push(paymentIntent);
    if (results.length >= max) {
      break;
    }
  }
  return results;
};

/**
 * A ConfirmationToken made by Stripe.js in the browser: what the customer pays with.
 *
 * @param {string} confirmationTokenId ctoken_...
 * @returns {Promise<Object|null>} The token, or null when it doesn't exist
 */
const retrieveConfirmationToken = confirmationTokenId =>
  nullWhenMissing(getStripe().confirmationTokens.retrieve(confirmationTokenId));

/**
 * A Customer Session that lets the Payment Element show the customer's saved cards.
 *
 * @param {Object} params Stripe Customer Session params
 * @returns {Promise<Object>} The session, with its `client_secret`
 */
const createCustomerSession = params => getStripe().customerSessions.create(params);

/**
 * Verifies the signature of a webhook request and parses the event.
 * Throws when the signature or the payload is invalid, or STRIPE_WEBHOOK_SECRET is not set.
 *
 * @param {Buffer|string} rawBody The request body exactly as Stripe sent it
 * @param {string} signature The Stripe-Signature header
 * @returns {Object} The event
 */
const constructWebhookEvent = (rawBody, signature) => {
  const { STRIPE_WEBHOOK_SECRET } = process.env;
  if (!STRIPE_WEBHOOK_SECRET) {
    throw new Error('STRIPE_WEBHOOK_SECRET is not set.');
  }
  return getStripe().webhooks.constructEvent(rawBody, signature, STRIPE_WEBHOOK_SECRET);
};

module.exports = {
  isStripeConfigured,
  toId,
  listPricesByLookupKeys,
  createCustomer,
  retrieveCustomer,
  listCustomerSubscriptions,
  cancelSubscription,
  cancelSubscriptionWithCredit,
  retrieveSubscriptionSchedule,
  createCheckoutSession,
  retrieveCheckoutSession,
  listOpenCheckoutSessions,
  expireCheckoutSession,
  createBillingPortalSession,
  createPaymentIntent,
  retrievePaymentIntent,
  capturePaymentIntent,
  cancelPaymentIntent,
  searchPaymentIntents,
  createCustomerSession,
  retrieveConfirmationToken,
  constructWebhookEvent,
};
