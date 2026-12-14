const { getRootURL } = require('../../api-util/rootURL');

// Keep in sync with the ManageSubscriptionPage route (src/routing/routeConfiguration.js).
const MANAGE_SUBSCRIPTION_PATH = '/account/manage-subscription';

/**
 * Absolute URL of the Manage subscription page, where Stripe sends the user back.
 *
 * @param {string} [query] Query string without the "?"
 * @returns {string}
 */
const getManageSubscriptionUrl = query =>
  `${getRootURL()}${MANAGE_SUBSCRIPTION_PATH}${query ? `?${query}` : ''}`;

module.exports = {
  MANAGE_SUBSCRIPTION_PATH,
  getManageSubscriptionUrl,
};
