const log = require('../../log');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { countTrade } = require('./allowance');
const { loadForMember, otherParcel } = require('./context');
const { quoteParcel, addressKey } = require('./rates');
const { withContact } = require('./contact');
const { chargeHold } = require('./holds');
const { transitions, states } = require('./processes');
const settings = require('./shippingSettings');
const errors = require('./errors');

const { TradeError } = errors;

// States where the sender may still need the label
const LABEL_STATES = [states.LABEL_READY, states.IN_TRANSIT, states.DELIVERED];

// Shippo metadata of a parcel's label: finds the transaction again from tracking updates
const labelReference = transactionId => `MFL transaction ${transactionId}`;

const labelErrorMessages = shippoTransaction =>
  (shippoTransaction?.messages || [])
    .map(message => message.text)
    .filter(Boolean)
    .slice(0, 5);

/**
 * Buys the label of one parcel and saves it to the transaction's metadata right away, so it's
 * never bought twice. Uses the rate the member paid for when the addresses haven't changed since;
 * otherwise, or when that rate can't be bought any more, the same service at today's price.
 *
 * @param {Object} loaded { trade, shipment }
 * @param {Object} transaction The parcel's transaction, paid
 * @param {Date} now
 * @returns {Promise<Object|null>} The label, or null when Shippo couldn't make it
 */
const buyParcelLabel = async (loaded, transaction, now) => {
  // The parcel goes from the member who paid for the other parcel to the one who paid for this
  const senderParcel = otherParcel(loaded, transaction);
  const frozenDestination = transaction.protectedData.payerAddresses?.shipTo;
  const frozenOrigin = senderParcel.protectedData.payerAddresses?.shipFrom;
  const payment = transaction.metadata.shippingPayment || {};
  const reference = labelReference(transaction.id);

  const saveError = async messages => {
    log.error(new Error('Trade label not bought'), 'trade-label-failed', {
      transactionId: transaction.id,
      messages,
    });
    await sharetribe.updateTransactionMetadata(transaction.id, {
      labelError: { messages, at: now.toISOString() },
    });
    return null;
  };

  if (!frozenOrigin || !frozenDestination) {
    return saveError(['An address is missing.']);
  }
  const [sender, receiver] = await Promise.all([
    sharetribe.showUser(senderParcel.customerId),
    sharetribe.showUser(transaction.customerId),
  ]);
  const origin = withContact(frozenOrigin, sender);
  const destination = withContact(frozenDestination, receiver);

  const samePlaces =
    payment.originKey === addressKey(origin) && payment.destinationKey === addressKey(destination);
  let bought = {
    carrier: payment.carrier,
    service: payment.service,
    serviceName: payment.serviceName,
    costCents: payment.rateCents,
  };
  let result =
    samePlaces && payment.rateId
      ? await shippo.buyLabel({ rateId: payment.rateId, metadata: reference })
      : null;

  if (result?.status !== 'SUCCESS') {
    const quote = await quoteParcel({
      origin,
      destination,
      reference,
      preferredService: payment.service,
    });
    bought = {
      carrier: quote.carrier,
      service: quote.service,
      serviceName: quote.serviceName,
      costCents: quote.rateCents,
    };
    result = await shippo.buyLabel({ rateId: quote.rateId, metadata: reference });
  }

  if (result?.status !== 'SUCCESS') {
    return saveError(labelErrorMessages(result));
  }

  const label = {
    shippoTransactionId: result.objectId,
    trackingNumber: result.trackingNumber || null,
    trackingUrl: result.trackingUrlProvider || null,
    ...bought,
    purchasedAt: now.toISOString(),
  };
  await sharetribe.updateTransactionMetadata(transaction.id, { label, labelError: null });
  return label;
};

/**
 * Both members have paid: buys both labels, then charges both holds, then moves both parcels to
 * "label ready", and counts the trade for both members. Labels come first: a hold rarely fails to
 * charge, while a label can fail (an address, a carrier), and then nobody is charged.
 * Safe to run again after a failure: bought labels and charged holds are skipped.
 *
 * @param {Object} loaded { trade, shipment, payBy }, both paid
 * @param {Date} now
 * @returns {Promise<Object>} { status: 'labels-ready' | 'label-failed' | 'too-late' }
 */
const completeShipping = async (loaded, now) => {
  // Too close to the deadline: let the trade expire and release the holds instead
  if (now.getTime() > loaded.payBy.getTime() - settings.LABEL_CUTOFF_MS) {
    return { status: 'too-late' };
  }
  const parcels = [loaded.trade, loaded.shipment];

  for (const transaction of parcels) {
    if (!transaction.metadata.label?.shippoTransactionId) {
      const label = await buyParcelLabel(loaded, transaction, now);
      if (!label) {
        return { status: 'label-failed' };
      }
      transaction.metadata = { ...transaction.metadata, label };
    }
  }

  for (const transaction of parcels) {
    await chargeHold(transaction.metadata.shippingPayment.paymentIntentId);
  }

  for (const transaction of parcels) {
    await sharetribe.transitionTransaction(transaction.id, transitions.OPERATOR_MARK_LABEL_READY, {
      metadata: {
        shippingPayment: { ...transaction.metadata.shippingPayment, capturedAt: now.toISOString() },
      },
    });
  }

  for (const userId of [loaded.trade.customerId, loaded.trade.providerId]) {
    await countTrade(userId, now).catch(e =>
      log.error(e, 'trade-count-failed', { tradeId: loaded.trade.id, userId })
    );
  }
  return { status: 'labels-ready' };
};

/**
 * The label of the parcel the member sends. Shippo's label links expire, so a fresh one is read
 * each time.
 *
 * @param {Object} params
 * @param {Object} params.sdk The member's SDK
 * @param {Object} params.currentUser
 * @param {string} params.transactionId The trade (T1)
 * @returns {Promise<string>} The label's URL (a PDF)
 * @throws {TradeError} NOT_FOUND, LABEL_NOT_READY
 */
const getLabelUrl = async ({ sdk, currentUser, transactionId }) => {
  const { outgoing } = await loadForMember({
    sdk,
    tradeId: transactionId,
    userId: currentUser.id.uuid,
  });
  const label = outgoing.metadata.label;
  if (!label?.shippoTransactionId || !LABEL_STATES.includes(outgoing.state)) {
    throw new TradeError(errors.LABEL_NOT_READY, 404);
  }
  const shippoTransaction = await shippo.getLabel(label.shippoTransactionId);
  if (!shippoTransaction?.labelUrl) {
    throw new TradeError(errors.LABEL_NOT_READY, 404);
  }
  return shippoTransaction.labelUrl;
};

module.exports = { completeShipping, getLabelUrl, labelReference };
