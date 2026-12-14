// Work on one trade runs one at a time in this server process: a payment arriving from the browser
// and from the Stripe webhook at once, or both members paying at once, must not buy labels twice.
// The app runs as one process; with more, label purchases would need a shared lock.
const queues = new Map();

/**
 * Runs `work` after the trade's earlier work in this process has finished.
 *
 * @param {string} tradeId
 * @param {Function} work () => Promise
 * @returns {Promise} What `work` returns
 */
const withTradeLock = (tradeId, work) => {
  const previous = queues.get(tradeId) || Promise.resolve();
  const result = previous.then(() => work());
  const settled = result.then(() => null, () => null);
  queues.set(tradeId, settled);
  settled.then(() => {
    if (queues.get(tradeId) === settled) {
      queues.delete(tradeId);
    }
  });
  return result;
};

module.exports = { withTradeLock };
