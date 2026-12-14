const log = require('../../log');
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const { readAsOperator } = require('./context');
const { TRADE_PROCESS, SHIPMENT_PROCESS, transitions, states } = require('./processes');

/**
 * Parcel tracking. Shippo tracks every label bought through it and posts `track_updated` to the
 * webhook (server/api/shippo/webhooks.js). The first carrier scan moves the parcel to "in transit",
 * delivery to "delivered"; other updates change nothing, so each parcel costs only a few
 * transitions. Returned or failed parcels are saved to the metadata for the admin.
 */

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// The transaction id in a label's Shippo metadata ("MFL transaction <uuid>")
const transactionIdFrom = text =>
  (typeof text === 'string' ? text.match(UUID_REGEX)?.[0] : null) || null;

/**
 * The transition a tracking status calls for, if any.
 *
 * @param {string} state Server-side state of the parcel's transaction
 * @param {string} status Shippo tracking status: PRE_TRANSIT, TRANSIT, DELIVERED, RETURNED,
 *   FAILURE or UNKNOWN
 * @returns {string|null}
 */
const trackingTransition = (state, status) => {
  if (status === 'TRANSIT' && state === states.LABEL_READY) {
    return transitions.OPERATOR_MARK_IN_TRANSIT;
  }
  if (status === 'DELIVERED' && state === states.LABEL_READY) {
    return transitions.OPERATOR_MARK_DELIVERED_FROM_LABEL_READY;
  }
  if (status === 'DELIVERED' && state === states.IN_TRANSIT) {
    return transitions.OPERATOR_MARK_DELIVERED;
  }
  return null;
};

const toISOString = date => {
  const d = date instanceof Date ? date : date ? new Date(date) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

/**
 * Applies a Shippo track to the parcel's transaction.
 *
 * @param {Object} params
 * @param {string} params.transactionId The parcel's transaction
 * @param {Object} params.track Shippo track (as the SDK returns it)
 * @param {Date} [params.now]
 * @returns {Promise<Object>} { transition } | { recorded } | { ignored }
 */
const applyTrackingUpdate = async ({ transactionId, track, now = new Date() }) => {
  const transaction = await readAsOperator(transactionId);
  if (!transaction || ![TRADE_PROCESS, SHIPMENT_PROCESS].includes(transaction.processName)) {
    return { ignored: 'not-a-trade' };
  }
  const labelNumber = transaction.metadata.label?.trackingNumber;
  if (!labelNumber || (track.trackingNumber && track.trackingNumber !== labelNumber)) {
    return { ignored: 'other-parcel' };
  }

  const status = track.trackingStatus?.status || 'UNKNOWN';
  const tracking = {
    status,
    substatus: track.trackingStatus?.substatus?.code || null,
    details: track.trackingStatus?.statusDetails || null,
    statusDate: toISOString(track.trackingStatus?.statusDate),
    updatedAt: now.toISOString(),
  };

  const transition = trackingTransition(transaction.state, status);
  if (transition) {
    await sharetribe.transitionTransaction(transaction.id, transition, { metadata: { tracking } });
    return { transition };
  }
  if (
    ['RETURNED', 'FAILURE'].includes(status) &&
    transaction.metadata.tracking?.status !== status
  ) {
    log.error(new Error(`Trade parcel ${status}`), 'trade-parcel-problem', {
      transactionId: transaction.id,
    });
    await sharetribe.updateTransactionMetadata(transaction.id, { tracking });
    return { recorded: status };
  }
  return { ignored: 'no-change' };
};

/**
 * A `track_updated` webhook. Its body only says which parcel changed: the track is read from
 * Shippo, and the label's Shippo metadata gives the transaction.
 *
 * @param {Object} params
 * @param {string} params.carrier Carrier token, e.g. 'usps'
 * @param {string} params.trackingNumber
 * @returns {Promise<Object>} What applyTrackingUpdate returns, or { ignored }
 */
const handleTrackingUpdate = async ({ carrier, trackingNumber }) => {
  const track = await shippo.getTrack(carrier, trackingNumber);
  let transactionId = null;
  if (track?.transaction) {
    const label = await shippo.getLabel(track.transaction);
    transactionId = transactionIdFrom(label?.metadata);
  }
  transactionId = transactionId || transactionIdFrom(track?.metadata);
  if (!transactionId) {
    return { ignored: 'unknown-parcel' };
  }
  return applyTrackingUpdate({ transactionId, track });
};

module.exports = { trackingTransition, applyTrackingUpdate, handleTrackingUpdate };
