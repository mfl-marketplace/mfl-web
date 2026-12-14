const { TRADE_PROCESS, SHIPMENT_PROCESS } = require('./processes');

const TRADE_PROCESSES = [TRADE_PROCESS, SHIPMENT_PROCESS];

/**
 * True for the trade processes, given a process name ('trade') or alias ('trade/release-1').
 * Their privileged transitions write metadata the trade rules depend on, so only the trade
 * endpoints (server/api/trades) may run them, never the template's generic privileged endpoints.
 *
 * @param {string} [processNameOrAlias]
 * @returns {boolean}
 */
const isTradeProcess = processNameOrAlias =>
  typeof processNameOrAlias === 'string' &&
  TRADE_PROCESSES.includes(processNameOrAlias.split('/')[0]);

/**
 * An error for handleError (server/api-util/sdk.js): 403 without logging.
 *
 * @returns {Error}
 */
const tradeProcessForbiddenError = () => {
  const error = new Error('Trade transitions go through /api/trades');
  error.status = 403;
  error.statusText = 'Forbidden';
  error.data = {};
  return error;
};

module.exports = { isTradeProcess, tradeProcessForbiddenError };
