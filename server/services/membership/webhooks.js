const { toId } = require('../stripe');
const { syncCustomer } = require('./sync');

// Register these in Stripe (Developers > Webhooks), with the endpoint /api/stripe/webhooks:
//   checkout.session.completed
//   customer.subscription.created / updated / deleted / paused / resumed
//   payment_intent.amount_capturable_updated (trade shipping holds, see services/trades)
const SUBSCRIPTION_EVENTS = [
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
];

/**
 * Brings the membership of the event's customer up to date. Other events are ignored.
 * Throws when syncing fails, so the endpoint answers with an error and Stripe retries the event.
 *
 * @param {Object} event Verified Stripe event
 * @returns {Promise<Object>} { handled }
 */
const handleWebhookEvent = async event => {
  const object = event?.data?.object || {};

  if (event.type === 'checkout.session.completed') {
    if (object.mode !== 'subscription' || !object.customer) {
      return { handled: false };
    }
    await syncCustomer(toId(object.customer), {
      fallbackUserId: object.client_reference_id || undefined,
    });
    return { handled: true };
  }

  if (SUBSCRIPTION_EVENTS.includes(event.type)) {
    await syncCustomer(toId(object.customer), {
      fallbackUserId: object.metadata?.sharetribeUserId || undefined,
    });
    return { handled: true };
  }

  return { handled: false };
};

module.exports = { SUBSCRIPTION_EVENTS, handleWebhookEvent };
