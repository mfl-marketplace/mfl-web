jest.mock('../stripe');

const stripe = require('../stripe');
const { getPlans, clearPlanCache } = require('./plans');
const { getMembershipSubscriptions, describeMembership } = require('./subscription');
const { ALL_PRICES, PRICES, PERIOD_END, subscription } = require('./testFixtures');

const NOW = (PERIOD_END - 10 * 24 * 3600) * 1000;
const periodEndIso = new Date(PERIOD_END * 1000).toISOString();

describe('membership subscriptions', () => {
  let plans;

  beforeEach(async () => {
    jest.resetAllMocks();
    clearPlanCache();
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    plans = await getPlans();
  });

  it('keeps entitled subscriptions on a plan, newest first', () => {
    const subs = [
      subscription({ id: 'sub_old', created: 1 }),
      subscription({ id: 'sub_canceled', status: 'canceled', created: 3 }),
      subscription({ id: 'sub_incomplete', status: 'incomplete', created: 4 }),
      subscription({ id: 'sub_other_product', priceObj: { id: 'price_x', product: 'prod_x' } }),
      subscription({ id: 'sub_past_due', status: 'past_due', created: 2 }),
    ];

    expect(getMembershipSubscriptions(subs, plans).map(s => s.id)).toEqual([
      'sub_past_due',
      'sub_old',
    ]);
  });

  it('describes a membership that renews', () => {
    expect(describeMembership(subscription(), plans, null, { now: NOW })).toEqual({
      planId: 'collector',
      status: 'active',
      currentPeriodEnd: periodEndIso,
      cancelAt: null,
      scheduledPlanId: null,
      scheduledChangeAt: null,
    });
  });

  it('describes a membership that ends at the end of the period', () => {
    const atPeriodEnd = subscription({ cancelAtPeriodEnd: true });
    expect(describeMembership(atPeriodEnd, plans, null, { now: NOW }).cancelAt).toBe(periodEndIso);

    const atDate = subscription({ cancelAt: PERIOD_END - 3600 });
    expect(describeMembership(atDate, plans, null, { now: NOW }).cancelAt).toBe(
      new Date((PERIOD_END - 3600) * 1000).toISOString()
    );
  });

  it('describes a downgrade that waits for the end of the period', () => {
    const schedule = {
      id: 'sub_sched_1',
      status: 'active',
      phases: [
        { start_date: PERIOD_END - 30 * 24 * 3600, items: [{ price: PRICES.collector }] },
        { start_date: PERIOD_END, items: [{ price: PRICES.explorer }] },
      ],
    };

    const membership = describeMembership(subscription(), plans, schedule, { now: NOW });

    expect(membership.scheduledPlanId).toBe('explorer');
    expect(membership.scheduledChangeAt).toBe(periodEndIso);
  });
});
