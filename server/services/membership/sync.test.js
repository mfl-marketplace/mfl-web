jest.mock('../stripe');
jest.mock('../sharetribe');
jest.mock('../../log');

const stripe = require('../stripe');
const sharetribe = require('../sharetribe');
const { clearPlanCache } = require('./plans');
const { syncCustomer } = require('./sync');
const { ALL_PRICES, PRICES, subscription, customer, integrationUser } = require('./testFixtures');

const member = { postListings: true, initiateTransactions: true };
const nonMember = { postListings: false, initiateTransactions: false };

describe('syncCustomer', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    clearPlanCache();
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    stripe.retrieveCustomer.mockResolvedValue(customer());
    sharetribe.showUser.mockResolvedValue(integrationUser({ stripeCustomerId: 'cus_1' }));
    sharetribe.updateUserMetadata.mockResolvedValue({});
    sharetribe.updateUserPermissions.mockResolvedValue({});
  });

  it('gives a member their plan and the rights to list and trade', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);

    const result = await syncCustomer('cus_1');

    expect(result).toEqual({ synced: true, userId: 'user-1', planId: 'collector' });
    expect(sharetribe.updateUserMetadata).toHaveBeenCalledWith('user-1', {
      stripeCustomerId: 'cus_1',
      membershipPlan: 'collector',
      tradesPerMonth: 4,
    });
    expect(sharetribe.updateUserPermissions).toHaveBeenCalledWith('user-1', member);
  });

  it('keeps the rights while Stripe retries a failed payment', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription({ status: 'past_due' })]);

    await syncCustomer('cus_1');

    expect(sharetribe.updateUserPermissions).toHaveBeenCalledWith('user-1', member);
  });

  it('takes the plan and the rights away when the membership ends', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([
      subscription({ status: 'canceled' }),
      subscription({ id: 'sub_2', status: 'unpaid' }),
    ]);

    const result = await syncCustomer('cus_1');

    expect(result.planId).toBeNull();
    expect(sharetribe.updateUserMetadata).toHaveBeenCalledWith('user-1', {
      stripeCustomerId: 'cus_1',
      membershipPlan: null,
      tradesPerMonth: null,
    });
    expect(sharetribe.updateUserPermissions).toHaveBeenCalledWith('user-1', nonMember);
  });

  it('keeps the newest of two memberships and cancels the other with credit', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([
      subscription({ id: 'sub_old', created: 100, priceObj: PRICES.explorer }),
      subscription({ id: 'sub_new', created: 200, priceObj: PRICES.master }),
    ]);

    const result = await syncCustomer('cus_1');

    expect(stripe.cancelSubscriptionWithCredit).toHaveBeenCalledTimes(1);
    expect(stripe.cancelSubscriptionWithCredit).toHaveBeenCalledWith('sub_old');
    expect(result.planId).toBe('master_collector');
  });

  it('uses the fallback user when the customer has none', async () => {
    stripe.retrieveCustomer.mockResolvedValue({ id: 'cus_1', metadata: {} });
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);

    const result = await syncCustomer('cus_1', { fallbackUserId: 'user-1' });

    expect(result.synced).toBe(true);
    expect(sharetribe.showUser).toHaveBeenCalledWith('user-1');
  });

  it('ends the membership when the customer was deleted in Stripe', async () => {
    stripe.retrieveCustomer.mockResolvedValue(customer({ deleted: true }));

    const result = await syncCustomer('cus_1', { fallbackUserId: 'user-1' });

    expect(result).toEqual({ synced: true, userId: 'user-1', planId: null });
    expect(sharetribe.updateUserMetadata).toHaveBeenCalledWith('user-1', {
      stripeCustomerId: null,
      membershipPlan: null,
      tradesPerMonth: null,
    });
    expect(sharetribe.updateUserPermissions).toHaveBeenCalledWith('user-1', nonMember);
    expect(stripe.listCustomerSubscriptions).not.toHaveBeenCalled();
  });

  it('leaves deleted users alone', async () => {
    sharetribe.showUser.mockResolvedValue(integrationUser({ deleted: true }));

    const result = await syncCustomer('cus_1');

    expect(result.synced).toBe(false);
    expect(sharetribe.updateUserMetadata).not.toHaveBeenCalled();
    expect(sharetribe.updateUserPermissions).not.toHaveBeenCalled();
  });

  it('ignores a customer that the user no longer uses', async () => {
    sharetribe.showUser.mockResolvedValue(integrationUser({ stripeCustomerId: 'cus_newer' }));
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);

    const result = await syncCustomer('cus_1');

    expect(result.synced).toBe(false);
    expect(sharetribe.updateUserPermissions).not.toHaveBeenCalled();
  });

  it('does nothing without a user to update', async () => {
    stripe.retrieveCustomer.mockResolvedValue({ id: 'cus_1', metadata: {} });

    const result = await syncCustomer('cus_1');

    expect(result.synced).toBe(false);
    expect(sharetribe.showUser).not.toHaveBeenCalled();
  });
});
