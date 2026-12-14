jest.mock('../stripe');
jest.mock('../../log');

const stripe = require('../stripe');
const log = require('../../log');
const { cancelMembershipOfDeletedAccount } = require('./deleted-account');
const { subscription } = require('./testFixtures');

describe('cancelMembershipOfDeletedAccount', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('cancels the subscriptions that would still bill the customer', async () => {
    stripe.listCustomerSubscriptions.mockResolvedValue([
      subscription({ id: 'sub_active' }),
      subscription({ id: 'sub_past_due', status: 'past_due' }),
      subscription({ id: 'sub_canceled', status: 'canceled' }),
    ]);

    const cancelled = await cancelMembershipOfDeletedAccount('cus_1');

    expect(cancelled).toEqual(['sub_active', 'sub_past_due']);
    expect(stripe.cancelSubscription.mock.calls).toEqual([['sub_active'], ['sub_past_due']]);
  });

  it('does nothing for users who never subscribed', async () => {
    expect(await cancelMembershipOfDeletedAccount(null)).toEqual([]);
    expect(stripe.listCustomerSubscriptions).not.toHaveBeenCalled();
  });

  it('logs instead of failing, because the account is already gone', async () => {
    stripe.listCustomerSubscriptions.mockRejectedValue(new Error('Stripe down'));

    expect(await cancelMembershipOfDeletedAccount('cus_1')).toEqual([]);
    expect(log.error).toHaveBeenCalled();
  });
});
