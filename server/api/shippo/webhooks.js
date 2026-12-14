const crypto = require('crypto');
const log = require('../../log');
const { handleTrackingUpdate, isShippingConfigured } = require('../../services/trades');

const TRACK_UPDATED = 'track_updated';

// Shippo doesn't sign webhooks: the URL carries a secret token,
// /api/shippo/webhooks?token=<SHIPPO_WEBHOOK_TOKEN>
const isValidToken = token => {
  const expected = process.env.SHIPPO_WEBHOOK_TOKEN;
  if (!expected || typeof token !== 'string') {
    return false;
  }
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * POST /api/shippo/webhooks: Shippo tracking updates of trade labels. The body only says which
 * parcel changed; the trades service reads the track from Shippo.
 *
 * Shippo retries when the answer isn't 2xx, so updates ignored on purpose get 200, and failures
 * 500.
 */
module.exports = async (req, res) => {
  if (!isValidToken(req.query?.token)) {
    res.status(401).json({ received: false });
    return;
  }
  const { event, data } = req.body || {};
  const trackingNumber = data?.tracking_number;
  const carrier = data?.carrier;
  if (event !== TRACK_UPDATED || !trackingNumber || !carrier || !isShippingConfigured()) {
    res.status(200).json({ received: true, handled: false });
    return;
  }

  try {
    const result = await handleTrackingUpdate({ carrier, trackingNumber });
    res.status(200).json({ received: true, handled: !result.ignored });
  } catch (e) {
    log.error(e, 'shippo-webhook-failed', { carrier });
    res.status(500).json({ received: false });
  }
};
