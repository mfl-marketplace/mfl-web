const log = require('../../log');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { loadAsOperator, loadForMember } = require('./context');
const { completeShipping } = require('./labels');
const { releaseHold } = require('./holds');
const { withTradeLock } = require('./lock');
const { transitions, states } = require('./processes');
const errors = require('./errors');

const { TradeError } = errors;

const BEFORE_LABEL_STATES = [states.AWAITING_PAYMENT, states.SHIPPING_PAID];

/**
 * Tidies the parcels of a trade that ended before shipping (payment expired or cancelled): releases
 * each card hold and asks Shippo to refund a label that was bought but won't be used. Each is done
 * once; the transaction's metadata records it.
 *
 * @param {Object} loaded { trade, shipment }
 * @param {Date} now
 * @returns {Promise<void>}
 */
const tidyEndedParcels = async (loaded, now) => {
  const ended = [loaded.trade, loaded.shipment].filter(
    transaction => transaction.state === states.ENDED_BEFORE_SHIPPING
  );
  for (const transaction of ended) {
    const { shippingPayment: payment, label } = transaction.metadata;
    const updates = {};
    if (payment?.paymentIntentId && !payment.releasedAt) {
      await releaseHold(payment.paymentIntentId);
      updates.shippingPayment = { ...payment, releasedAt: now.toISOString() };
    }
    if (label?.shippoTransactionId && !label.refundRequestedAt) {
      await shippo
        .refundLabel(label.shippoTransactionId)
        .catch(e => log.error(e, 'trade-label-refund-failed', { transactionId: transaction.id }));
      updates.label = { ...label, refundRequestedAt: now.toISOString() };
    }
    if (Object.keys(updates).length > 0) {
      await sharetribe.updateTransactionMetadata(transaction.id, updates);
    }
  }
};

/**
 * Brings a trade's shipping up to date. Sharetribe doesn't tell the server when a trade expires,
 * so this runs whenever there's a reason to look: a payment, a member opening the trade, the
 * hourly hold sweep.
 *   - Both paid: buys the labels and charges both holds (see labels.js).
 *   - Ended before shipping: releases the holds.
 *
 * @param {string} tradeId The trade transaction (T1)
 * @param {Date} [now]
 * @returns {Promise<Object>} { status }
 */
const settleTrade = (tradeId, now = new Date()) =>
  withTradeLock(tradeId, async () => {
    const loaded = await loadAsOperator(tradeId);
    const parcels = [loaded.trade, loaded.shipment];
    if (parcels.every(transaction => transaction.state === states.SHIPPING_PAID)) {
      return completeShipping(loaded, now);
    }
    if (parcels.some(transaction => transaction.state === states.ENDED_BEFORE_SHIPPING)) {
      await tidyEndedParcels(loaded, now);
      return { status: 'ended' };
    }
    return { status: 'waiting' };
  });

/**
 * Either member cancels the trade before the labels exist. Both figures go back on the market and
 * both holds are released.
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {Object} params.currentUser
 * @param {string} params.transactionId The trade (T1)
 * @param {Date} [params.now]
 * @returns {Promise<Object>} { transactionId }
 * @throws {TradeError} NOT_FOUND, WRONG_STATE (labels exist, or the trade already ended)
 */
const cancelTrade = async ({ sdk, currentUser, transactionId, now = new Date() }) => {
  const { trade } = await loadForMember({
    sdk,
    tradeId: transactionId,
    userId: currentUser.id.uuid,
  });

  return withTradeLock(trade.id, async () => {
    const loaded = await loadAsOperator(trade.id);
    const parcels = [loaded.trade, loaded.shipment];
    const cancellable = parcels.filter(transaction =>
      BEFORE_LABEL_STATES.includes(transaction.state)
    );
    const shipping = parcels.some(
      transaction =>
        !BEFORE_LABEL_STATES.includes(transaction.state) &&
        transaction.state !== states.ENDED_BEFORE_SHIPPING
    );
    if (cancellable.length === 0 || shipping) {
      throw new TradeError(errors.WRONG_STATE, 409);
    }

    for (const transaction of cancellable) {
      const transition =
        transaction.state === states.SHIPPING_PAID
          ? transitions.OPERATOR_CANCEL_AFTER_PAID
          : transitions.OPERATOR_CANCEL;
      await sharetribe.transitionTransaction(transaction.id, transition);
      transaction.state = states.ENDED_BEFORE_SHIPPING;
    }
    await tidyEndedParcels(loaded, now);
    return { transactionId: loaded.trade.id };
  });
};

module.exports = { settleTrade, cancelTrade };
