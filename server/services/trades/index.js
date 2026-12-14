/**
 * MiniFigLand trades: one figure for one figure, as two linked transactions (see processes.js).
 *
 *   processes.js        - process names, transitions and the server's view of their states
 *   entities.js         - reading listings and transactions from API responses
 *   context.js          - loading both transactions of an accepted trade
 *   allowance.js        - monthly trade allowance (provisional rules)
 *   negotiation.js      - request, ask for changes, update the offer, accept
 *   shippingSettings.js - markup, parcel, services and payment deadlines
 *   rates.js            - Shippo rates and quotes
 *   payment.js          - shipping payments: quote, pay (card hold), record, sync, Stripe events
 *   labels.js           - buying both labels and charging both holds once both have paid
 *   settlement.js       - bringing a trade up to date; releasing holds; cancelling
 *   tracking.js         - Shippo tracking updates
 *   jobs.js             - the hourly hold sweep
 */
const stripe = require('../stripe');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const negotiation = require('./negotiation');
const payment = require('./payment');
const labels = require('./labels');
const settlement = require('./settlement');
const tracking = require('./tracking');
const jobs = require('./jobs');
const processes = require('./processes');
const errors = require('./errors');

const isConfigured = () => sharetribe.isIntegrationApiConfigured();

const isShippingConfigured = () =>
  isConfigured() && stripe.isStripeConfigured() && shippo.isShippoConfigured();

const whenShippingConfigured = fn => async (...args) => {
  if (!isShippingConfigured()) {
    throw new errors.TradeError(errors.SHIPPING_NOT_CONFIGURED, 503);
  }
  return fn(...args);
};

module.exports = {
  isConfigured,
  isShippingConfigured,
  ...negotiation,
  quoteShipping: whenShippingConfigured(payment.quoteShipping),
  payShipping: whenShippingConfigured(payment.payShipping),
  syncShipping: whenShippingConfigured(payment.syncShipping),
  cancelTrade: whenShippingConfigured(settlement.cancelTrade),
  getLabelUrl: whenShippingConfigured(labels.getLabelUrl),
  // Without shipping set up, no payment or parcel belongs to a trade
  handleStripeEvent: event =>
    isShippingConfigured() ? payment.handleStripeEvent(event) : Promise.resolve({ handled: false }),
  handleTrackingUpdate: whenShippingConfigured(tracking.handleTrackingUpdate),
  startTradeJobs: () => jobs.startTradeJobs(isShippingConfigured),
  TRADE_PROCESS: processes.TRADE_PROCESS,
  SHIPMENT_PROCESS: processes.SHIPMENT_PROCESS,
  ...errors,
};
