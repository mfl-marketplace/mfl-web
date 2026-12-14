const log = require('../../log');
const stripe = require('../stripe');

// PaymentIntent metadata `kind` of trade shipping payments
const PAYMENT_KIND = 'trade_shipping';

// Statuses where a PaymentIntent can still be cancelled
const CANCELLABLE_STATUSES = [
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'requires_capture',
];

/**
 * Releases a card hold: cancels the PaymentIntent unless it was already charged or cancelled.
 *
 * @param {string} paymentIntentId
 * @param {string} [reason] Stripe cancellation reason
 * @returns {Promise<string|null>} The PaymentIntent's status afterwards
 */
const releaseHold = async (paymentIntentId, reason = 'abandoned') => {
  const paymentIntent = await stripe.retrievePaymentIntent(paymentIntentId);
  if (!paymentIntent) {
    return null;
  }
  if (!CANCELLABLE_STATUSES.includes(paymentIntent.status)) {
    if (paymentIntent.status === 'succeeded') {
      // Charged for a trade that ended: the admin refunds it by hand
      log.error(new Error('Charged hold of an ended trade'), 'trade-hold-already-charged', {
        paymentIntentId,
      });
    }
    return paymentIntent.status;
  }
  const cancelled = await stripe.cancelPaymentIntent(paymentIntentId, reason);
  return cancelled.status;
};

/**
 * Charges the full amount of a card hold. Does nothing when it was already charged.
 *
 * @param {string} paymentIntentId
 * @returns {Promise<void>}
 * @throws {Error} When the hold can't be charged (e.g. it was cancelled)
 */
const chargeHold = async paymentIntentId => {
  const paymentIntent = await stripe.retrievePaymentIntent(paymentIntentId);
  if (paymentIntent?.status === 'succeeded') {
    return;
  }
  if (paymentIntent?.status !== 'requires_capture') {
    throw new Error(
      `Trade shipping hold ${paymentIntentId} can't be charged (${paymentIntent?.status})`
    );
  }
  await stripe.capturePaymentIntent(paymentIntentId, {
    idempotencyKey: `trade-shipping-capture-${paymentIntentId}`,
  });
};

module.exports = { PAYMENT_KIND, releaseHold, chargeHold };
