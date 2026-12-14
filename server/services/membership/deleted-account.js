const log = require('../../log');
const stripe = require('../stripe');

// Subscriptions that would still bill the customer
const BILLABLE_STATUSES = ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete'];

/**
 * Cancels the membership of a user who deleted their account, right away and without a refund
 * for the rest of the billing period. Sharetribe only removes the Stripe data it made itself, so
 * without this the member would keep paying.
 *
 * Never throws: the account is already gone, so a failure is logged for the operator to cancel the
 * subscription in the Stripe Dashboard.
 *
 * @param {string|null} customerId The user's Stripe customer id (profile.metadata.stripeCustomerId)
 * @returns {Promise<Array<string>>} Ids of the cancelled subscriptions
 */
const cancelMembershipOfDeletedAccount = async customerId => {
  if (!customerId) {
    return [];
  }
  try {
    const subscriptions = await stripe.listCustomerSubscriptions(customerId);
    const billable = subscriptions.filter(s => BILLABLE_STATUSES.includes(s.status));
    await Promise.all(billable.map(s => stripe.cancelSubscription(s.id)));
    return billable.map(s => s.id);
  } catch (e) {
    log.error(e, 'membership-cancel-after-account-deletion-failed', { customerId });
    return [];
  }
};

module.exports = { cancelMembershipOfDeletedAccount };
