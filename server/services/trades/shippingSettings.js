/**
 * Trade shipping settings. Two are set with environment variables:
 *
 *   TRADE_SHIPPING_MARKUP_CENTS - flat amount added to the Shippo rate of each parcel, in cents.
 *                                 Defaults to 100 ($1). It covers Stripe's fee and the address
 *                                 checks. 0 charges members the Shippo rate only.
 *   STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION - id (pmc_...) of a Stripe payment method
 *                                 configuration with only cards on (Apple Pay and Google Pay pay
 *                                 with a card too). The Payment Element and the hold both use it,
 *                                 so members are offered cards only. Without it, both use the
 *                                 account's default methods. Either way the server refuses any
 *                                 payment that isn't a card.
 */

const CURRENCY = 'usd';
const DEFAULT_MARKUP_CENTS = 100;

// One minifigure in a small padded mailer. Shippo prices parcels by size and weight.
const PARCEL = {
  length: '6',
  width: '4',
  height: '2',
  distanceUnit: 'in',
  weight: '4',
  massUnit: 'oz',
};

// Services bought for trades, most preferred first (Shippo service level tokens). When none of
// them is offered for a parcel, the cheapest rate is bought.
const SERVICE_LEVELS = ['usps_ground_advantage'];

// Shipping is paid with a hold on a card: cards keep a hold for 7 days and are captured later.
// Apple Pay and Google Pay pay with a card too.
const PAYMENT_METHOD_TYPES = ['card'];

// Members have 48 hours from the accept to pay (PT48H in both processes)
const PAYMENT_WINDOW_MS = 48 * 60 * 60 * 1000;
// No new payments in the last 15 minutes, so none arrives after Sharetribe expired the trade
const PAYMENT_CUTOFF_MS = 15 * 60 * 1000;
// No labels are bought in the last 5 minutes either: the trade expires and the holds are released
const LABEL_CUTOFF_MS = 5 * 60 * 1000;

/**
 * @param {Object} [env] Environment variables
 * @returns {number} The markup per parcel, in cents
 */
const markupCents = (env = process.env) => {
  const raw = env.TRADE_SHIPPING_MARKUP_CENTS;
  if (raw == null || raw === '') {
    return DEFAULT_MARKUP_CENTS;
  }
  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 ? value : DEFAULT_MARKUP_CENTS;
};

/**
 * @param {Object} [env] Environment variables
 * @returns {string|null} The Stripe payment method configuration for shipping payments
 */
const paymentMethodConfiguration = (env = process.env) => {
  const id = (env.STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION || '').trim();
  return /^pmc_[A-Za-z0-9]+$/.test(id) ? id : null;
};

module.exports = {
  CURRENCY,
  PARCEL,
  SERVICE_LEVELS,
  PAYMENT_METHOD_TYPES,
  PAYMENT_WINDOW_MS,
  PAYMENT_CUTOFF_MS,
  LABEL_CUTOFF_MS,
  markupCents,
  paymentMethodConfiguration,
};
