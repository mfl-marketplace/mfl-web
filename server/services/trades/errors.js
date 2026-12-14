/**
 * Errors the trade endpoints send to the browser as { code, ...details } with the given HTTP
 * status. Anything else is logged and answered with a generic 500.
 */
class TradeError extends Error {
  /**
   * @param {string} code One of the codes below
   * @param {number} status HTTP status
   * @param {Object} [details] Extra fields for the browser
   */
  constructor(code, status, details = {}) {
    super(code);
    this.name = 'TradeError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

module.exports = {
  TradeError,
  // The member has no membership plan, so they can't trade.
  NOT_MEMBER: 'trade-not-member',
  // The member has used this month's trades. Details: { tradesPerMonth }.
  ALLOWANCE_USED: 'trade-allowance-used',
  // The member has no ship-to address yet.
  ADDRESS_MISSING: 'trade-address-missing',
  // The member hasn't verified their email address, so Sharetribe can't send them trade emails.
  EMAIL_UNVERIFIED: 'trade-email-unverified',
  // The wanted figure can't be traded now (closed, already traded or not a trade listing).
  LISTING_UNAVAILABLE: 'trade-listing-unavailable',
  // The member asked to trade for their own figure.
  OWN_LISTING: 'trade-own-listing',
  // The offered figure isn't one of the member's available figures.
  OFFER_INVALID: 'trade-offer-invalid',
  // The figure the owner asked for isn't one of the requester's available figures.
  REQUESTED_FIGURE_INVALID: 'trade-requested-figure-invalid',
  // A figure is already held by another accepted trade.
  FIGURE_RESERVED: 'trade-figure-reserved',
  // No such trade, or the member isn't part of it.
  NOT_FOUND: 'trade-not-found',
  // The member's role in the trade can't do this.
  NOT_ALLOWED: 'trade-not-allowed',
  // The trade has moved on (e.g. it was already accepted or it expired).
  WRONG_STATE: 'trade-wrong-state',
  // Trade shipping (Stripe, Shippo or the Integration API) isn't set up on the server.
  SHIPPING_NOT_CONFIGURED: 'trade-shipping-not-configured',
  // Payments for the trade are closed: its payment deadline is minutes away or has passed.
  PAYMENT_CLOSED: 'trade-payment-closed',
  // The other member has no address to send their figure from.
  OTHER_ADDRESS_MISSING: 'trade-other-address-missing',
  // The carriers offered no rate for the parcel.
  NO_SHIPPING_RATE: 'trade-no-shipping-rate',
  // The shipping price changed since the member saw it. Details: { quote }.
  PRICE_CHANGED: 'trade-price-changed',
  // The card was declined, or the bank's check (3-D Secure) failed.
  CARD_DECLINED: 'trade-card-declined',
  // The payment request is missing something (e.g. the card details).
  PAYMENT_INVALID: 'trade-payment-invalid',
  // The member tried to pay with something other than a card.
  CARD_REQUIRED: 'trade-card-required',
  // The parcel the member sends has no label yet.
  LABEL_NOT_READY: 'trade-label-not-ready',
};
