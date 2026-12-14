const { cancelTrade, TradeError, NOT_FOUND } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/cancel: either member cancels before the labels exist. Answers
// { transactionId }.
module.exports = tradeEndpoint(
  'trade-cancel',
  ({ req, currentUser, sdk }) => {
    const transactionId = idParam(req.params.id);
    if (!transactionId) {
      throw new TradeError(NOT_FOUND, 404);
    }
    return cancelTrade({ sdk, currentUser, transactionId });
  },
  { trusted: false }
);
