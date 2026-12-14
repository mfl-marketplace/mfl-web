const stripe = require('../stripe');
const sharetribe = require('../sharetribe');
const { getPlans, findPlanById } = require('./plans');
const { getMembershipSubscriptions } = require('./subscription');
const { getManageSubscriptionUrl } = require('./urls');
const { MembershipError, UNKNOWN_PLAN, MEMBERSHIP_EXISTS } = require('./errors');

const getLegalName = currentUser => {
  const { firstName, lastName } = currentUser.attributes.profile;
  return [firstName, lastName].filter(Boolean).join(' ') || undefined;
};

/**
 * The user's Stripe customer. It's made on the first checkout and saved to the user's profile
 * metadata, which only the marketplace can write, so the billing portal can trust it.
 *
 * @param {Object} currentUser Marketplace API current user
 * @returns {Promise<string>} Stripe customer id
 */
const ensureCustomer = async currentUser => {
  const userId = currentUser.id.uuid;
  const savedCustomerId = currentUser.attributes.profile.metadata?.stripeCustomerId;

  if (savedCustomerId) {
    const saved = await stripe.retrieveCustomer(savedCustomerId);
    if (saved && !saved.deleted) {
      return saved.id;
    }
  }

  const customer = await stripe.createCustomer({
    email: currentUser.attributes.email,
    name: getLegalName(currentUser),
    metadata: { sharetribeUserId: userId },
    // Two quick clicks make one customer
    idempotencyKey: `membership-customer-${userId}-${savedCustomerId || 'first'}`,
  });
  await sharetribe.updateUserMetadata(userId, { stripeCustomerId: customer.id });
  return customer.id;
};

/**
 * A Stripe Checkout Session that starts a membership on the given plan.
 * Plan changes of members go through the billing portal instead.
 *
 * @param {Object} params
 * @param {Object} params.currentUser Marketplace API current user
 * @param {string} params.planId Plan id, e.g. 'explorer'
 * @returns {Promise<Object>} { url } of the Stripe Checkout page
 */
const createCheckoutSession = async ({ currentUser, planId }) => {
  const plans = await getPlans();
  const plan = findPlanById(plans, planId);
  if (!plan) {
    throw new MembershipError(UNKNOWN_PLAN, 400);
  }

  const userId = currentUser.id.uuid;
  const customerId = await ensureCustomer(currentUser);

  const subscriptions = await stripe.listCustomerSubscriptions(customerId);
  if (getMembershipSubscriptions(subscriptions, plans).length > 0) {
    throw new MembershipError(MEMBERSHIP_EXISTS, 409);
  }

  // Only the newest checkout can be paid, so two open tabs can't start two memberships.
  const openSessions = await stripe.listOpenCheckoutSessions(customerId);
  await Promise.all(openSessions.map(session => stripe.expireCheckoutSession(session.id)));

  const metadata = { sharetribeUserId: userId, membershipPlan: plan.id };
  const session = await stripe.createCheckoutSession({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: userId,
    line_items: [{ price: plan.priceId, quantity: 1 }],
    metadata,
    subscription_data: { metadata },
    // Memberships are charged in USD only: no local-currency prices for visitors abroad.
    adaptive_pricing: { enabled: false },
    success_url: getManageSubscriptionUrl('checkout=success&session_id={CHECKOUT_SESSION_ID}'),
    cancel_url: getManageSubscriptionUrl('checkout=cancelled'),
  });

  return { url: session.url };
};

module.exports = { ensureCustomer, createCheckoutSession };
