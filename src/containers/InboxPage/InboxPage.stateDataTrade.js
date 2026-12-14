import { CONDITIONAL_RESOLVER_WILDCARD, ConditionalResolver } from '../../transactions/transaction';

/**
 * Inbox row data for trades (process 'trade'). The trade's own states follow parcel 1 (the
 * owner's figure to the requester); the trade page shows both parcels.
 *
 * @param {Object} txInfo { transaction, transactionRole }
 * @param {Object} processInfo { processName, processState, states }
 * @returns {Object} stateData
 */
export const getStateDataForTradeProcess = (txInfo, processInfo) => {
  const { transactionRole } = txInfo;
  const { processName, processState, states } = processInfo;
  const _ = CONDITIONAL_RESOLVER_WILDCARD;
  const CUSTOMER = 'customer';
  const PROVIDER = 'provider';

  const actionFor = role =>
    role === PROVIDER
      ? { processName, processState, actionNeeded: true, isSaleNotification: true }
      : { processName, processState, actionNeeded: true, isOrderNotification: true };

  return (
    new ConditionalResolver([processState, transactionRole])
      .cond([states.REQUESTED, PROVIDER], () => actionFor(PROVIDER))
      .cond([states.CHANGES_REQUESTED, CUSTOMER], () => actionFor(CUSTOMER))
      // Both members pay for the parcel coming to them
      .cond([states.ACCEPTED, _], () => actionFor(transactionRole))
      // Both members ship their figure
      .cond([states.LABEL_READY, _], () => actionFor(transactionRole))
      .cond([states.DELIVERED, CUSTOMER], () => actionFor(CUSTOMER))
      .cond([states.RECEIVED, CUSTOMER], () => actionFor(CUSTOMER))
      .cond([states.DECLINED, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.WITHDRAWN, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.EXPIRED, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.PAYMENT_EXPIRED, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.CANCELLED, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.REVIEWED, _], () => ({ processName, processState, isFinal: true }))
      .cond([states.COMPLETED, _], () => ({ processName, processState, isFinal: true }))
      .default(() => ({ processName, processState }))
      .resolve()
  );
};
