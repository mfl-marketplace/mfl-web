import { transitions } from '../../transactions/transactionProcessTrade';

// Transitions that share a state with another one but need their own activity feed message
const transitionMessages = [
  {
    transition: transitions.UPDATE_OFFER,
    translationId: 'TransactionPage.ActivityFeed.trade.offer-updated',
  },
];

/**
 * UI data for trades (process 'trade'). The trade section (TradeSection) has its own buttons, so
 * the template's action buttons, order panel and price breakdown stay hidden.
 *
 * @param {Object} txInfo { transaction, transactionRole, ... }
 * @param {Object} processInfo { processName, processState, states, transitions }
 * @returns {Object} stateData
 */
export const getStateDataForTradeProcess = (txInfo, processInfo) => {
  const { processName, processState } = processInfo;
  return {
    processName,
    processState,
    showDetailCardHeadings: true,
    showActionButtons: false,
    showBreakDown: false,
    transitionMessages,
  };
};
