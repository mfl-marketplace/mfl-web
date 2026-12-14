jest.mock('../stripe');
jest.mock('../shippo');
jest.mock('../sharetribe');
jest.mock('../membership', () => ({ ensureStripeCustomer: jest.fn() }));

const stripe = require('../stripe');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const membership = require('../membership');
const { recordPayment, payShipping, handleStripeEvent } = require('./payment');
const {
  TRADE_ID,
  SHIPMENT_ID,
  REQUESTER_ID,
  OWNER_ID,
  REQUESTER_HOME,
  OWNER_HOME,
  tradeDocument,
  shipmentDocument,
  member,
} = require('./testFixtures');

// Accepted at 10:00 on Dec 9; payments close 15 minutes before 10:00 on Dec 11
const NOW = new Date('2026-12-10T10:00:00Z');

const heldPayment = (overrides = {}) => ({
  id: 'pi_1',
  status: 'requires_capture',
  amount: 729,
  currency: 'usd',
  metadata: {
    kind: 'trade_shipping',
    trade_id: TRADE_ID,
    transaction_id: TRADE_ID,
    user_id: REQUESTER_ID,
    pay_by: '2026-12-11T10:00:00.000Z',
    rate_id: 'rate_1',
    shipment_id: 'shipment_1',
    carrier: 'USPS',
    service: 'usps_ground_advantage',
    service_name: 'Ground Advantage',
    rate_cents: '629',
    markup_cents: '100',
    origin_key: 'origin',
    destination_key: 'destination',
  },
  ...overrides,
});

// Integration API reads, by transaction id
const operatorReads = documents =>
  sharetribe.showTransaction.mockImplementation(id => Promise.resolve(documents[id] || null));

// The member's SDK
const memberSdk = documents => ({
  transactions: {
    show: jest.fn(({ id }) =>
      documents[id.uuid]
        ? Promise.resolve({ data: documents[id.uuid] })
        : Promise.reject(Object.assign(new Error('Not found'), { status: 404 }))
    ),
  },
});

const rates = [
  {
    objectId: 'rate_ga',
    amount: '6.29',
    currency: 'USD',
    provider: 'USPS',
    servicelevel: { token: 'usps_ground_advantage', name: 'Ground Advantage' },
    estimatedDays: 2,
  },
  {
    objectId: 'rate_pm',
    amount: '8.41',
    currency: 'USD',
    provider: 'USPS',
    servicelevel: { token: 'usps_priority', name: 'Priority Mail' },
    estimatedDays: 2,
  },
];

describe('recordPayment', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    sharetribe.transitionTransaction.mockResolvedValue({});
    stripe.retrievePaymentIntent.mockResolvedValue(heldPayment());
    stripe.cancelPaymentIntent.mockResolvedValue({ status: 'canceled' });
  });

  it("records a hold on its parcel and freezes the payer's addresses", async () => {
    operatorReads({ [TRADE_ID]: tradeDocument() });
    const addresses = { shipTo: REQUESTER_HOME, shipFrom: REQUESTER_HOME };

    const result = await recordPayment({ paymentIntent: heldPayment(), addresses, now: NOW });

    expect(result).toEqual({ status: 'recorded' });
    expect(sharetribe.transitionTransaction).toHaveBeenCalledWith(
      TRADE_ID,
      'transition/operator-record-payment',
      {
        protectedData: { payerAddresses: addresses },
        metadata: {
          shippingPayment: {
            paymentIntentId: 'pi_1',
            amountCents: 729,
            currency: 'usd',
            rateCents: 629,
            markupCents: 100,
            carrier: 'USPS',
            service: 'usps_ground_advantage',
            serviceName: 'Ground Advantage',
            rateId: 'rate_1',
            shipmentId: 'shipment_1',
            originKey: 'origin',
            destinationKey: 'destination',
            paidAt: NOW.toISOString(),
          },
        },
      }
    );
    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it("reads the payer's saved addresses when the webhook records the hold", async () => {
    operatorReads({ [TRADE_ID]: tradeDocument() });
    sharetribe.showUser.mockResolvedValue(member(REQUESTER_ID, REQUESTER_HOME));

    await recordPayment({ paymentIntent: heldPayment(), now: NOW });

    expect(sharetribe.showUser).toHaveBeenCalledWith(REQUESTER_ID);
    expect(sharetribe.transitionTransaction.mock.calls[0][2].protectedData).toEqual({
      payerAddresses: { shipTo: REQUESTER_HOME, shipFrom: REQUESTER_HOME },
    });
  });

  it('does nothing for a hold that is already recorded', async () => {
    operatorReads({
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/operator-record-payment',
        metadata: { shippingPayment: { paymentIntentId: 'pi_1' } },
      }),
    });

    const result = await recordPayment({ paymentIntent: heldPayment(), now: NOW });

    expect(result).toEqual({ status: 'recorded' });
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it('releases a second hold for a parcel that was already paid', async () => {
    operatorReads({
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/operator-record-payment',
        metadata: { shippingPayment: { paymentIntentId: 'pi_0' } },
      }),
    });

    const result = await recordPayment({ paymentIntent: heldPayment(), now: NOW });

    expect(result).toEqual({ status: 'released' });
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1', 'duplicate');
  });

  it('releases a hold that arrives after the trade expired', async () => {
    operatorReads({ [TRADE_ID]: tradeDocument({ lastTransition: 'transition/expire-payment' }) });

    const result = await recordPayment({ paymentIntent: heldPayment(), now: NOW });

    expect(result).toEqual({ status: 'released' });
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1', 'abandoned');
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });

  it('releases the hold when the trade expires while recording it', async () => {
    operatorReads({ [TRADE_ID]: tradeDocument() });
    sharetribe.transitionTransaction.mockRejectedValue(
      Object.assign(new Error('Conflict'), { status: 409 })
    );

    const result = await recordPayment({
      paymentIntent: heldPayment(),
      addresses: { shipTo: REQUESTER_HOME, shipFrom: REQUESTER_HOME },
      now: NOW,
    });

    expect(result).toEqual({ status: 'released' });
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1', 'abandoned');
  });

  it('keeps the hold when Sharetribe fails otherwise, so the webhook retries', async () => {
    operatorReads({ [TRADE_ID]: tradeDocument() });
    sharetribe.transitionTransaction.mockRejectedValue(
      Object.assign(new Error('Down'), { status: 503 })
    );

    await expect(
      recordPayment({
        paymentIntent: heldPayment(),
        addresses: { shipTo: REQUESTER_HOME, shipFrom: REQUESTER_HOME },
        now: NOW,
      })
    ).rejects.toThrow('Down');
    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
  });

  it("ignores payments that aren't trade shipping", async () => {
    const result = await recordPayment({ paymentIntent: heldPayment({ metadata: {} }) });

    expect(result).toEqual({ status: 'ignored' });
    expect(sharetribe.showTransaction).not.toHaveBeenCalled();
  });
});

describe('payShipping', () => {
  const documents = { [TRADE_ID]: tradeDocument(), [SHIPMENT_ID]: shipmentDocument() };
  const requester = member(REQUESTER_ID, REQUESTER_HOME);

  beforeEach(() => {
    jest.resetAllMocks();
    operatorReads(documents);
    sharetribe.showUser.mockResolvedValue(member(OWNER_ID, OWNER_HOME));
    sharetribe.transitionTransaction.mockResolvedValue({});
    shippo.createShipment.mockResolvedValue({ objectId: 'shipment_1', rates });
    membership.ensureStripeCustomer.mockResolvedValue('cus_aa');
    stripe.retrieveConfirmationToken.mockResolvedValue({
      id: 'ctoken_1',
      payment_method_preview: { type: 'card' },
    });
  });

  const pay = (overrides = {}) =>
    payShipping({
      sdk: memberSdk(documents),
      currentUser: requester,
      transactionId: TRADE_ID,
      confirmationTokenId: 'ctoken_1',
      expectedTotalCents: 729,
      now: NOW,
      ...overrides,
    });

  it('holds the Shippo rate plus the markup and records it', async () => {
    stripe.createPaymentIntent.mockResolvedValue(heldPayment());

    const result = await pay();

    expect(result).toEqual({ transactionId: TRADE_ID, status: 'paid' });
    // The parcel comes from the owner's address to the requester's
    expect(shippo.createShipment.mock.calls[0][0]).toMatchObject({
      addressFrom: { name: 'Owen Owner', zip: '94103' },
      addressTo: { name: 'Rae Requester', zip: '94117' },
    });
    const [params, options] = stripe.createPaymentIntent.mock.calls[0];
    expect(params).toMatchObject({
      amount: 729,
      currency: 'usd',
      customer: 'cus_aa',
      capture_method: 'manual',
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      confirm: true,
      confirmation_token: 'ctoken_1',
      metadata: {
        kind: 'trade_shipping',
        trade_id: TRADE_ID,
        transaction_id: TRADE_ID,
        user_id: REQUESTER_ID,
        rate_id: 'rate_ga',
        rate_cents: '629',
        markup_cents: '100',
      },
    });
    expect(options).toEqual({ idempotencyKey: `trade-shipping-${TRADE_ID}-ctoken_1` });
    expect(sharetribe.transitionTransaction).toHaveBeenCalledWith(
      TRADE_ID,
      'transition/operator-record-payment',
      expect.anything()
    );
  });

  it('answers with the new price when it changed', async () => {
    await expect(pay({ expectedTotalCents: 700 })).rejects.toMatchObject({
      code: 'trade-price-changed',
      status: 409,
      details: { quote: { totalCents: 729, rateCents: 629, markupCents: 100 } },
    });
    expect(stripe.createPaymentIntent).not.toHaveBeenCalled();
  });

  it("passes the bank's check to the browser without recording anything", async () => {
    stripe.createPaymentIntent.mockResolvedValue(
      heldPayment({ status: 'requires_action', client_secret: 'pi_1_secret' })
    );

    const result = await pay();

    expect(result).toEqual({
      transactionId: TRADE_ID,
      status: 'requires_action',
      paymentIntentId: 'pi_1',
      clientSecret: 'pi_1_secret',
    });
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });

  it('takes cards only', async () => {
    stripe.retrieveConfirmationToken.mockResolvedValue({
      id: 'ctoken_1',
      payment_method_preview: { type: 'klarna' },
    });

    await expect(pay()).rejects.toMatchObject({ code: 'trade-card-required', status: 400 });
    expect(stripe.createPaymentIntent).not.toHaveBeenCalled();
  });

  it('uses the payment method configuration of the Payment Element', async () => {
    process.env.STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION = 'pmc_cards';
    stripe.createPaymentIntent.mockResolvedValue(heldPayment());
    try {
      await pay();
    } finally {
      delete process.env.STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION;
    }

    const [params] = stripe.createPaymentIntent.mock.calls[0];
    expect(params.payment_method_configuration).toBe('pmc_cards');
    expect(params).not.toHaveProperty('allowed_payment_method_types');
  });

  it('says when the card is declined', async () => {
    stripe.createPaymentIntent.mockRejectedValue(
      Object.assign(new Error('Your card was declined.'), { type: 'StripeCardError' })
    );

    await expect(pay()).rejects.toMatchObject({ code: 'trade-card-declined', status: 402 });
  });

  it('takes no payment in the last 15 minutes before the deadline', async () => {
    await expect(pay({ now: new Date('2026-12-11T09:50:00Z') })).rejects.toMatchObject({
      code: 'trade-payment-closed',
    });
    expect(shippo.createShipment).not.toHaveBeenCalled();
  });

  it('takes no payment from a member without a plan', async () => {
    await expect(
      pay({ currentUser: member(REQUESTER_ID, REQUESTER_HOME, { tradesPerMonth: null }) })
    ).rejects.toMatchObject({ code: 'trade-not-member' });
  });

  it('refuses a payment for a parcel that is already paid', async () => {
    const paid = {
      ...documents,
      [TRADE_ID]: tradeDocument({ lastTransition: 'transition/operator-record-payment' }),
    };

    await expect(pay({ sdk: memberSdk(paid) })).rejects.toMatchObject({
      code: 'trade-wrong-state',
    });
  });
});

describe('handleStripeEvent', () => {
  beforeEach(() => jest.resetAllMocks());

  it("ignores PaymentIntents that aren't trade shipping", async () => {
    const result = await handleStripeEvent({
      type: 'payment_intent.amount_capturable_updated',
      data: { object: { id: 'pi_9', metadata: {} } },
    });

    expect(result).toEqual({ handled: false });
    expect(stripe.retrievePaymentIntent).not.toHaveBeenCalled();
  });
});
