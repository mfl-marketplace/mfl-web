const { quoteShipping, TradeError, NOT_FOUND } = require('../../services/trades');
const { tradeEndpoint, idParam } = require('./endpoint');

// POST /api/trades/:id/shipping/quote: the price of the parcel coming to the member, and a
// Customer Session for the Payment Element. Answers { quote, payBy, customerSessionClientSecret }.
module.exports = tradeEndpoint(
  'trade-shipping-quote',
  ({ req, currentUser, sdk }) => {
    const transactionId = idParam(req.params.id);
    if (!transactionId) {
      throw new TradeError(NOT_FOUND, 404);
    }
    return quoteShipping({ sdk, currentUser, transactionId });
  },
  { trusted: false }
);
