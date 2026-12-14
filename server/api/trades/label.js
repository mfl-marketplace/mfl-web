const log = require('../../log');
const { getSdk } = require('../../api-util/sdk');
const { getLabelUrl, TradeError, NOT_FOUND } = require('../../services/trades');
const { idParam } = require('./endpoint');

// GET /api/trades/:id/label: opens the label of the parcel the member sends (a PDF on Shippo).
// A link opens it in a new tab, so the answer is a redirect, or a short text when there's none.
module.exports = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const transactionId = idParam(req.params.id);
    if (!transactionId) {
      throw new TradeError(NOT_FOUND, 404);
    }
    const url = await getLabelUrl({
      sdk: getSdk(req, res),
      currentUser: req.currentUser,
      transactionId,
    });
    res.redirect(303, url);
  } catch (e) {
    if (e instanceof TradeError) {
      res
        .status(e.status)
        .type('text/plain')
        .send('The label is not available.');
    } else {
      log.error(e, 'trade-label-failed');
      res
        .status(500)
        .type('text/plain')
        .send('The label could not be opened. Please try again.');
    }
  }
};
