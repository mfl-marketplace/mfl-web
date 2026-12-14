jest.mock('../stripe');

const stripe = require('../stripe');
const {
  getPlans,
  clearPlanCache,
  findPlanById,
  findPlanForPrice,
  toPublicPlan,
} = require('./plans');
const { ALL_PRICES, PRICES } = require('./testFixtures');

describe('membership plans', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    clearPlanCache();
  });

  it('reads the plans from Stripe by lookup key, cheapest first', async () => {
    stripe.listPricesByLookupKeys.mockResolvedValue([...ALL_PRICES].reverse());

    const plans = await getPlans();

    expect(stripe.listPricesByLookupKeys).toHaveBeenCalledWith([
      'explorer_monthly',
      'collector_monthly',
      'master_collector_monthly',
    ]);
    expect(plans.map(p => [p.id, p.priceId, p.unitAmount, p.tradesPerMonth])).toEqual([
      ['explorer', 'price_explorer', 300, 2],
      ['collector', 'price_collector', 500, 4],
      ['master_collector', 'price_master', 1000, 10],
    ]);
  });

  it('caches the plans for five minutes', async () => {
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);

    await getPlans({ now: 0 });
    await getPlans({ now: 4 * 60 * 1000 });
    expect(stripe.listPricesByLookupKeys).toHaveBeenCalledTimes(1);

    await getPlans({ now: 6 * 60 * 1000 });
    expect(stripe.listPricesByLookupKeys).toHaveBeenCalledTimes(2);
  });

  it('fails when a plan has no active price', async () => {
    stripe.listPricesByLookupKeys.mockResolvedValue([PRICES.explorer, PRICES.collector]);

    await expect(getPlans()).rejects.toThrow('master_collector_monthly');
  });

  it('finds the plan of a price by id, lookup key or product', async () => {
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    const plans = await getPlans();

    expect(findPlanForPrice(plans, 'price_collector').id).toBe('collector');
    expect(findPlanForPrice(plans, PRICES.master).id).toBe('master_collector');
    const newPriceOfExplorer = { id: 'price_new', lookup_key: null, product: 'prod_e' };
    expect(findPlanForPrice(plans, newPriceOfExplorer).id).toBe('explorer');
    expect(findPlanForPrice(plans, { id: 'price_other', product: 'prod_other' })).toBeNull();
    expect(findPlanById(plans, 'nope')).toBeNull();
  });

  it('gives the browser no Stripe ids', async () => {
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    const [explorer] = await getPlans();

    expect(toPublicPlan(explorer)).toEqual({
      id: 'explorer',
      name: 'Explorer',
      unitAmount: 300,
      currency: 'usd',
      interval: 'month',
      intervalCount: 1,
      tradesPerMonth: 2,
    });
  });
});
