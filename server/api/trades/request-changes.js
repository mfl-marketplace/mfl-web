const {
  requestChanges,
  TradeError,
  NOT_FOUND,
  REQUESTED_FIGURE_INVALID,
} = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/request-changes { requestedListingId? }: the owner asks for a different
// figure, optionally one of the requester's. Answers { transactionId }.
module.exports = tradeEndpoint('trade-request-changes', ({ req, currentUser, sdk, trustedSdk }) => {
  const transactionId = idParam(req.params.id);
  if (!transactionId) {
    throw new TradeError(NOT_FOUND, 404);
  }
  const requested = req.body?.requestedListingId;
  const requestedListingId = requested == null ? null : idParam(requested);
  if (requested != null && !requestedListingId) {
    throw new TradeError(REQUESTED_FIGURE_INVALID, 400);
  }
  return requestChanges({ sdk, trustedSdk, currentUser, transactionId, requestedListingId });
});
