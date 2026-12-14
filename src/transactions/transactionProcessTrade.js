/**
 * Transaction process graphs for MiniFigLand trades:
 *   - trade (T1): the request, negotiation and parcel 1 (owner -> requester)
 *   - trade-shipment (T2): parcel 2 (requester -> owner), see transactionProcessTradeShipment.js
 *
 * Keep in sync with ext/transaction-processes/trade/process.edn. Both processes share the
 * shipping part (shippingTransitions, shippingStates and shippingGraphStates).
 */

export const shippingTransitions = {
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
  MARK_RECEIVED: 'transition/mark-received',
  MARK_RECEIVED_FROM_IN_TRANSIT: 'transition/mark-received-from-in-transit',
  AUTO_MARK_RECEIVED: 'transition/auto-mark-received',
  REPORT_PROBLEM: 'transition/report-problem',
  REPORT_PROBLEM_FROM_IN_TRANSIT: 'transition/report-problem-from-in-transit',
  OPERATOR_RESOLVE_PROBLEM: 'transition/operator-resolve-problem',
  OPERATOR_CANCEL_AFTER_PROBLEM: 'transition/operator-cancel-after-problem',
  REVIEW_BY_CUSTOMER: 'transition/review-by-customer',
  EXPIRE_REVIEW_PERIOD: 'transition/expire-review-period',
};

export const shippingStates = {
  SHIPPING_PAID: 'shipping-paid',
  PAYMENT_EXPIRED: 'payment-expired',
  CANCELLED: 'cancelled',
  LABEL_READY: 'label-ready',
  IN_TRANSIT: 'in-transit',
  DELIVERED: 'delivered',
  PROBLEM_REPORTED: 'problem-reported',
  RECEIVED: 'received',
  REVIEWED: 'reviewed',
  COMPLETED: 'completed',
};

/**
 * Graph states from the state where the customer must pay for shipping to the end.
 *
 * @param {string} waitingState 'accepted' (trade) or 'awaiting-payment' (trade-shipment)
 * @returns {Object}
 */
export const shippingGraphStates = waitingState => {
  const t = shippingTransitions;
  const s = shippingStates;
  return {
    [waitingState]: {
      on: {
        [t.OPERATOR_RECORD_PAYMENT]: s.SHIPPING_PAID,
        [t.EXPIRE_PAYMENT]: s.PAYMENT_EXPIRED,
        [t.OPERATOR_CANCEL]: s.CANCELLED,
      },
    },
    [s.SHIPPING_PAID]: {
      on: {
        [t.EXPIRE_PAYMENT_AFTER_PAID]: s.PAYMENT_EXPIRED,
        [t.OPERATOR_CANCEL_AFTER_PAID]: s.CANCELLED,
        [t.OPERATOR_MARK_LABEL_READY]: s.LABEL_READY,
      },
    },
    [s.LABEL_READY]: {
      on: {
        [t.OPERATOR_CANCEL_AFTER_LABELS]: s.CANCELLED,
        [t.OPERATOR_MARK_IN_TRANSIT]: s.IN_TRANSIT,
        [t.OPERATOR_MARK_DELIVERED_FROM_LABEL_READY]: s.DELIVERED,
      },
    },
    [s.IN_TRANSIT]: {
      on: {
        [t.OPERATOR_MARK_DELIVERED]: s.DELIVERED,
        [t.MARK_RECEIVED_FROM_IN_TRANSIT]: s.RECEIVED,
        [t.REPORT_PROBLEM_FROM_IN_TRANSIT]: s.PROBLEM_REPORTED,
      },
    },
    [s.DELIVERED]: {
      on: {
        [t.MARK_RECEIVED]: s.RECEIVED,
        [t.AUTO_MARK_RECEIVED]: s.RECEIVED,
        [t.REPORT_PROBLEM]: s.PROBLEM_REPORTED,
      },
    },
    [s.PROBLEM_REPORTED]: {
      on: {
        [t.OPERATOR_RESOLVE_PROBLEM]: s.RECEIVED,
        [t.OPERATOR_CANCEL_AFTER_PROBLEM]: s.CANCELLED,
      },
    },
    [s.RECEIVED]: {
      on: {
        [t.REVIEW_BY_CUSTOMER]: s.REVIEWED,
        [t.EXPIRE_REVIEW_PERIOD]: s.COMPLETED,
      },
    },
    [s.PAYMENT_EXPIRED]: { type: 'final' },
    [s.CANCELLED]: { type: 'final' },
    [s.REVIEWED]: { type: 'final' },
    [s.COMPLETED]: { type: 'final' },
  };
};

export const transitions = {
  REQUEST_TRADE: 'transition/request-trade',
  REQUEST_CHANGES: 'transition/request-changes',
  UPDATE_OFFER: 'transition/update-offer',
  DECLINE: 'transition/decline',
  DECLINE_AFTER_CHANGES_REQUESTED: 'transition/decline-after-changes-requested',
  WITHDRAW: 'transition/withdraw',
  WITHDRAW_AFTER_CHANGES_REQUESTED: 'transition/withdraw-after-changes-requested',
  EXPIRE_REQUEST: 'transition/expire-request',
  EXPIRE_CHANGES_REQUESTED: 'transition/expire-changes-requested',
  ACCEPT: 'transition/accept',
  ...shippingTransitions,
};

export const states = {
  INITIAL: 'initial',
  REQUESTED: 'requested',
  CHANGES_REQUESTED: 'changes-requested',
  DECLINED: 'declined',
  WITHDRAWN: 'withdrawn',
  EXPIRED: 'expired',
  ACCEPTED: 'accepted',
  ...shippingStates,
};

export const graph = {
  id: 'trade/release-1',
  initial: states.INITIAL,
  states: {
    [states.INITIAL]: {
      on: { [transitions.REQUEST_TRADE]: states.REQUESTED },
    },
    [states.REQUESTED]: {
      on: {
        [transitions.REQUEST_CHANGES]: states.CHANGES_REQUESTED,
        [transitions.DECLINE]: states.DECLINED,
        [transitions.WITHDRAW]: states.WITHDRAWN,
        [transitions.EXPIRE_REQUEST]: states.EXPIRED,
        [transitions.ACCEPT]: states.ACCEPTED,
      },
    },
    [states.CHANGES_REQUESTED]: {
      on: {
        [transitions.UPDATE_OFFER]: states.REQUESTED,
        [transitions.DECLINE_AFTER_CHANGES_REQUESTED]: states.DECLINED,
        [transitions.WITHDRAW_AFTER_CHANGES_REQUESTED]: states.WITHDRAWN,
        [transitions.EXPIRE_CHANGES_REQUESTED]: states.EXPIRED,
      },
    },
    [states.DECLINED]: { type: 'final' },
    [states.WITHDRAWN]: { type: 'final' },
    [states.EXPIRED]: { type: 'final' },
    ...shippingGraphStates(states.ACCEPTED),
  },
};

// Shown in the activity feed. Payments and labels show in the trade section instead.
const FEED_TRANSITIONS = [
  transitions.REQUEST_TRADE,
  transitions.REQUEST_CHANGES,
  transitions.UPDATE_OFFER,
  transitions.DECLINE,
  transitions.DECLINE_AFTER_CHANGES_REQUESTED,
  transitions.WITHDRAW,
  transitions.WITHDRAW_AFTER_CHANGES_REQUESTED,
  transitions.EXPIRE_REQUEST,
  transitions.EXPIRE_CHANGES_REQUESTED,
  transitions.ACCEPT,
  transitions.EXPIRE_PAYMENT,
  transitions.EXPIRE_PAYMENT_AFTER_PAID,
  transitions.OPERATOR_CANCEL,
  transitions.OPERATOR_CANCEL_AFTER_PAID,
  transitions.OPERATOR_CANCEL_AFTER_LABELS,
  transitions.OPERATOR_CANCEL_AFTER_PROBLEM,
  transitions.OPERATOR_MARK_LABEL_READY,
  transitions.MARK_RECEIVED,
  transitions.MARK_RECEIVED_FROM_IN_TRANSIT,
  transitions.AUTO_MARK_RECEIVED,
  transitions.REPORT_PROBLEM,
  transitions.REPORT_PROBLEM_FROM_IN_TRANSIT,
  transitions.REVIEW_BY_CUSTOMER,
];

export const isRelevantPastTransition = transition => FEED_TRANSITIONS.includes(transition);

export const isCustomerReview = transition => transition === transitions.REVIEW_BY_CUSTOMER;

// Each member reviews the other in the transaction where they receive a parcel, as its customer
export const isProviderReview = transition => false;

// Run by the server's trade endpoints (server/api/trades)
export const isPrivileged = transition =>
  [
    transitions.REQUEST_TRADE,
    transitions.REQUEST_CHANGES,
    transitions.UPDATE_OFFER,
    transitions.ACCEPT,
  ].includes(transition);

export const isCompleted = transition =>
  [transitions.REVIEW_BY_CUSTOMER, transitions.EXPIRE_REVIEW_PERIOD].includes(transition);

// No money moves through this process: shipping is paid on the platform's Stripe account
export const isRefunded = transition => false;

export const supportedPayments = {};

export const getCheckoutPaymentTransitions = () => ({
  requestPaymentTransition: null,
  confirmPaymentTransition: null,
});

export const hasPaymentExpired = () => false;

export const statesNeedingProviderAttention = [
  states.REQUESTED,
  states.ACCEPTED,
  states.LABEL_READY,
];

export const statesNeedingCustomerAttention = [
  states.CHANGES_REQUESTED,
  states.ACCEPTED,
  states.DELIVERED,
];
