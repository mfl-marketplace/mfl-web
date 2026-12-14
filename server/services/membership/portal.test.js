jest.mock('../stripe');
jest.mock('../../log');
jest.mock('./urls', () => ({
  getManageSubscriptionUrl: query =>
    `https://mfl.example/account/manage-subscription${query ? `?${query}` : ''}`,
}));

const stripe = require('../stripe');
const { clearPlanCache } = require('./plans');
const { createBillingPortalSession } = require('./portal');
const { NO_BILLING_ACCOUNT, UNKNOWN_PLAN } = require('./errors');
const { ALL_PRICES, subscription, currentUser } = require('./testFixtures');

const RETURN_URL = 'https://mfl.example/account/manage-subscription?portal=return';
const member = currentUser({ stripeCustomerId: 'cus_1' });

describe('createBillingPortalSession', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    clearPlanCache();
    stripe.listPricesByLookupKeys.mockResolvedValue(ALL_PRICES);
    stripe.listCustomerSubscriptions.mockResolvedValue([subscription()]);
    stripe.createBillingPortalSession.mockResolvedValue({ url: 'https://billing.stripe.com/p/1' });
  });

  it('opens the portal of the saved customer', async () => {
    const result = await createBillingPortalSession({ currentUser: member });

    expect(result).toEqual({ url: 'https://billing.stripe.com/p/1' });
    expect(stripe.createBillingPortalSession).toHaveBeenCalledWith({
      customer: 'cus_1',
      return_url: RETURN_URL,
    });
  });

  it('opens the portal on confirming the change to another plan', async () => {
    await createBillingPortalSession({ currentUser: member, planId: 'master_collector' });

    expect(stripe.createBillingPortalSession).toHaveBeenCalledWith({
      customer: 'cus_1',
      return_url: RETURN_URL,
      flow_data: {
        type: 'subscription_update_confirm',
        subscription_update_confirm: {
          subscription: 'sub_1',
          items: [{ id: 'si_sub_1', price: 'price_master', quantity: 1 }],
        },
        after_completion: { type: 'redirect', redirect: { return_url: RETURN_URL } },
      },
    });
  });

  it('opens the plain portal for the current plan', async () => {
    await createBillingPortalSession({ currentUser: member, planId: 'collector' });

    expect(stripe.createBillingPortalSession.mock.calls[0][0].flow_data).toBeUndefined();
  });

  it('falls back to the plain portal when Stripe refuses the plan change flow', async () => {
    const refused = Object.assign(new Error('This subscription is set to cancel'), {
      type: 'StripeInvalidRequestError',
    });
    stripe.createBillingPortalSession
      .mockRejectedValueOnce(refused)
      .mockResolvedValueOnce({ url: 'https://billing.stripe.com/p/2' });

    const result = await createBillingPortalSession({ currentUser: member, planId: 'explorer' });

    expect(result).toEqual({ url: 'https://billing.stripe.com/p/2' });
    expect(stripe.createBillingPortalSession.mock.calls[1][0]).toEqual({
      customer: 'cus_1',
      return_url: RETURN_URL,
    });
  });

  it('needs a billing account', async () => {
    await expect(createBillingPortalSession({ currentUser: currentUser() })).rejects.toMatchObject({
      code: NO_BILLING_ACCOUNT,
      status: 409,
    });
  });

  it('refuses unknown plans', async () => {
    await expect(
      createBillingPortalSession({ currentUser: member, planId: 'gold' })
    ).rejects.toMatchObject({ code: UNKNOWN_PLAN, status: 400 });
  });
});
