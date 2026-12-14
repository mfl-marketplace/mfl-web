const log = require('../../log');
const stripe = require('../stripe');
const { getPlans, findPlanById } = require('./plans');
const { getMembershipSubscriptions, getSubscriptionItem } = require('./subscription');
const { getManageSubscriptionUrl } = require('./urls');
const { MembershipError, UNKNOWN_PLAN, NO_BILLING_ACCOUNT } = require('./errors');

// Portal flow that opens straight on "confirm the change to this plan"
const getPlanChangeFlow = async (customerId, plans, plan, returnUrl) => {
  const subscriptions = await stripe.listCustomerSubscriptions(customerId);
  const [current] = getMembershipSubscriptions(subscriptions, plans);
  const item = getSubscriptionItem(current);
  if (!current || !item || item.price?.id === plan.priceId) {
    return null;
  }

  return {
    type: 'subscription_update_confirm',
    subscription_update_confirm: {
      subscription: current.id,
      items: [{ id: item.id, price: plan.priceId, quantity: 1 }],
    },
    after_completion: { type: 'redirect', redirect: { return_url: returnUrl } },
  };
};

/**
 * A Stripe customer portal session, where the member manages billing: changes or cancels the plan,
 * updates the card and sees invoices. With a planId the portal opens on confirming the change to
 * that plan. What the portal allows (plans to switch between, when downgrades and cancellations
 * take effect) is set in the Stripe Dashboard: Settings > Billing > Customer portal.
 *
 * @param {Object} params
 * @param {Object} params.currentUser Marketplace API current user
 * @param {string} [params.planId] Plan to change to, e.g. 'master_collector'
 * @returns {Promise<Object>} { url } of the portal
 */
const createBillingPortalSession = async ({ currentUser, planId }) => {
  const customerId = currentUser.attributes.profile.metadata?.stripeCustomerId;
  if (!customerId) {
    throw new MembershipError(NO_BILLING_ACCOUNT, 409);
  }

  const returnUrl = getManageSubscriptionUrl('portal=return');
  const params = { customer: customerId, return_url: returnUrl };

  if (planId) {
    const plans = await getPlans();
    const plan = findPlanById(plans, planId);
    if (!plan) {
      throw new MembershipError(UNKNOWN_PLAN, 400);
    }

    const flowData = await getPlanChangeFlow(customerId, plans, plan, returnUrl);
    if (flowData) {
      try {
        const session = await stripe.createBillingPortalSession({ ...params, flow_data: flowData });
        return { url: session.url };
      } catch (e) {
        // E.g. Stripe doesn't allow the flow for a subscription that is set to cancel. The portal's
        // own pages still let the member change the plan, so open those instead.
        if (e?.type !== 'StripeInvalidRequestError') {
          throw e;
        }
        log.error(e, 'membership-plan-change-flow-failed', { customerId, planId });
      }
    }
  }

  const session = await stripe.createBillingPortalSession(params);
  return { url: session.url };
};

module.exports = { createBillingPortalSession };
