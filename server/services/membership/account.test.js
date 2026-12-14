jest.mock('../stripe');
jest.mock('../../log');
jest.mock('./sync');

const stripe = require('../stripe');
const { syncCustomer } = require('./sync');
const { clearPlanCache } = require('./plans');
const { getMembership, syncCurrentUser } = require('./account');
const { INVALID_CHECKOUT_SESSION } = require('./errors');
const { ALL_PRICES, subscription, currentUser } = require('./testFixtures');

describe('membership account', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    clearPlanCache();
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    stripe.toId.mockImplementation(v => (v && typeof v === 'object' ? v.id : v) || null);
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);
    syncCustomer.mockResolvedValue({ synced: true });
  });

  it('shows the plans to a user who has never subscribed', async () => {
    const result = await getMembership({ currentUser: currentUser() });

    expect(result.plans.map(p => p.id)).toEqual(['explorer', 'collector', 'master_collector']);
    expect(result.membership).toBeNull();
    expect(result.hasBillingAccount).toBe(false);
    expect(stripe.listCustomerSubscriptions).not.toHaveBeenCalled();
  });

  it("shows a member's plan", async () => {
    const result = await getMembership({ currentUser: currentUser({ stripeCustomerId: 'cus_1' }) });

    expect(result.membership).toMatchObject({ planId: 'collector', status: 'active' });
    expect(result.hasBillingAccount).toBe(true);
  });

  it('syncs the customer of the user’s own checkout', async () => {
    stripe.retrieveCheckoutSession.mockResolvedValue({
      id: 'cs_test_1',
      mode: 'subscription',
      client_reference_id: 'user-1',
      customer: 'cus_1',
    });

    const result = await syncCurrentUser({ currentUser: currentUser(), sessionId: 'cs_test_1' });

    expect(syncCustomer).toHaveBeenCalledWith('cus_1', { fallbackUserId: 'user-1' });
    expect(stripe.listCustomerSubscriptions).toHaveBeenCalledWith('cus_1');
    expect(result.membership.planId).toBe('collector');
  });

  it("refuses another user's checkout", async () => {
    stripe.retrieveCheckoutSession.mockResolvedValue({
      mode: 'subscription',
      client_reference_id: 'user-2',
      customer: 'cus_2',
    });

    await expect(
      syncCurrentUser({ currentUser: currentUser(), sessionId: 'cs_test_2' })
    ).rejects.toMatchObject({ code: INVALID_CHECKOUT_SESSION, status: 400 });
    expect(syncCustomer).not.toHaveBeenCalled();
  });

  it('syncs the saved customer on return from the billing portal', async () => {
    await syncCurrentUser({ currentUser: currentUser({ stripeCustomerId: 'cus_1' }) });

    expect(stripe.retrieveCheckoutSession).not.toHaveBeenCalled();
    expect(syncCustomer).toHaveBeenCalledWith('cus_1', { fallbackUserId: 'user-1' });
  });
});
