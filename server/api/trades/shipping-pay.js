const { payShipping, TradeError, NOT_FOUND } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/shipping/pay { confirmationTokenId, expectedTotalCents }: a card hold for
// the member's parcel. Answers { transactionId, status: 'paid' }, or { transactionId,
// status: 'requires_action', paymentIntentId, clientSecret } when the bank wants a check.
module.exports = tradeEndpoint(
  'trade-shipping-pay',
  ({ req, currentUser, sdk }) => {
    const transactionId = idParam(req.params.id);
    if (!transactionId) {
      throw new TradeError(NOT_FOUND, 404);
    }
    const { confirmationTokenId, expectedTotalCents } = req.body || {};
    return payShipping({
      sdk,
      currentUser,
      transactionId,
      confirmationTokenId,
      expectedTotalCents,
    });
  },
  { trusted: false }
);
