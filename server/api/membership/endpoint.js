const log = require('../../log');
const { MembershipError } = require('../../services/membership');

/**
 * Shared shell of the membership endpoints. They sit behind the auth middleware, so
 * `req.currentUser` is the logged-in user. Runs the handler and sends its result as JSON. Known
 * membership errors go to the browser as { code }; other errors are logged and answered with a
 * generic code, so Stripe's messages stay on the server.
 *
 * @param {string} name Endpoint name for the logs
 * @param {Function} handler ({ req, currentUser }) => Promise<Object>
 * @returns {Function} Express handler
 */
const membershipEndpoint = (name, handler) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await handler({ req, currentUser: req.currentUser });
    res.status(200).json(result);
  } catch (e) {
    if (e instanceof MembershipError) {
      res.status(e.status).json({ code: e.code });
    } else {
      log.error(e, `membership-${name}-failed`);
      res.status(500).json({ code: 'membership-failed' });
    }
  }
};

const badRequest = () => new MembershipError('membership-bad-request', 400);

module.exports = { membershipEndpoint, badRequest };
