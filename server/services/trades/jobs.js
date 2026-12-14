const log = require('../../log');
const stripe = require('../stripe');
const { PAYMENT_KIND } = require('./holds');
const { recordPayment } = require('./payment');
const { settleTrade } = require('./settlement');

/**
 * The hourly hold sweep. When a trade expires without both payments, Sharetribe doesn't tell the
 * server, so a member's card hold would stay until Stripe drops it after 7 days. The sweep asks
 * Stripe (no Sharetribe credits) for trade shipping holds whose payment deadline has passed, and
 * reads Sharetribe only for those. Members opening the trade release their hold sooner (sync).
 *
 * Set TRADE_HOLD_SWEEP=off to turn it off, e.g. on a second server process.
 */

const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const FIRST_SWEEP_DELAY_MS = 60 * 1000;
// Sharetribe runs its timers a little late; Stripe search is about a minute behind
const SWEEP_GRACE_MS = 15 * 60 * 1000;

/**
 * Releases the holds of trades whose payment deadline has passed.
 *
 * @param {Date} [now]
 * @returns {Promise<Object>} { checked }
 */
const sweepHolds = async (now = new Date()) => {
  const holds = await stripe.searchPaymentIntents(
    `status:'requires_capture' AND metadata['kind']:'${PAYMENT_KIND}'`
  );
  const overdue = holds.filter(paymentIntent => {
    const payBy = Date.parse(paymentIntent.metadata?.pay_by);
    return Number.isFinite(payBy) && payBy + SWEEP_GRACE_MS < now.getTime();
  });

  for (const paymentIntent of overdue) {
    const tradeId = paymentIntent.metadata.trade_id;
    try {
      // A hold that was never recorded on its trade is released here...
      await recordPayment({ paymentIntent, now });
      // ...and a recorded one when its trade has ended
      await settleTrade(tradeId, now);
    } catch (e) {
      log.error(e, 'trade-hold-sweep-item-failed', { tradeId, paymentIntentId: paymentIntent.id });
    }
  }
  return { checked: overdue.length };
};

/**
 * Starts the hourly hold sweep, unless TRADE_HOLD_SWEEP=off.
 *
 * @param {Function} isConfigured () => boolean
 */
const startTradeJobs = isConfigured => {
  if (!isConfigured() || process.env.TRADE_HOLD_SWEEP === 'off') {
    return;
  }
  const run = () => sweepHolds().catch(e => log.error(e, 'trade-hold-sweep-failed'));
  setTimeout(run, FIRST_SWEEP_DELAY_MS).unref();
  setInterval(run, SWEEP_INTERVAL_MS).unref();
};

module.exports = { sweepHolds, startTradeJobs };
