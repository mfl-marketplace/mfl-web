const { updateOffer, TradeError, NOT_FOUND, OFFER_INVALID } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/offer { offeredListingId }: the requester offers another of their figures
// after the owner asked for changes. Answers { transactionId }.
module.exports = tradeEndpoint('trade-update-offer', ({ req, currentUser, sdk, trustedSdk }) => {
  const transactionId = idParam(req.params.id);
  const offeredListingId = idParam(req.body?.offeredListingId);
  if (!transactionId) {
    throw new TradeError(NOT_FOUND, 404);
  }
  if (!offeredListingId) {
    throw new TradeError(OFFER_INVALID, 400);
  }
  return updateOffer({ sdk, trustedSdk, currentUser, transactionId, offeredListingId });
});
