jest.mock('../sharetribe');

const { types } = require('sharetribe-flex-sdk');
const { requestTrade, acceptTrade } = require('./negotiation');
const {
  TRADE_ID,
  SHIPMENT_ID,
  REQUESTER_ID,
  OWNER_ID,
  REQUESTER_HOME,
  OWNER_HOME,
  tradeDocument,
  member,
} = require('./testFixtures');

const { UUID } = types;

// The requester's figure on offer ('listing-2' in tradeDocument), published with one left
const offeredFigureDocument = () => ({
  data: {
    id: new UUID('listing-2'),
    type: 'listing',
    attributes: {
      title: 'Offered figure',
      state: 'published',
      publicData: { listingType: 'minifigure' },
    },
    relationships: {
      author: { data: { id: new UUID(REQUESTER_ID), type: 'user' } },
      currentStock: { data: { id: new UUID('stock-2'), type: 'stock' } },
    },
  },
  included: [{ id: new UUID('stock-2'), type: 'stock', attributes: { quantity: 1 } }],
});

// SDKs that fail the test if the member gets past the checks
const untouchedSdks = () => ({
  sdk: {
    listings: { show: jest.fn() },
    transactions: { show: jest.fn() },
  },
  trustedSdk: { transactions: { initiate: jest.fn(), transition: jest.fn() } },
});

describe('email verification', () => {
  it("doesn't send a request from a member whose email address is not verified", async () => {
    const { sdk, trustedSdk } = untouchedSdks();
    const currentUser = member(REQUESTER_ID, REQUESTER_HOME, { emailVerified: false });

    await expect(
      requestTrade({
        sdk,
        trustedSdk,
        currentUser,
        listingId: 'listing-1',
        offeredListingId: 'listing-2',
      })
    ).rejects.toMatchObject({ code: 'trade-email-unverified', status: 403 });
    expect(sdk.listings.show).not.toHaveBeenCalled();
    expect(trustedSdk.transactions.initiate).not.toHaveBeenCalled();
  });

  it("doesn't let an owner whose email address is not verified accept", async () => {
    const { sdk, trustedSdk } = untouchedSdks();
    const currentUser = member(OWNER_ID, OWNER_HOME, { emailVerified: false });

    await expect(
      acceptTrade({ sdk, trustedSdk, currentUser, transactionId: TRADE_ID })
    ).rejects.toMatchObject({ code: 'trade-email-unverified', status: 403 });
    expect(sdk.transactions.show).not.toHaveBeenCalled();
    expect(trustedSdk.transactions.initiate).not.toHaveBeenCalled();
  });

  it('lets a verified member past the check', async () => {
    const { sdk, trustedSdk } = untouchedSdks();
    sdk.listings.show.mockRejectedValue({ status: 404 });
    const currentUser = member(REQUESTER_ID, REQUESTER_HOME);

    // The next check runs: the wanted figure is looked up, and it doesn't exist
    await expect(
      requestTrade({
        sdk,
        trustedSdk,
        currentUser,
        listingId: 'listing-1',
        offeredListingId: 'listing-2',
      })
    ).rejects.toMatchObject({ code: 'trade-listing-unavailable' });
    expect(sdk.listings.show).toHaveBeenCalled();
  });

  it('lets a verified owner accept', async () => {
    const { sdk, trustedSdk } = untouchedSdks();
    sdk.transactions.show.mockResolvedValue({
      data: tradeDocument({ lastTransition: 'transition/request-trade' }),
    });
    sdk.listings.show.mockResolvedValue({ data: offeredFigureDocument() });
    trustedSdk.transactions.initiate.mockResolvedValue({
      data: { data: { id: new UUID(SHIPMENT_ID) } },
    });
    trustedSdk.transactions.transition.mockResolvedValue({});
    const currentUser = member(OWNER_ID, OWNER_HOME);

    // Wherever the check sits in acceptTrade, the whole accept runs: the shipment starts on the
    // offered figure and the trade is accepted
    await expect(
      acceptTrade({ sdk, trustedSdk, currentUser, transactionId: TRADE_ID })
    ).resolves.toEqual({ transactionId: TRADE_ID, shipmentTransactionId: SHIPMENT_ID });
    expect(trustedSdk.transactions.initiate).toHaveBeenCalledWith(
      expect.objectContaining({ transition: 'transition/initiate-shipment' })
    );
    expect(trustedSdk.transactions.transition).toHaveBeenCalledWith(
      expect.objectContaining({ transition: 'transition/accept' })
    );
  });
});
