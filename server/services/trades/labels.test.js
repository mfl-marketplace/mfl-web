jest.mock('../stripe');
jest.mock('../shippo');
jest.mock('../sharetribe');

const stripe = require('../stripe');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { completeShipping } = require('./labels');
const { addressKey } = require('./rates');
const { toTradeTransaction } = require('./entities');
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

const NOW = new Date('2026-12-10T10:00:00Z');
const PAY_BY = new Date('2026-12-11T10:00:00Z');

const payment = (id, origin, destination) => ({
  paymentIntentId: `pi_${id}`,
  amountCents: 729,
  rateCents: 629,
  markupCents: 100,
  carrier: 'USPS',
  service: 'usps_ground_advantage',
  serviceName: 'Ground Advantage',
  rateId: `rate_${id}`,
  originKey: addressKey(origin),
  destinationKey: addressKey(destination),
});

// Both paid. Parcel 1 (trade): owner -> requester; parcel 2 (shipment): requester -> owner.
const bothPaid = ({ tradeMetadata = {}, shipmentMetadata = {} } = {}) => ({
  trade: toTradeTransaction(
    tradeDocument({
      lastTransition: 'transition/operator-record-payment',
      metadata: { shippingPayment: payment('trade', OWNER_HOME, REQUESTER_HOME), ...tradeMetadata },
      protectedData: { payerAddresses: { shipTo: REQUESTER_HOME, shipFrom: REQUESTER_HOME } },
    }).data
  ),
  shipment: toTradeTransaction(
    shipmentDocument({
      lastTransition: 'transition/operator-record-payment',
      metadata: {
        shippingPayment: payment('shipment', REQUESTER_HOME, OWNER_HOME),
        ...shipmentMetadata,
      },
      protectedData: { payerAddresses: { shipTo: OWNER_HOME, shipFrom: OWNER_HOME } },
    }).data
  ),
  payBy: PAY_BY,
});

const boughtLabel = rateId => ({
  status: 'SUCCESS',
  objectId: `label_${rateId}`,
  trackingNumber: `track_${rateId}`,
  trackingUrlProvider: `https://tools.usps.com/${rateId}`,
});

describe('completeShipping', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    shippo.buyLabel.mockImplementation(({ rateId }) => Promise.resolve(boughtLabel(rateId)));
    stripe.retrievePaymentIntent.mockImplementation(id =>
      Promise.resolve({ id, status: 'requires_capture' })
    );
    stripe.capturePaymentIntent.mockResolvedValue({ status: 'succeeded' });
    sharetribe.updateTransactionMetadata.mockResolvedValue({});
    sharetribe.transitionTransaction.mockResolvedValue({});
    sharetribe.showUser.mockImplementation(id => Promise.resolve(member(id, null)));
    sharetribe.updateUserMetadata.mockResolvedValue({});
  });

  it('buys both labels, then charges both holds, then marks both labels ready', async () => {
    const result = await completeShipping(bothPaid(), NOW);

    expect(result).toEqual({ status: 'labels-ready' });
    expect(shippo.buyLabel).toHaveBeenCalledWith({
      rateId: 'rate_trade',
      metadata: `MFL transaction ${TRADE_ID}`,
    });
    expect(shippo.buyLabel).toHaveBeenCalledWith({
      rateId: 'rate_shipment',
      metadata: `MFL transaction ${SHIPMENT_ID}`,
    });
    expect(sharetribe.updateTransactionMetadata).toHaveBeenCalledWith(TRADE_ID, {
      label: {
        shippoTransactionId: 'label_rate_trade',
        trackingNumber: 'track_rate_trade',
        trackingUrl: 'https://tools.usps.com/rate_trade',
        carrier: 'USPS',
        service: 'usps_ground_advantage',
        serviceName: 'Ground Advantage',
        costCents: 629,
        purchasedAt: NOW.toISOString(),
      },
      labelError: null,
    });
    expect(stripe.capturePaymentIntent).toHaveBeenCalledWith('pi_trade', {
      idempotencyKey: 'trade-shipping-capture-pi_trade',
    });
    expect(stripe.capturePaymentIntent).toHaveBeenCalledWith('pi_shipment', {
      idempotencyKey: 'trade-shipping-capture-pi_shipment',
    });

    const lastLabel = Math.max(...shippo.buyLabel.mock.invocationCallOrder);
    const firstCapture = Math.min(...stripe.capturePaymentIntent.mock.invocationCallOrder);
    const lastCapture = Math.max(...stripe.capturePaymentIntent.mock.invocationCallOrder);
    const firstLabelReady = Math.min(...sharetribe.transitionTransaction.mock.invocationCallOrder);
    expect(lastLabel).toBeLessThan(firstCapture);
    expect(lastCapture).toBeLessThan(firstLabelReady);

    expect(
      sharetribe.transitionTransaction.mock.calls.map(([id, transition]) => [id, transition])
    ).toEqual([
      [TRADE_ID, 'transition/operator-mark-label-ready'],
      [SHIPMENT_ID, 'transition/operator-mark-label-ready'],
    ]);
    // The trade counts for both members
    expect(sharetribe.updateUserMetadata.mock.calls.map(([id]) => id).sort()).toEqual(
      [REQUESTER_ID, OWNER_ID].sort()
    );
  });

  it("charges nobody when a label can't be bought", async () => {
    shippo.buyLabel.mockResolvedValue({
      status: 'ERROR',
      messages: [{ text: 'Address not found' }],
    });
    shippo.createShipment.mockResolvedValue({
      objectId: 'shipment_new',
      rates: [
        {
          objectId: 'rate_new',
          amount: '6.50',
          currency: 'USD',
          provider: 'USPS',
          servicelevel: { token: 'usps_ground_advantage', name: 'Ground Advantage' },
        },
      ],
    });

    const result = await completeShipping(bothPaid(), NOW);

    expect(result).toEqual({ status: 'label-failed' });
    // The saved rate, then the same service at today's price
    expect(shippo.buyLabel.mock.calls.map(([params]) => params.rateId)).toEqual([
      'rate_trade',
      'rate_new',
    ]);
    expect(sharetribe.updateTransactionMetadata).toHaveBeenCalledWith(TRADE_ID, {
      labelError: { messages: ['Address not found'], at: NOW.toISOString() },
    });
    expect(stripe.capturePaymentIntent).not.toHaveBeenCalled();
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });

  it('rates the parcel again when an address changed after the payment', async () => {
    const moved = { ...REQUESTER_HOME, street1: '1 New St' };
    const loaded = bothPaid();
    loaded.trade.protectedData = { payerAddresses: { shipTo: moved, shipFrom: moved } };
    shippo.createShipment.mockResolvedValue({
      objectId: 'shipment_new',
      rates: [
        {
          objectId: 'rate_moved',
          amount: '7.00',
          currency: 'USD',
          provider: 'USPS',
          servicelevel: { token: 'usps_ground_advantage', name: 'Ground Advantage' },
        },
      ],
    });

    await completeShipping(loaded, NOW);

    // Both parcels changed: one goes to the new address, the other leaves from it
    expect(shippo.buyLabel.mock.calls.map(([params]) => params.rateId)).toEqual([
      'rate_moved',
      'rate_moved',
    ]);
    expect(shippo.createShipment.mock.calls[0][0].addressTo).toMatchObject({ street1: '1 New St' });
    expect(sharetribe.updateTransactionMetadata.mock.calls[0][1].label.costCents).toBe(700);
  });

  it("gives the carrier both members' emails and the sender's current phone", async () => {
    const moved = { ...REQUESTER_HOME, street1: '1 New St' };
    const loaded = bothPaid();
    loaded.trade.protectedData = { payerAddresses: { shipTo: moved, shipFrom: moved } };
    // The owner's address was frozen without a phone; their profile has one now
    sharetribe.showUser.mockImplementation(id =>
      Promise.resolve(
        member(id, id === OWNER_ID ? { ...OWNER_HOME, phone: '(415) 555-0100' } : null)
      )
    );
    shippo.createShipment.mockResolvedValue({
      objectId: 'shipment_new',
      rates: [
        {
          objectId: 'rate_moved',
          amount: '7.00',
          currency: 'USD',
          provider: 'USPS',
          servicelevel: { token: 'usps_ground_advantage', name: 'Ground Advantage' },
        },
      ],
    });

    await completeShipping(loaded, NOW);

    // The trade's parcel goes from the owner to the requester
    const { addressFrom, addressTo } = shippo.createShipment.mock.calls[0][0];
    expect(addressFrom).toMatchObject({
      name: 'Owen Owner',
      email: `${OWNER_ID}@example.com`,
      phone: '(415) 555-0100',
    });
    expect(addressTo).toMatchObject({
      street1: '1 New St',
      email: `${REQUESTER_ID}@example.com`,
    });
  });

  it('skips labels already bought and holds already charged', async () => {
    const loaded = bothPaid({ tradeMetadata: { label: { shippoTransactionId: 'label_old' } } });
    stripe.retrievePaymentIntent.mockImplementation(id =>
      Promise.resolve({ id, status: id === 'pi_trade' ? 'succeeded' : 'requires_capture' })
    );

    const result = await completeShipping(loaded, NOW);

    expect(result).toEqual({ status: 'labels-ready' });
    expect(shippo.buyLabel).toHaveBeenCalledTimes(1);
    expect(stripe.capturePaymentIntent).toHaveBeenCalledTimes(1);
    expect(stripe.capturePaymentIntent).toHaveBeenCalledWith('pi_shipment', expect.anything());
  });

  it('buys nothing in the last minutes before the deadline', async () => {
    const result = await completeShipping(bothPaid(), new Date('2026-12-11T09:57:00Z'));

    expect(result).toEqual({ status: 'too-late' });
    expect(shippo.buyLabel).not.toHaveBeenCalled();
  });
});
