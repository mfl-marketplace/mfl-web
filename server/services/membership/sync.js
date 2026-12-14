const log = require('../../log');
const stripe = require('../stripe');
const sharetribe = require('../sharetribe');
const { getPlans, findPlanForPrice } = require('./plans');
const { getMembershipSubscriptions, getSubscriptionItem } = require('./subscription');

/**
 * Writes the membership to the Sharetribe user:
 *
 * - profile.metadata, which only the marketplace can write, so users can't give themselves a plan:
 *   stripeCustomerId, membershipPlan ('explorer', 'collector', 'master_collector' or null) and
 *   tradesPerMonth (the plan's monthly trade allowance, or null)
 * - permissions: postListings and initiateTransactions are allowed while the membership lasts and
 *   denied after it ends. Console's access control requires both, so new users start without.
 *
 * Billing details (status, dates) are not stored, because profile metadata is public. The Manage
 * subscription page reads them from Stripe.
 */
const writeMembership = async (userId, { customerId, plan }) => {
  const isMember = !!plan;
  await sharetribe.updateUserMetadata(userId, {
    stripeCustomerId: customerId,
    membershipPlan: isMember ? plan.id : null,
    tradesPerMonth: isMember ? plan.tradesPerMonth : null,
  });
  await sharetribe.updateUserPermissions(userId, {
    postListings: isMember,
    initiateTransactions: isMember,
  });
};

/**
 * Brings a Stripe customer's membership on the marketplace up to date.
 *
 * It always reads the customer's current subscriptions from Stripe, so events that arrive late,
 * out of order or more than once all end in the same state.
 *
 * @param {string} customerId Stripe customer id
 * @param {Object} [options]
 * @param {string} [options.fallbackUserId] Sharetribe user id when the customer doesn't have one in
 *   its metadata (e.g. the customer was deleted, or made in the Stripe Dashboard)
 * @returns {Promise<Object>} { synced, userId, planId }
 */
const syncCustomer = async (customerId, { fallbackUserId } = {}) => {
  const customer = await stripe.retrieveCustomer(customerId);
  const isCustomerGone = !customer || !!customer.deleted;

  // The checkout endpoint made the customer for this user, so its user id wins.
  const userId = (!isCustomerGone && customer.metadata?.sharetribeUserId) || fallbackUserId;
  if (!userId) {
    log.error(new Error('No Sharetribe user for the Stripe customer'), 'membership-sync-no-user', {
      customerId,
    });
    return { synced: false };
  }

  const user = await sharetribe.showUser(userId);
  if (!user || user.attributes.deleted) {
    // E.g. the account was deleted. Its subscriptions were cancelled then (see deleted-account.js).
    return { synced: false, userId };
  }

  // A user gets a new customer when theirs was deleted in Stripe. Events of the old one are stale.
  const savedCustomerId = user.attributes.profile.metadata?.stripeCustomerId;
  if (savedCustomerId && savedCustomerId !== customerId) {
    log.error(new Error('Event for a replaced Stripe customer'), 'membership-sync-stale-customer', {
      customerId,
    });
    return { synced: false, userId };
  }

  if (isCustomerGone) {
    // Deleting a customer in Stripe cancels its subscriptions. The next checkout makes a new one.
    await writeMembership(userId, { customerId: null, plan: null });
    return { synced: true, userId, planId: null };
  }

  const [plans, subscriptions] = await Promise.all([
    getPlans(),
    stripe.listCustomerSubscriptions(customer.id),
  ]);
  const [current, ...duplicates] = getMembershipSubscriptions(subscriptions, plans);

  // Checkout doesn't start while there is a membership, and starting one expires the customer's
  // other open checkouts, so a second membership is rare (e.g. one made in the Stripe Dashboard).
  // The newest is kept. The others are cancelled and their unused time goes to the customer's
  // balance, which pays towards the next invoice.
  for (const duplicate of duplicates) {
    await stripe.cancelSubscriptionWithCredit(duplicate.id);
    log.error(new Error('Cancelled a second membership'), 'membership-duplicate-cancelled', {
      customerId,
      subscriptionId: duplicate.id,
      keptSubscriptionId: current.id,
    });
  }

  const plan = current ? findPlanForPrice(plans, getSubscriptionItem(current).price) : null;
  await writeMembership(userId, { customerId: customer.id, plan });
  return { synced: true, userId, planId: plan ? plan.id : null };
};

module.exports = { syncCustomer };
