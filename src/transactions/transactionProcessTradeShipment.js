/**
 * Transaction process graph for parcel 2 of a trade:
 *   - trade-shipment (T2)
 *
 * The server starts it when the owner accepts a trade. It's not in transaction.js PROCESSES, so
 * the inbox never lists it: the trade page (T1) shows it. Keep in sync with
 * ext/transaction-processes/trade-shipment/process.edn.
 */
import {
  shippingTransitions,
  shippingStates,
  shippingGraphStates,
} from './transactionProcessTrade';

export const transitions = {
  INITIATE_SHIPMENT: 'transition/initiate-shipment',
  ...shippingTransitions,
};

export const states = {
  INITIAL: 'initial',
  AWAITING_PAYMENT: 'awaiting-payment',
  ...shippingStates,
};

export const graph = {
  id: 'trade-shipment/release-1',
  initial: states.INITIAL,
  states: {
    [states.INITIAL]: {
      on: { [transitions.INITIATE_SHIPMENT]: states.AWAITING_PAYMENT },
    },
    ...shippingGraphStates(states.AWAITING_PAYMENT),
  },
};

/**
 * The state after a transition, e.g. 'label-ready'.
 *
 * @param {string} lastTransition
 * @returns {string|null}
 */
export const getStateAfterTransition = lastTransition => {
  const found = Object.values(graph.states).find(state => state.on?.[lastTransition]);
  return found ? found.on[lastTransition] : null;
};
