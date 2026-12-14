const { syncCurrentUser } = require('../../services/membership');
const { membershipEndpoint, badRequest } = require('./endpoint');

const CHECKOUT_SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{1,250}$/;

// POST /api/membership/sync { sessionId? }: brings the user's membership up to date with Stripe
// when Stripe sends them back from Checkout (with the session id) or the billing portal.
module.exports = membershipEndpoint('sync', ({ req, currentUser }) => {
  const { sessionId } = req.body || {};
  if (sessionId != null && !CHECKOUT_SESSION_ID.test(sessionId)) {
    throw badRequest();
  }
  return syncCurrentUser({ currentUser, sessionId: sessionId || undefined });
});
