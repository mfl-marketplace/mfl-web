jest.mock('../stripe');
jest.mock('../shippo');
jest.mock('../sharetribe');

const stripe = require('../stripe');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { settleTrade, cancelTrade } = require('./settlement');
const {
  TRADE_ID,
  SHIPMENT_ID,
  REQUESTER_ID,
  REQUESTER_HOME,
  tradeDocument,
  shipmentDocument,
  member,
} = require('./testFixtures');

const NOW = new Date('2026-12-10T10:00:00Z');

const operatorReads = documents =>
  sharetribe.showTransaction.mockImplementation(id => Promise.resolve(documents[id] || null));

const memberSdk = documents => ({
  transactions: { show: jest.fn(({ id }) => Promise.resolve({ data: documents[id.uuid] })) },
});

describe('settleTrade', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    stripe.retrievePaymentIntent.mockResolvedValue({ id: 'pi_1', status: 'requires_capture' });
    stripe.cancelPaymentIntent.mockResolvedValue({ status: 'canceled' });
    sharetribe.updateTransactionMetadata.mockResolvedValue({});
  });

  it('releases the hold of a trade that expired, once', async () => {
    operatorReads({
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/expire-payment-after-paid',
        metadata: { shippingPayment: { paymentIntentId: 'pi_1' } },
      }),
      [SHIPMENT_ID]: shipmentDocument({ lastTransition: 'transition/expire-payment' }),
    });

    const result = await settleTrade(TRADE_ID, NOW);

    expect(result).toEqual({ status: 'ended' });
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1', 'abandoned');
    expect(sharetribe.updateTransactionMetadata).toHaveBeenCalledWith(TRADE_ID, {
      shippingPayment: { paymentIntentId: 'pi_1', releasedAt: NOW.toISOString() },
    });
    expect(sharetribe.updateTransactionMetadata).toHaveBeenCalledTimes(1);
  });

  it("doesn't release a hold twice", async () => {
    operatorReads({
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/expire-payment-after-paid',
        metadata: { shippingPayment: { paymentIntentId: 'pi_1', releasedAt: NOW.toISOString() } },
      }),
      [SHIPMENT_ID]: shipmentDocument({ lastTransition: 'transition/expire-payment' }),
    });

    await settleTrade(TRADE_ID, NOW);

    expect(stripe.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(sharetribe.updateTransactionMetadata).not.toHaveBeenCalled();
  });

  it('asks Shippo to refund a label of a trade that ended before shipping', async () => {
    shippo.refundLabel.mockResolvedValue({});
    operatorReads({
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/expire-payment-after-paid',
        metadata: { label: { shippoTransactionId: 'label_1' } },
      }),
      [SHIPMENT_ID]: shipmentDocument({ lastTransition: 'transition/expire-payment-after-paid' }),
    });

    await settleTrade(TRADE_ID, NOW);

    expect(shippo.refundLabel).toHaveBeenCalledWith('label_1');
  });

  it("waits while a member hasn't paid", async () => {
    operatorReads({
      [TRADE_ID]: tradeDocument({ lastTransition: 'transition/operator-record-payment' }),
      [SHIPMENT_ID]: shipmentDocument(),
    });

    expect(await settleTrade(TRADE_ID, NOW)).toEqual({ status: 'waiting' });
    expect(shippo.buyLabel).not.toHaveBeenCalled();
  });
});

describe('cancelTrade', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    stripe.retrievePaymentIntent.mockResolvedValue({ id: 'pi_1', status: 'requires_capture' });
    stripe.cancelPaymentIntent.mockResolvedValue({ status: 'canceled' });
    sharetribe.transitionTransaction.mockResolvedValue({});
    sharetribe.updateTransactionMetadata.mockResolvedValue({});
  });

  it('cancels both parcels before the labels and releases the hold', async () => {
    const documents = {
      [TRADE_ID]: tradeDocument({
        lastTransition: 'transition/operator-record-payment',
        metadata: { shippingPayment: { paymentIntentId: 'pi_1' } },
      }),
      [SHIPMENT_ID]: shipmentDocument(),
    };
    operatorReads(documents);

    const result = await cancelTrade({
      sdk: memberSdk(documents),
      currentUser: member(REQUESTER_ID, REQUESTER_HOME),
      transactionId: TRADE_ID,
      now: NOW,
    });

    expect(result).toEqual({ transactionId: TRADE_ID });
    expect(sharetribe.transitionTransaction.mock.calls).toEqual([
      [TRADE_ID, 'transition/operator-cancel-after-paid'],
      [SHIPMENT_ID, 'transition/operator-cancel'],
    ]);
    expect(stripe.cancelPaymentIntent).toHaveBeenCalledWith('pi_1', 'abandoned');
  });

  it('refuses once the labels exist', async () => {
    const documents = {
      [TRADE_ID]: tradeDocument({ lastTransition: 'transition/operator-mark-label-ready' }),
      [SHIPMENT_ID]: shipmentDocument({ lastTransition: 'transition/operator-mark-label-ready' }),
    };
    operatorReads(documents);

    await expect(
      cancelTrade({
        sdk: memberSdk(documents),
        currentUser: member(REQUESTER_ID, REQUESTER_HOME),
        transactionId: TRADE_ID,
        now: NOW,
      })
    ).rejects.toMatchObject({ code: 'trade-wrong-state', status: 409 });
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });

  it('refuses someone outside the trade', async () => {
    const documents = { [TRADE_ID]: tradeDocument(), [SHIPMENT_ID]: shipmentDocument() };

    await expect(
      cancelTrade({
        sdk: memberSdk(documents),
        currentUser: member('00000000-0000-4000-8000-0000000000ee', REQUESTER_HOME),
        transactionId: TRADE_ID,
        now: NOW,
      })
    ).rejects.toMatchObject({ code: 'trade-not-found', status: 404 });
  });
});
