jest.mock('../shippo');
jest.mock('../sharetribe');

const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { trackingTransition, applyTrackingUpdate, handleTrackingUpdate } = require('./tracking');
const { tradeDocument, TRADE_ID } = require('./testFixtures');

const LABEL = { shippoTransactionId: 'shippo_tx_1', trackingNumber: '9205590000000000000001' };

const track = (status, extra = {}) => ({
  trackingNumber: LABEL.trackingNumber,
  transaction: 'shippo_tx_1',
  trackingStatus: { status, statusDetails: 'Details', statusDate: '2026-12-10T08:00:00Z' },
  ...extra,
});

describe('trackingTransition', () => {
  it('moves a parcel on at the first scan and at delivery only', () => {
    expect(trackingTransition('label-ready', 'PRE_TRANSIT')).toBeNull();
    expect(trackingTransition('label-ready', 'TRANSIT')).toBe(
      'transition/operator-mark-in-transit'
    );
    expect(trackingTransition('in-transit', 'TRANSIT')).toBeNull();
    expect(trackingTransition('in-transit', 'DELIVERED')).toBe(
      'transition/operator-mark-delivered'
    );
    expect(trackingTransition('label-ready', 'DELIVERED')).toBe(
      'transition/operator-mark-delivered-from-label-ready'
    );
    expect(trackingTransition('delivered', 'DELIVERED')).toBeNull();
    expect(trackingTransition('label-ready', 'RETURNED')).toBeNull();
  });
});

describe('applyTrackingUpdate', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    sharetribe.transitionTransaction.mockResolvedValue({});
    sharetribe.updateTransactionMetadata.mockResolvedValue({});
  });

  it('marks the parcel in transit with the tracking status', async () => {
    sharetribe.showTransaction.mockResolvedValue(
      tradeDocument({
        lastTransition: 'transition/operator-mark-label-ready',
        metadata: { label: LABEL },
      })
    );

    const result = await applyTrackingUpdate({
      transactionId: TRADE_ID,
      track: track('TRANSIT'),
      now: new Date('2026-12-10T09:00:00Z'),
    });

    expect(result).toEqual({ transition: 'transition/operator-mark-in-transit' });
    expect(sharetribe.transitionTransaction).toHaveBeenCalledWith(
      TRADE_ID,
      'transition/operator-mark-in-transit',
      {
        metadata: {
          tracking: {
            status: 'TRANSIT',
            substatus: null,
            details: 'Details',
            statusDate: '2026-12-10T08:00:00.000Z',
            updatedAt: '2026-12-10T09:00:00.000Z',
          },
        },
      }
    );
  });

  it('ignores a track of another parcel', async () => {
    sharetribe.showTransaction.mockResolvedValue(
      tradeDocument({
        lastTransition: 'transition/operator-mark-label-ready',
        metadata: { label: LABEL },
      })
    );

    const result = await applyTrackingUpdate({
      transactionId: TRADE_ID,
      track: track('TRANSIT', { trackingNumber: 'OTHER' }),
    });

    expect(result).toEqual({ ignored: 'other-parcel' });
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });

  it('saves a returned parcel once, for the admin', async () => {
    sharetribe.showTransaction.mockResolvedValue(
      tradeDocument({
        lastTransition: 'transition/operator-mark-in-transit',
        metadata: { label: LABEL },
      })
    );

    const result = await applyTrackingUpdate({ transactionId: TRADE_ID, track: track('RETURNED') });

    expect(result).toEqual({ recorded: 'RETURNED' });
    expect(sharetribe.updateTransactionMetadata).toHaveBeenCalledTimes(1);
    expect(sharetribe.transitionTransaction).not.toHaveBeenCalled();
  });
});

describe('handleTrackingUpdate', () => {
  beforeEach(() => jest.resetAllMocks());

  it('finds the transaction from the label metadata', async () => {
    shippo.getTrack.mockResolvedValue(track('DELIVERED'));
    shippo.getLabel.mockResolvedValue({ metadata: `MFL transaction ${TRADE_ID}` });
    sharetribe.showTransaction.mockResolvedValue(
      tradeDocument({
        lastTransition: 'transition/operator-mark-in-transit',
        metadata: { label: LABEL },
      })
    );
    sharetribe.transitionTransaction.mockResolvedValue({});

    const result = await handleTrackingUpdate({
      carrier: 'usps',
      trackingNumber: LABEL.trackingNumber,
    });

    expect(shippo.getTrack).toHaveBeenCalledWith('usps', LABEL.trackingNumber);
    expect(result).toEqual({ transition: 'transition/operator-mark-delivered' });
  });

  it("ignores parcels that aren't ours", async () => {
    shippo.getTrack.mockResolvedValue(track('TRANSIT', { transaction: null, metadata: '' }));

    const result = await handleTrackingUpdate({ carrier: 'usps', trackingNumber: '1' });

    expect(result).toEqual({ ignored: 'unknown-parcel' });
    expect(sharetribe.showTransaction).not.toHaveBeenCalled();
  });
});
