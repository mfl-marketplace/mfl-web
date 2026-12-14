const log = require('../../log');
const stripe = require('../stripe');
const { getPlans, toPublicPlan } = require('./plans');
const { getMembershipSubscriptions, describeMembership } = require('./subscription');
const { syncCustomer } = require('./sync');
const { MembershipError, INVALID_CHECKOUT_SESSION } = require('./errors');

// A plan change that waits for the end of the period lives in a subscription schedule. The page
// works without it, so a failure to read it is only logged.
const retrieveScheduleMaybe = async subscription => {
  const scheduleId = stripe.toId(subscription.schedule);
  if (!scheduleId) {
    return null;
  }
  try {
    return await stripe.retrieveSubscriptionSchedule(scheduleId);
  } catch (e) {
    log.error(e, 'membership-schedule-read-failed', { scheduleId });
    return null;
  }
};

/**
 * The plans, and the user's membership as it is in Stripe right now.
 *
 * @param {Object} params
 * @param {Object} params.currentUser Marketplace API current user
 * @param {string} [params.customerId] Stripe customer id, when it's newer than the user's metadata
 * @returns {Promise<Object>} { plans, membership, hasBillingAccount }; membership is null when the
 *   user isn't a member (see describeMembership for its shape)
 */
const getMembership = async ({ currentUser, customerId: knownCustomerId }) => {
  const plans = await getPlans();
  const customerId =
    knownCustomerId || currentUser.attributes.profile.metadata?.stripeCustomerId || null;

  let membership = null;
  if (customerId) {
    const subscriptions = await stripe.listCustomerSubscriptions(customerId);
    const [current] = getMembershipSubscriptions(subscriptions, plans);
    if (current) {
      const schedule = await retrieveScheduleMaybe(current);
      membership = describeMembership(current, plans, schedule);
    }
  }

  return {
    plans: plans.map(toPublicPlan),
    membership,
    hasBillingAccount: !!customerId,
  };
};

/**
 * Brings the user's membership on the marketplace up to date with Stripe, without waiting for the
 * webhook (which can be late, and doesn't reach a computer in development). The Manage
 * subscription page calls this when Stripe sends the user back from Checkout or the billing portal.
 *
 * @param {Object} params
 * @param {Object} params.currentUser Marketplace API current user
 * @param {string} [params.sessionId] Checkout Session id that Stripe added to the return URL
 * @returns {Promise<Object>} Same as getMembership
 */
const syncCurrentUser = async ({ currentUser, sessionId }) => {
  const userId = currentUser.id.uuid;
  let customerId = currentUser.attributes.profile.metadata?.stripeCustomerId || null;

  if (sessionId) {
    const session = await stripe.retrieveCheckoutSession(sessionId);
    const isOwnMembershipCheckout =
      session?.mode === 'subscription' && session.client_reference_id === userId;
    if (!isOwnMembershipCheckout) {
      throw new MembershipError(INVALID_CHECKOUT_SESSION, 400);
    }
    customerId = stripe.toId(session.customer) || customerId;
  }

  if (customerId) {
    await syncCustomer(customerId, { fallbackUserId: userId });
  }

  return getMembership({ currentUser, customerId });
};

module.exports = { getMembership, syncCurrentUser };
