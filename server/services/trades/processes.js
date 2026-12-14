/**
 * The two processes of a trade (see ext/transaction-processes/trade and trade-shipment):
 * - trade (T1): on the owner's figure; the requester is the customer. Negotiation, messages and
 *   parcel 1 (owner -> requester).
 * - trade-shipment (T2): on the requester's figure; the owner is the customer. Parcel 2
 *   (requester -> owner). Started by the server when the owner accepts.
 * In both, the customer pays for the parcel coming to them and the provider ships it.
 */
const TRADE_PROCESS = 'trade';
const SHIPMENT_PROCESS = 'trade-shipment';
const TRADE_PROCESS_ALIAS = `${TRADE_PROCESS}/release-1`;
const SHIPMENT_PROCESS_ALIAS = `${SHIPMENT_PROCESS}/release-1`;

// Listing types traded with the trade process. Keep in sync with src/util/trades.js.
const TRADE_LISTING_TYPES = ['minifigure'];

const transitions = {
  // trade only
  REQUEST_TRADE: 'transition/request-trade',
  REQUEST_CHANGES: 'transition/request-changes',
  UPDATE_OFFER: 'transition/update-offer',
  ACCEPT: 'transition/accept',
  // trade-shipment only
  INITIATE_SHIPMENT: 'transition/initiate-shipment',
  // both
  OPERATOR_RECORD_PAYMENT: 'transition/operator-record-payment',
  EXPIRE_PAYMENT: 'transition/expire-payment',
  EXPIRE_PAYMENT_AFTER_PAID: 'transition/expire-payment-after-paid',
  OPERATOR_CANCEL: 'transition/operator-cancel',
  OPERATOR_CANCEL_AFTER_PAID: 'transition/operator-cancel-after-paid',
  OPERATOR_MARK_LABEL_READY: 'transition/operator-mark-label-ready',
  OPERATOR_CANCEL_AFTER_LABELS: 'transition/operator-cancel-after-labels',
  OPERATOR_MARK_IN_TRANSIT: 'transition/operator-mark-in-transit',
  OPERATOR_MARK_DELIVERED: 'transition/operator-mark-delivered',
  OPERATOR_MARK_DELIVERED_FROM_LABEL_READY: 'transition/operator-mark-delivered-from-label-ready',
};

// Server-side view of the state a transaction is in, from its last transition. The trade's
// "accepted" and the shipment's "awaiting-payment" are both AWAITING_PAYMENT here.
const states = {
  REQUESTED: 'requested',
  CHANGES_REQUESTED: 'changes-requested',
  AWAITING_PAYMENT: 'awaiting-payment',
  SHIPPING_PAID: 'shipping-paid',
  LABEL_READY: 'label-ready',
  IN_TRANSIT: 'in-transit',
  DELIVERED: 'delivered',
  ENDED_BEFORE_SHIPPING: 'ended-before-shipping',
  OTHER: 'other',
};

const STATE_AFTER = {
  [transitions.REQUEST_TRADE]: states.REQUESTED,
  [transitions.UPDATE_OFFER]: states.REQUESTED,
  [transitions.REQUEST_CHANGES]: states.CHANGES_REQUESTED,
  [transitions.ACCEPT]: states.AWAITING_PAYMENT,
  [transitions.INITIATE_SHIPMENT]: states.AWAITING_PAYMENT,
  [transitions.OPERATOR_RECORD_PAYMENT]: states.SHIPPING_PAID,
  [transitions.EXPIRE_PAYMENT]: states.ENDED_BEFORE_SHIPPING,
  [transitions.EXPIRE_PAYMENT_AFTER_PAID]: states.ENDED_BEFORE_SHIPPING,
  [transitions.OPERATOR_CANCEL]: states.ENDED_BEFORE_SHIPPING,
  [transitions.OPERATOR_CANCEL_AFTER_PAID]: states.ENDED_BEFORE_SHIPPING,
  [transitions.OPERATOR_MARK_LABEL_READY]: states.LABEL_READY,
  [transitions.OPERATOR_MARK_IN_TRANSIT]: states.IN_TRANSIT,
  [transitions.OPERATOR_MARK_DELIVERED]: states.DELIVERED,
  [transitions.OPERATOR_MARK_DELIVERED_FROM_LABEL_READY]: states.DELIVERED,
};

/**
 * @param {string} lastTransition
 * @returns {string} One of states
 */
const stateAfter = lastTransition => STATE_AFTER[lastTransition] || states.OTHER;

module.exports = {
  TRADE_PROCESS,
  SHIPMENT_PROCESS,
  TRADE_PROCESS_ALIAS,
  SHIPMENT_PROCESS_ALIAS,
  TRADE_LISTING_TYPES,
  transitions,
  states,
  stateAfter,
};
