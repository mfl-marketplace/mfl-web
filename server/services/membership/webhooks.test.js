jest.mock('./sync');

const { syncCustomer } = require('./sync');
const { handleWebhookEvent } = require('./webhooks');

const event = (type, object) => ({ id: 'evt_1', type, data: { object } });

describe('handleWebhookEvent', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    syncCustomer.mockResolvedValue({ synced: true });
  });

  it('syncs the customer of a completed membership checkout', async () => {
    const result = await handleWebhookEvent(
      event('checkout.session.completed', {
        mode: 'subscription',
        customer: 'cus_1',
        client_reference_id: 'user-1',
      })
    );

    expect(result).toEqual({ handled: true });
    expect(syncCustomer).toHaveBeenCalledWith('cus_1', { fallbackUserId: 'user-1' });
  });

  it('ignores other checkouts', async () => {
    const result = await handleWebhookEvent(
      event('checkout.session.completed', { mode: 'payment', customer: 'cus_1' })
    );

    expect(result).toEqual({ handled: false });
    expect(syncCustomer).not.toHaveBeenCalled();
  });

  it.each([
    'customer.subscription.created',
    'customer.subscription.updated',
    'customer.subscription.deleted',
    'customer.subscription.paused',
    'customer.subscription.resumed',
  ])('syncs the customer on %s', async type => {
    await handleWebhookEvent(
      event(type, { id: 'sub_1', customer: 'cus_1', metadata: { sharetribeUserId: 'user-1' } })
    );

    expect(syncCustomer).toHaveBeenCalledWith('cus_1', { fallbackUserId: 'user-1' });
  });

  it('ignores other events', async () => {
    const result = await handleWebhookEvent(event('invoice.paid', { customer: 'cus_1' }));

    expect(result).toEqual({ handled: false });
    expect(syncCustomer).not.toHaveBeenCalled();
  });

  it('fails when syncing fails, so Stripe retries', async () => {
    syncCustomer.mockRejectedValue(new Error('Integration API down'));

    await expect(
      handleWebhookEvent(event('customer.subscription.updated', { customer: 'cus_1' }))
    ).rejects.toThrow('Integration API down');
  });
});
