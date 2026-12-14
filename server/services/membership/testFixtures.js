/**
 * Stripe objects for the membership tests, in the shape the Stripe API returns them.
 * Not a test file: jest only runs *.test.js.
 */
const product = (id, name, trades) => ({
  id,
  object: 'product',
  name,
  metadata: { trades_per_month: String(trades) },
});

const price = (id, lookupKey, amount, prod) => ({
  id,
  object: 'price',
  lookup_key: lookupKey,
  unit_amount: amount,
  currency: 'usd',
  recurring: { interval: 'month', interval_count: 1 },
  product: prod,
});

const PRICES = {
  explorer: price('price_explorer', 'explorer_monthly', 300, product('prod_e', 'Explorer', 2)),
  collector: price('price_collector', 'collector_monthly', 500, product('prod_c', 'Collector', 4)),
  master: price(
    'price_master',
    'master_collector_monthly',
    1000,
    product('prod_m', 'Master Collector', 10)
  ),
};

const ALL_PRICES = [PRICES.explorer, PRICES.collector, PRICES.master];

const PERIOD_END = 1767225600; // 2026-01-01T00:00:00Z

const subscription = ({
  id = 'sub_1',
  status = 'active',
  priceObj = PRICES.collector,
  created = 1764547200,
  customer = 'cus_1',
  cancelAt = null,
  cancelAtPeriodEnd = false,
  schedule = null,
  metadata = {},
} = {}) => ({
  id,
  object: 'subscription',
  status,
  created,
  customer,
  cancel_at: cancelAt,
  cancel_at_period_end: cancelAtPeriodEnd,
  schedule,
  metadata,
  items: {
    data: [{ id: `si_${id}`, price: priceObj, current_period_end: PERIOD_END }],
  },
});

const customer = ({ id = 'cus_1', userId = 'user-1', deleted = false } = {}) =>
  deleted
    ? { id, object: 'customer', deleted: true }
    : { id, object: 'customer', metadata: { sharetribeUserId: userId } };

const currentUser = ({ id = 'user-1', stripeCustomerId } = {}) => ({
  id: { uuid: id },
  type: 'currentUser',
  attributes: {
    email: 'collector@example.com',
    profile: {
      firstName: 'Ada',
      lastName: 'Brick',
      metadata: stripeCustomerId ? { stripeCustomerId } : {},
    },
  },
});

const integrationUser = ({ id = 'user-1', stripeCustomerId, deleted = false } = {}) => ({
  id: { uuid: id },
  type: 'user',
  attributes: {
    deleted,
    profile: { metadata: stripeCustomerId ? { stripeCustomerId } : {} },
  },
});

module.exports = {
  PRICES,
  ALL_PRICES,
  PERIOD_END,
  subscription,
  customer,
  currentUser,
  integrationUser,
};
