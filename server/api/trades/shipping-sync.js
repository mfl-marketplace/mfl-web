const { syncShipping, TradeError, NOT_FOUND } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/shipping/sync { paymentIntentId? }: records the member's payment after the
// bank's check, then brings the trade's shipping up to date. Answers { transactionId, status }.
module.exports = tradeEndpoint(
  'trade-shipping-sync',
  ({ req, currentUser, sdk }) => {
    const transactionId = idParam(req.params.id);
    if (!transactionId) {
      throw new TradeError(NOT_FOUND, 404);
    }
    const { paymentIntentId } = req.body || {};
    return syncShipping({ sdk, currentUser, transactionId, paymentIntentId });
  },
  { trusted: false }
);
