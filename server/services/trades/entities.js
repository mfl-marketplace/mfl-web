const { types } = require('sharetribe-flex-sdk');
const { TRADE_LISTING_TYPES, stateAfter } = require('./processes');

const { UUID } = types;

const toUUID = id => (id instanceof UUID ? id : new UUID(id));

const findIncluded = (document, ref) =>
  ref
    ? (document.included || []).find(e => e.type === ref.type && e.id.uuid === ref.id.uuid) || null
    : null;

const relationshipId = (entity, name) => entity?.relationships?.[name]?.data?.id?.uuid || null;

/**
 * A listing as the trade rules need it.
 *
 * @param {Object} document Listing response document with currentStock included
 * @returns {Object} { id, authorId, title, isTradeListing, isPublished, availableStock }
 */
const toTradeListing = document => {
  const listing = document.data;
  const stock = findIncluded(document, listing.relationships?.currentStock?.data);
  return {
    id: listing.id.uuid,
    authorId: relationshipId(listing, 'author'),
    title: listing.attributes.title,
    isTradeListing: TRADE_LISTING_TYPES.includes(listing.attributes.publicData?.listingType),
    isPublished: listing.attributes.state === 'published',
    availableStock: stock?.attributes?.quantity ?? 0,
  };
};

// A published trade listing with a figure left to trade
const isAvailable = listing =>
  !!listing && listing.isTradeListing && listing.isPublished && listing.availableStock >= 1;

/**
 * A trade or shipment transaction as the trade rules need it.
 *
 * @param {Object} transaction Transaction entity with customer, provider and listing relationships
 * @returns {Object}
 */
const toTradeTransaction = transaction => ({
  id: transaction.id.uuid,
  processName: transaction.attributes.processName,
  lastTransition: transaction.attributes.lastTransition,
  lastTransitionedAt: transaction.attributes.lastTransitionedAt,
  createdAt: transaction.attributes.createdAt,
  state: stateAfter(transaction.attributes.lastTransition),
  metadata: transaction.attributes.metadata || {},
  protectedData: transaction.attributes.protectedData || {},
  customerId: relationshipId(transaction, 'customer'),
  providerId: relationshipId(transaction, 'provider'),
  listingId: relationshipId(transaction, 'listing'),
});

module.exports = {
  UUID,
  toUUID,
  findIncluded,
  toTradeListing,
  isAvailable,
  toTradeTransaction,
};
