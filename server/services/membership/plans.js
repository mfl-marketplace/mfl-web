const { listPricesByLookupKeys } = require('../stripe');

/**
 * The membership plans, cheapest first. Each is a monthly Stripe price found by its lookup key, so
 * the sandbox and live accounts can have different price ids. The name and the
 * monthly trade allowance (product metadata `trades_per_month`) come from the Stripe product.
 */
const PLAN_DEFINITIONS = [
  { id: 'explorer', lookupKey: 'explorer_monthly' },
  { id: 'collector', lookupKey: 'collector_monthly' },
  { id: 'master_collector', lookupKey: 'master_collector_monthly' },
];

const CACHE_TTL_MS = 5 * 60 * 1000;
let cache = null;

const parseTradesPerMonth = value => {
  const number = Number.parseInt(value, 10);
  return Number.isInteger(number) && number >= 0 ? number : null;
};

const productIdOf = price =>
  price?.product && typeof price.product === 'object' ? price.product.id : price?.product || null;

const toPlan = (definition, price) => {
  const product = price.product && typeof price.product === 'object' ? price.product : {};
  return {
    id: definition.id,
    priceId: price.id,
    productId: productIdOf(price),
    name: product.name || definition.id,
    unitAmount: price.unit_amount,
    currency: price.currency,
    interval: price.recurring?.interval || null,
    intervalCount: price.recurring?.interval_count || 1,
    tradesPerMonth: parseTradesPerMonth(product.metadata?.trades_per_month),
  };
};

/**
 * The plans with their Stripe prices, in the order of PLAN_DEFINITIONS. Cached for five minutes.
 * Throws when a plan has no active price, so a broken catalogue doesn't go unnoticed.
 *
 * @param {Object} [options]
 * @param {number} [options.now] Current time in milliseconds (for tests)
 * @returns {Promise<Array<Object>>}
 */
const getPlans = async ({ now = Date.now() } = {}) => {
  if (cache && cache.expiresAt > now) {
    return cache.plans;
  }

  const prices = await listPricesByLookupKeys(PLAN_DEFINITIONS.map(d => d.lookupKey));
  const plans = PLAN_DEFINITIONS.map(definition => {
    const price = prices.find(p => p.lookup_key === definition.lookupKey);
    if (!price) {
      throw new Error(`No active Stripe price with the lookup key ${definition.lookupKey}.`);
    }
    return toPlan(definition, price);
  });

  cache = { plans, expiresAt: now + CACHE_TTL_MS };
  return plans;
};

const clearPlanCache = () => {
  cache = null;
};

/**
 * @param {Array<Object>} plans From getPlans
 * @param {string} planId
 * @returns {Object|null}
 */
const findPlanById = (plans, planId) => plans.find(plan => plan.id === planId) || null;

/**
 * The plan a Stripe price belongs to: the same price, the same lookup key, or a price of the same
 * product (e.g. after a price change in Stripe).
 *
 * @param {Array<Object>} plans From getPlans
 * @param {Object|string} price Stripe price, or a price id when it wasn't expanded
 * @returns {Object|null}
 */
const findPlanForPrice = (plans, price) => {
  if (!price) {
    return null;
  }
  if (typeof price === 'string') {
    return plans.find(plan => plan.priceId === price) || null;
  }
  const definition = PLAN_DEFINITIONS.find(d => d.lookupKey === price.lookup_key);
  const productId = productIdOf(price);
  return (
    plans.find(plan => plan.priceId === price.id) ||
    (definition ? findPlanById(plans, definition.id) : null) ||
    (productId ? plans.find(plan => plan.productId === productId) : null) ||
    null
  );
};

/**
 * The plan as the browser gets it, without Stripe ids.
 *
 * @param {Object} plan
 * @returns {Object}
 */
const toPublicPlan = plan => ({
  id: plan.id,
  name: plan.name,
  unitAmount: plan.unitAmount,
  currency: plan.currency,
  interval: plan.interval,
  intervalCount: plan.intervalCount,
  tradesPerMonth: plan.tradesPerMonth,
});

module.exports = {
  PLAN_DEFINITIONS,
  getPlans,
  clearPlanCache,
  findPlanById,
  findPlanForPrice,
  toPublicPlan,
};
