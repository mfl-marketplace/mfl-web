const { findPlanForPrice } = require('./plans');

/**
 * Stripe subscription statuses that keep the membership. past_due keeps it while Stripe retries a
 * failed payment. When the retries run out, Stripe cancels the subscription or marks it unpaid
 * (Stripe Dashboard: Settings > Billing > Subscriptions and emails), and the membership ends.
 */
const ENTITLED_STATUSES = ['active', 'trialing', 'past_due'];

const isEntitled = subscription =>
  !!subscription && ENTITLED_STATUSES.includes(subscription.status);

// A membership subscription has one item: the plan's price.
const getSubscriptionItem = subscription => subscription?.items?.data?.[0] || null;

/**
 * The subscriptions that give a membership: entitled, on one of the plans, newest first.
 *
 * @param {Array<Object>} subscriptions Stripe subscriptions of a customer
 * @param {Array<Object>} plans From getPlans
 * @returns {Array<Object>}
 */
const getMembershipSubscriptions = (subscriptions, plans) =>
  subscriptions
    .filter(s => isEntitled(s) && findPlanForPrice(plans, getSubscriptionItem(s)?.price))
    .sort((a, b) => b.created - a.created);

const toIsoDate = seconds => (seconds ? new Date(seconds * 1000).toISOString() : null);

// The phase of a subscription schedule that starts next, e.g. a downgrade at the end of the period
const findNextPhase = (schedule, now) => {
  if (!schedule || !['not_started', 'active'].includes(schedule.status)) {
    return null;
  }
  const nowSeconds = Math.floor(now / 1000);
  return (schedule.phases || []).find(phase => phase.start_date > nowSeconds) || null;
};

/**
 * The membership a subscription gives, as the browser gets it.
 *
 * @param {Object} subscription Stripe subscription
 * @param {Array<Object>} plans From getPlans
 * @param {Object|null} schedule The subscription's schedule, if it has one
 * @param {Object} [options]
 * @param {number} [options.now] Current time in milliseconds (for tests)
 * @returns {Object} { planId, status, currentPeriodEnd, cancelAt, scheduledPlanId,
 *   scheduledChangeAt }, dates as ISO strings or null
 */
const describeMembership = (subscription, plans, schedule, { now = Date.now() } = {}) => {
  const item = getSubscriptionItem(subscription);
  const plan = findPlanForPrice(plans, item?.price);
  const currentPeriodEnd = toIsoDate(item?.current_period_end);
  const cancelAt = subscription.cancel_at
    ? toIsoDate(subscription.cancel_at)
    : subscription.cancel_at_period_end
    ? currentPeriodEnd
    : null;

  const nextPhase = findNextPhase(schedule, now);
  const scheduledPlan = nextPhase ? findPlanForPrice(plans, nextPhase.items?.[0]?.price) : null;
  const hasPlanChange = !!scheduledPlan && scheduledPlan.id !== plan?.id;

  return {
    planId: plan ? plan.id : null,
    status: subscription.status,
    currentPeriodEnd,
    cancelAt,
    scheduledPlanId: hasPlanChange ? scheduledPlan.id : null,
    scheduledChangeAt: hasPlanChange ? toIsoDate(nextPhase.start_date) : null,
  };
};

module.exports = {
  ENTITLED_STATUSES,
  isEntitled,
  getSubscriptionItem,
  getMembershipSubscriptions,
  describeMembership,
};
