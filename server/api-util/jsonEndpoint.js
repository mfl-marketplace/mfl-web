const log = require('../log');

/**
 * Shared shell of JSON endpoints that sit behind the auth middleware (`req.currentUser` is the
 * logged-in user). Runs the handler and sends its result as JSON. The domain's own errors go to
 * the browser as { code, ...details } with their status; other errors are logged and answered
 * with a generic code, so provider messages (Stripe, Shippo, Sharetribe) stay on the server.
 *
 * @param {Object} options
 * @param {string} options.name Endpoint name for the logs
 * @param {Function} options.isDomainError error => boolean
 * @param {string} options.fallbackCode Code for unexpected errors
 * @param {Function} handler ({ req, res, currentUser }) => Promise<Object>
 * @returns {Function} Express handler
 */
const jsonEndpoint = ({ name, isDomainError, fallbackCode }, handler) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await handler({ req, res, currentUser: req.currentUser });
    res.status(200).json(result);
  } catch (e) {
    if (isDomainError(e)) {
      res.status(e.status).json({ ...(e.details || {}), code: e.code });
    } else {
      log.error(e, `${name}-failed`);
      res.status(500).json({ code: fallbackCode });
    }
  }
};

module.exports = { jsonEndpoint };
