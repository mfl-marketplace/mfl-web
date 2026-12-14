const {
  requestTrade,
  TradeError,
  LISTING_UNAVAILABLE,
  OFFER_INVALID,
} = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades { listingId, offeredListingId }: the current user offers one of their figures
// for another member's figure. Answers { transactionId }.
module.exports = tradeEndpoint('trade-request', ({ req, currentUser, sdk, trustedSdk }) => {
  const listingId = idParam(req.body?.listingId);
  const offeredListingId = idParam(req.body?.offeredListingId);
  if (!listingId) {
    throw new TradeError(LISTING_UNAVAILABLE, 400);
  }
  if (!offeredListingId) {
    throw new TradeError(OFFER_INVALID, 400);
  }
  return requestTrade({ sdk, trustedSdk, currentUser, listingId, offeredListingId });
});
