const { acceptTrade, TradeError, NOT_FOUND } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/accept: the owner accepts; both figures are reserved and the linked
// shipment starts. Answers { transactionId, shipmentTransactionId }.
module.exports = tradeEndpoint('trade-accept', ({ req, currentUser, sdk, trustedSdk }) => {
  const transactionId = idParam(req.params.id);
  if (!transactionId) {
    throw new TradeError(NOT_FOUND, 404);
  }
  return acceptTrade({ sdk, trustedSdk, currentUser, transactionId });
});
