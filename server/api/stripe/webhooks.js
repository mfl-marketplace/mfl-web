const log = require('../../log');
const { constructWebhookEvent } = require('../../services/stripe');
const { handleWebhookEvent } = require('../../services/membership');
const { handleStripeEvent } = require('../../services/trades');

// PaymentIntent events are trade shipping holds; the rest is memberships
const handleEvent = event =>
  event.type.startsWith('payment_intent.') ? handleStripeEvent(event) : handleWebhookEvent(event);

/**
 * POST /api/stripe/webhooks: Stripe events. The body must be the raw request body, because the
 * signature is checked against it (see apiRouter.js and server/index.js).
 *
 * Answers 400 when the signature doesn't match, and 500 when handling fails, so Stripe retries.
 */
module.exports = async (req, res) => {
  let event;
  try {
    event = constructWebhookEvent(req.body, req.get('stripe-signature'));
  } catch (e) {
    log.error(e, 'stripe-webhook-rejected');
    res.status(400).json({ received: false });
    return;
  }

  try {
    const { handled } = await handleEvent(event);
    res.status(200).json({ received: true, handled });
  } catch (e) {
    log.error(e, 'stripe-webhook-failed', { eventId: event.id, eventType: event.type });
    res.status(500).json({ received: false });
  }
};
