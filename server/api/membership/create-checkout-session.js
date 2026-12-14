const { createCheckoutSession } = require('../../services/membership');
const { membershipEndpoint, badRequest } = require('./endpoint');

// POST /api/membership/checkout { planId }: Stripe Checkout URL for a new membership
module.exports = membershipEndpoint('checkout', ({ req, currentUser }) => {
  const { planId } = req.body || {};
  if (typeof planId !== 'string') {
    throw badRequest();
  }
  return createCheckoutSession({ currentUser, planId });
});
