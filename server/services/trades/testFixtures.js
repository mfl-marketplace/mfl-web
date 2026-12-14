// Test helpers: Sharetribe documents of trade transactions, as the SDKs return them.
const { types } = require('sharetribe-flex-sdk');

const { UUID } = types;

const TRADE_ID = '00000000-0000-4000-8000-000000000001';
const SHIPMENT_ID = '00000000-0000-4000-8000-000000000002';
const REQUESTER_ID = '00000000-0000-4000-8000-0000000000aa';
const OWNER_ID = '00000000-0000-4000-8000-0000000000bb';
const CREATED_AT = '2026-12-09T10:00:00.000Z';

const ref = (type, id) => ({ data: { id: new UUID(id), type } });

const transactionDocument = ({
  id,
  processName,
  lastTransition,
  customerId,
  providerId,
  metadata = {},
  protectedData = {},
  createdAt = CREATED_AT,
}) => ({
  data: {
    id: new UUID(id),
    type: 'transaction',
    attributes: {
      processName,
      lastTransition,
      lastTransitionedAt: new Date(createdAt),
      createdAt: new Date(createdAt),
      metadata,
      protectedData,
    },
    relationships: {
      customer: ref('user', customerId),
      provider: ref('user', providerId),
      listing: ref('listing', '00000000-0000-4000-8000-0000000000cc'),
    },
  },
  included: [],
});

// The trade (T1): requester is the customer, owner the provider
const tradeDocument = ({ lastTransition = 'transition/accept', metadata = {}, ...rest } = {}) =>
  transactionDocument({
    id: TRADE_ID,
    processName: 'trade',
    lastTransition,
    customerId: REQUESTER_ID,
    providerId: OWNER_ID,
    metadata: { offeredListingId: 'listing-2', shipmentTransactionId: SHIPMENT_ID, ...metadata },
    ...rest,
  });

// The linked shipment (T2): owner is the customer, requester the provider
const shipmentDocument = ({
  lastTransition = 'transition/initiate-shipment',
  metadata = {},
  ...rest
} = {}) =>
  transactionDocument({
    id: SHIPMENT_ID,
    processName: 'trade-shipment',
    lastTransition,
    customerId: OWNER_ID,
    providerId: REQUESTER_ID,
    metadata: { tradeTransactionId: TRADE_ID, ...metadata },
    ...rest,
  });

const address = (name, street1, zip) => ({
  name,
  street1,
  city: 'San Francisco',
  state: 'CA',
  zip,
  country: 'US',
  verifiedBy: 'shippo',
});

const REQUESTER_HOME = address('Rae Requester', '215 Clayton St', '94117');
const OWNER_HOME = address('Owen Owner', '965 Mission St', '94103');

// A Marketplace API current user with saved addresses, a plan and a verified email address
const member = (userId, home, { tradesPerMonth = 4, emailVerified = true } = {}) => ({
  id: new UUID(userId),
  attributes: {
    email: `${userId}@example.com`,
    emailVerified,
    profile: {
      firstName: 'Test',
      lastName: 'Member',
      metadata: { tradesPerMonth, stripeCustomerId: `cus_${userId.slice(-2)}` },
      privateData: home ? { shipToAddress: home } : {},
    },
  },
});

module.exports = {
  TRADE_ID,
  SHIPMENT_ID,
  REQUESTER_ID,
  OWNER_ID,
  CREATED_AT,
  REQUESTER_HOME,
  OWNER_HOME,
  tradeDocument,
  shipmentDocument,
  member,
};
