const log = require('../../log');
const sharetribe = require('../sharetribe');
const { assertCanTrade, assertEmailVerified } = require('./allowance');
const { toUUID, toTradeListing, isAvailable, toTradeTransaction } = require('./entities');
const {
  TRADE_PROCESS,
  TRADE_PROCESS_ALIAS,
  SHIPMENT_PROCESS_ALIAS,
  transitions,
  states,
} = require('./processes');
const errors = require('./errors');

const { TradeError } = errors;

/**
 * Requesting, negotiating and accepting trades. Every function takes the member's SDKs from the
 * controller: `sdk` reads as the member, `trustedSdk` runs the privileged transitions.
 */

const fetchListing = async (sdk, listingId) => {
  try {
    const response = await sdk.listings.show({
      id: toUUID(listingId),
      include: ['author', 'currentStock'],
    });
    return toTradeListing(response.data);
  } catch (e) {
    if (e?.status === 404) {
      return null;
    }
    throw e;
  }
};

const fetchTrade = async (sdk, transactionId) => {
  try {
    const response = await sdk.transactions.show({
      id: toUUID(transactionId),
      include: ['customer', 'provider', 'listing'],
    });
    const trade = toTradeTransaction(response.data.data);
    return trade.processName === TRADE_PROCESS ? trade : null;
  } catch (e) {
    if (e?.status === 404 || e?.status === 403) {
      return null;
    }
    throw e;
  }
};

// The trade, if the member has the given role in it and it's in one of the given states
const fetchTradeAs = async (sdk, { transactionId, userId, role, inStates }) => {
  const trade = await fetchTrade(sdk, transactionId);
  if (!trade || (trade.customerId !== userId && trade.providerId !== userId)) {
    throw new TradeError(errors.NOT_FOUND, 404);
  }
  if ((role === 'customer' ? trade.customerId : trade.providerId) !== userId) {
    throw new TradeError(errors.NOT_ALLOWED, 403);
  }
  if (!inStates.includes(trade.state)) {
    throw new TradeError(errors.WRONG_STATE, 409);
  }
  return trade;
};

// One of the member's figures that is free to offer
const assertOfferable = async (sdk, listingId, ownerId, errorCode) => {
  const listing = typeof listingId === 'string' ? await fetchListing(sdk, listingId) : null;
  if (!isAvailable(listing) || listing.authorId !== ownerId) {
    throw new TradeError(errorCode, 409);
  }
  return listing;
};

// Sharetribe answers 409 with a stock error code when the figure is already reserved
const isStockConflict = e =>
  e?.status === 409 &&
  JSON.stringify(e?.data?.errors || [])
    .toLowerCase()
    .includes('stock');

/**
 * The requester offers one of their figures for another member's figure.
 *
 * @returns {Promise<Object>} { transactionId }
 */
const requestTrade = async ({ sdk, trustedSdk, currentUser, listingId, offeredListingId }) => {
  const userId = currentUser.id.uuid;
  assertCanTrade(currentUser);
  assertEmailVerified(currentUser);

  const wanted = typeof listingId === 'string' ? await fetchListing(sdk, listingId) : null;
  if (!isAvailable(wanted)) {
    throw new TradeError(errors.LISTING_UNAVAILABLE, 409);
  }
  if (wanted.authorId === userId) {
    throw new TradeError(errors.OWN_LISTING, 400);
  }
  await assertOfferable(sdk, offeredListingId, userId, errors.OFFER_INVALID);

  const response = await trustedSdk.transactions.initiate({
    processAlias: TRADE_PROCESS_ALIAS,
    transition: transitions.REQUEST_TRADE,
    params: { listingId: toUUID(listingId), metadata: { offeredListingId } },
  });
  return { transactionId: response.data.data.id.uuid };
};

/**
 * The owner asks the requester for a different figure, optionally naming one of theirs.
 *
 * @returns {Promise<Object>} { transactionId }
 */
const requestChanges = async ({
  sdk,
  trustedSdk,
  currentUser,
  transactionId,
  requestedListingId,
}) => {
  const trade = await fetchTradeAs(sdk, {
    transactionId,
    userId: currentUser.id.uuid,
    role: 'provider',
    inStates: [states.REQUESTED],
  });
  if (requestedListingId) {
    await assertOfferable(
      sdk,
      requestedListingId,
      trade.customerId,
      errors.REQUESTED_FIGURE_INVALID
    );
  }
  await trustedSdk.transactions.transition({
    id: toUUID(trade.id),
    transition: transitions.REQUEST_CHANGES,
    params: { metadata: { requestedListingId: requestedListingId || null } },
  });
  return { transactionId: trade.id };
};

/**
 * The requester offers another of their figures after the owner asked for changes.
 *
 * @returns {Promise<Object>} { transactionId }
 */
const updateOffer = async ({ sdk, trustedSdk, currentUser, transactionId, offeredListingId }) => {
  const userId = currentUser.id.uuid;
  const trade = await fetchTradeAs(sdk, {
    transactionId,
    userId,
    role: 'customer',
    inStates: [states.CHANGES_REQUESTED],
  });
  await assertOfferable(sdk, offeredListingId, userId, errors.OFFER_INVALID);
  await trustedSdk.transactions.transition({
    id: toUUID(trade.id),
    transition: transitions.UPDATE_OFFER,
    params: { metadata: { offeredListingId, requestedListingId: null } },
  });
  return { transactionId: trade.id };
};

/**
 * The owner accepts. First the server starts the linked shipment on the offered figure with the
 * owner's token, which reserves that figure; then it accepts the trade, which reserves the owner's
 * figure. If the accept fails, the shipment is cancelled so the offered figure is free again.
 *
 * @returns {Promise<Object>} { transactionId, shipmentTransactionId }
 */
const acceptTrade = async ({ sdk, trustedSdk, currentUser, transactionId }) => {
  assertEmailVerified(currentUser);
  const trade = await fetchTradeAs(sdk, {
    transactionId,
    userId: currentUser.id.uuid,
    role: 'provider',
    inStates: [states.REQUESTED],
  });
  assertCanTrade(currentUser);
  const { offeredListingId } = trade.metadata;
  await assertOfferable(sdk, offeredListingId, trade.customerId, errors.OFFER_INVALID);

  let shipmentTransactionId;
  try {
    const response = await trustedSdk.transactions.initiate({
      processAlias: SHIPMENT_PROCESS_ALIAS,
      transition: transitions.INITIATE_SHIPMENT,
      params: {
        listingId: toUUID(offeredListingId),
        stockReservationQuantity: 1,
        metadata: { tradeTransactionId: trade.id },
      },
    });
    shipmentTransactionId = response.data.data.id.uuid;
  } catch (e) {
    if (isStockConflict(e)) {
      throw new TradeError(errors.FIGURE_RESERVED, 409, { figure: 'offered' });
    }
    throw e;
  }

  try {
    await trustedSdk.transactions.transition({
      id: toUUID(trade.id),
      transition: transitions.ACCEPT,
      params: { stockReservationQuantity: 1, metadata: { shipmentTransactionId } },
    });
  } catch (e) {
    await sharetribe
      .transitionTransaction(shipmentTransactionId, transitions.OPERATOR_CANCEL)
      .catch(cancelError => log.error(cancelError, 'trade-accept-rollback-failed'));
    if (isStockConflict(e)) {
      throw new TradeError(errors.FIGURE_RESERVED, 409, { figure: 'wanted' });
    }
    throw e;
  }
  return { transactionId: trade.id, shipmentTransactionId };
};

module.exports = { requestTrade, requestChanges, updateOffer, acceptTrade };
