const { createBillingPortalSession } = require('../../services/membership');
const { membershipEndpoint, badRequest } = require('./endpoint');

// POST /api/membership/billing-portal { planId? }: Stripe customer portal URL. With a planId the
// portal opens on confirming the change to that plan.
module.exports = membershipEndpoint('billing-portal', ({ req, currentUser }) => {
  const { planId } = req.body || {};
  if (planId != null && typeof planId !== 'string') {
    throw badRequest();
  }
  return createBillingPortalSession({ currentUser, planId: planId || undefined });
});
