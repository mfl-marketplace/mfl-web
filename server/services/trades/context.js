const sharetribe = require('../sharetribe');
const { toUUID, toTradeTransaction } = require('./entities');
const { TRADE_PROCESS, SHIPMENT_PROCESS } = require('./processes');
const { PAYMENT_WINDOW_MS } = require('./shippingSettings');
const errors = require('./errors');

const { TradeError } = errors;

const INCLUDE = ['customer', 'provider', 'listing'];

// Reads a transaction with the member's SDK: null when it doesn't exist or isn't theirs
const readAsMember = sdk => async transactionId => {
  try {
    const response = await sdk.transactions.show({ id: toUUID(transactionId), include: INCLUDE });
    return toTradeTransaction(response.data.data);
  } catch (e) {
    if (e?.status === 404 || e?.status === 403) {
      return null;
    }
    throw e;
  }
};

/**
 * Reads a transaction as the marketplace (Integration API).
 *
 * @param {string} transactionId
 * @returns {Promise<Object|null>} Trade transaction (see entities.js)
 */
const readAsOperator = async transactionId => {
  const document = await sharetribe.showTransaction(transactionId, INCLUDE);
  return document ? toTradeTransaction(document.data) : null;
};

// Both transactions of an accepted trade
const loadTrade = async (read, tradeId) => {
  const trade = await read(tradeId);
  if (!trade || trade.processName !== TRADE_PROCESS) {
    throw new TradeError(errors.NOT_FOUND, 404);
  }
  const shipmentId = trade.metadata.shipmentTransactionId;
  const shipment = shipmentId ? await read(shipmentId) : null;
  if (
    !shipment ||
    shipment.processName !== SHIPMENT_PROCESS ||
    shipment.metadata.tradeTransactionId !== trade.id
  ) {
    // Not accepted yet
    throw new TradeError(errors.WRONG_STATE, 409);
  }
  // The shipment starts a moment before the trade is accepted, so its 48 hours end first
  const payBy = new Date(new Date(shipment.createdAt).getTime() + PAYMENT_WINDOW_MS);
  return { trade, shipment, payBy };
};

/**
 * An accepted trade as the marketplace sees it.
 *
 * @param {string} tradeId The trade transaction (T1)
 * @returns {Promise<Object>} { trade, shipment, payBy }
 * @throws {TradeError} NOT_FOUND, or WRONG_STATE before the accept
 */
const loadAsOperator = tradeId => loadTrade(readAsOperator, tradeId);

/**
 * An accepted trade as one of its members sees it. Each member pays for the parcel coming to them
 * (incoming: the transaction where they're the customer) and sends the other (outgoing).
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {string} params.tradeId The trade transaction (T1)
 * @param {string} params.userId The member
 * @returns {Promise<Object>} { trade, shipment, payBy, userId, isOwner, otherUserId, incoming,
 *   outgoing }
 * @throws {TradeError} NOT_FOUND, or WRONG_STATE before the accept
 */
const loadForMember = async ({ sdk, tradeId, userId }) => {
  const loaded = await loadTrade(readAsMember(sdk), tradeId);
  const { trade, shipment } = loaded;
  const isOwner = trade.providerId === userId;
  if (!isOwner && trade.customerId !== userId) {
    throw new TradeError(errors.NOT_FOUND, 404);
  }
  return {
    ...loaded,
    userId,
    isOwner,
    otherUserId: isOwner ? trade.customerId : trade.providerId,
    incoming: isOwner ? shipment : trade,
    outgoing: isOwner ? trade : shipment,
  };
};

/**
 * The trade's other transaction. A parcel's sender is the customer of the other one, so the
 * sender's addresses, frozen when they paid, are in its protected data.
 *
 * @param {Object} loaded { trade, shipment }
 * @param {Object} transaction One of them
 * @returns {Object} The other
 */
const otherParcel = (loaded, transaction) =>
  transaction.id === loaded.trade.id ? loaded.shipment : loaded.trade;

module.exports = { readAsOperator, loadAsOperator, loadForMember, otherParcel };
