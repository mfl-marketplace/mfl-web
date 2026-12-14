const { jsonEndpoint } = require('../../api-util/jsonEndpoint');
const { getSdk, getTrustedSdk, createCookieTokenStore } = require('../../api-util/sdk');
const { TradeError } = require('../../services/trades');

/**
 * Shell of the trade endpoints (behind the auth middleware). Gives the handler the member's SDK
 * and, unless `trusted: false`, a trusted SDK for the privileged transitions; both share one
 * cookie token store. Shipping endpoints run operator transitions with the Integration API instead,
 * so they skip the trusted SDK.
 *
 * @param {string} name Endpoint name for the logs
 * @param {Function} handler ({ req, currentUser, sdk, trustedSdk }) => Promise<Object>
 * @param {Object} [options]
 * @param {boolean} [options.trusted] Make a trusted SDK (default true)
 * @returns {Function} Express handler
 */
const tradeEndpoint = (name, handler, { trusted = true } = {}) =>
  jsonEndpoint(
    { name, isDomainError: e => e instanceof TradeError, fallbackCode: 'trade-failed' },
    async ({ req, res, currentUser }) => {
      const tokenStore = createCookieTokenStore(req, res);
      const sdk = getSdk(req, res, tokenStore);
      const trustedSdk = trusted ? await getTrustedSdk(req, res, tokenStore) : null;
      return handler({ req, currentUser, sdk, trustedSdk });
    }
  );

// A listing or transaction id from the request: a UUID string, or null
const idParam = value =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;

module.exports = { tradeEndpoint, idParam };
