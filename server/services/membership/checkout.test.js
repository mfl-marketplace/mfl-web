jest.mock('../stripe');
jest.mock('../sharetribe');
jest.mock('./urls', () => ({
  getManageSubscriptionUrl: query =>
    `https://mfl.example/account/manage-subscription${query ? `?${query}` : ''}`,
}));

const stripe = require('../stripe');
const sharetribe = require('../sharetribe');
const { clearPlanCache } = require('./plans');
const { createCheckoutSession } = require('./checkout');
const { MEMBERSHIP_EXISTS, UNKNOWN_PLAN } = require('./errors');
const { ALL_PRICES, subscription, currentUser } = require('./testFixtures');

describe('createCheckoutSession', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    clearPlanCache();
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    stripe.createCustomer.mockResolvedValue({ id: 'cus_new' });
    stripe.retrieveCustomer.mockResolvedValue({ id: 'cus_1', metadata: {} });
    stripe.listCustomerSubscriptions.mockResolvedValue([]);
    stripe.listOpenCheckoutSessions.mockResolvedValue([]);
    stripe.createCheckoutSession.mockResolvedValue({ url: 'https://checkout.stripe.com/c/pay/1' });
    sharetribe.updateUserMetadata.mockResolvedValue({});
  });

  it('makes a customer on the first checkout and saves it to the user', async () => {
    const result = await createCheckoutSession({ currentUser: currentUser(), planId: 'explorer' });

    expect(result).toEqual({ url: 'https://checkout.stripe.com/c/pay/1' });
    expect(stripe.createCustomer).toHaveBeenCalledWith({
      email: 'collector@example.com',
      name: 'Ada Brick',
      metadata: { sharetribeUserId: 'user-1' },
      idempotencyKey: 'membership-customer-user-1-first',
    });
    expect(sharetribe.updateUserMetadata).toHaveBeenCalledWith('user-1', {
      stripeCustomerId: 'cus_new',
    });
    expect(stripe.createCheckoutSession).toHaveBeenCalledWith({
      mode: 'subscription',
      customer: 'cus_new',
      client_reference_id: 'user-1',
      line_items: [{ price: 'price_explorer', quantity: 1 }],
      metadata: { sharetribeUserId: 'user-1', membershipPlan: 'explorer' },
      subscription_data: { metadata: { sharetribeUserId: 'user-1', membershipPlan: 'explorer' } },
      adaptive_pricing: { enabled: false },
      success_url:
        'https://mfl.example/account/manage-subscription?checkout=success&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: 'https://mfl.example/account/manage-subscription?checkout=cancelled',
    });
  });

  it('reuses the saved customer', async () => {
    await createCheckoutSession({
      currentUser: currentUser({ stripeCustomerId: 'cus_1' }),
      planId: 'collector',
    });

    expect(stripe.createCustomer).not.toHaveBeenCalled();
    expect(stripe.createCheckoutSession.mock.calls[0][0].customer).toBe('cus_1');
  });

  it('makes a new customer when the saved one was deleted in Stripe', async () => {
    stripe.retrieveCustomer.mockResolvedValue({ id: 'cus_1', deleted: true });

    await createCheckoutSession({
      currentUser: currentUser({ stripeCustomerId: 'cus_1' }),
      planId: 'collector',
    });

    expect(stripe.createCustomer.mock.calls[0][0].idempotencyKey).toBe(
      'membership-customer-user-1-cus_1'
    );
    expect(stripe.createCheckoutSession.mock.calls[0][0].customer).toBe('cus_new');
  });

  it('refuses a second membership', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);

    await expect(
      createCheckoutSession({
        currentUser: currentUser({ stripeCustomerId: 'cus_1' }),
        planId: 'master_collector',
      })
    ).rejects.toMatchObject({ code: MEMBERSHIP_EXISTS, status: 409 });
    expect(stripe.createCheckoutSession).not.toHaveBeenCalled();
  });

  it('expires the open checkouts of the customer', async () => {
    stripe.listOpenCheckoutSessions.mockResolvedValue([{ id: 'cs_a' }, { id: 'cs_b' }]);

    await createCheckoutSession({
      currentUser: currentUser({ stripeCustomerId: 'cus_1' }),
      planId: 'explorer',
    });

    expect(stripe.expireCheckoutSession.mock.calls).toEqual([['cs_a'], ['cs_b']]);
  });

  it('refuses unknown plans', async () => {
    await expect(
      createCheckoutSession({ currentUser: currentUser(), planId: 'gold' })
    ).rejects.toMatchObject({ code: UNKNOWN_PLAN, status: 400 });
    expect(stripe.createCustomer).not.toHaveBeenCalled();
  });
});
