const flexIntegrationSdk = require('sharetribe-flex-integration-sdk');

/**
 * Sharetribe Integration API. It acts as the marketplace itself, not as a user, so it can write
 * what users can't change themselves: profile metadata and user permissions.
 *
 * Needs SHARETRIBE_INTEGRATION_SDK_CLIENT_ID and SHARETRIBE_INTEGRATION_SDK_CLIENT_SECRET
 * (Console > Build > Advanced > Applications, an Integration API application).
 */

const { UUID } = flexIntegrationSdk.types;

const PERMISSION_ALLOW = 'permission/allow';
const PERMISSION_DENY = 'permission/deny';

let integrationSdk = null;

const isIntegrationApiConfigured = () =>
  !!(
    process.env.SHARETRIBE_INTEGRATION_SDK_CLIENT_ID &&
    process.env.SHARETRIBE_INTEGRATION_SDK_CLIENT_SECRET
  );

const getIntegrationSdk = () => {
  if (!isIntegrationApiConfigured()) {
    throw new Error('Sharetribe Integration API credentials are not set.');
  }
  if (!integrationSdk) {
    integrationSdk = flexIntegrationSdk.createInstance({
      clientId: process.env.SHARETRIBE_INTEGRATION_SDK_CLIENT_ID,
      clientSecret: process.env.SHARETRIBE_INTEGRATION_SDK_CLIENT_SECRET,
    });
  }
  return integrationSdk;
};

const toUUID = userId => (userId instanceof UUID ? userId : new UUID(userId));

/**
 * @param {string|UUID} userId
 * @returns {Promise<Object|null>} The user entity, null when there is no such user. A deleted user
 *   has `attributes.deleted: true`.
 */
const showUser = async userId => {
  try {
    const response = await getIntegrationSdk().users.show({ id: toUUID(userId) });
    return response.data.data;
  } catch (e) {
    if (e?.status === 404) {
      return null;
    }
    throw e;
  }
};

/**
 * Sets profile metadata keys. Other keys are kept; a key set to null is removed.
 *
 * @param {string|UUID} userId
 * @param {Object} metadata
 * @returns {Promise<Object>} The raw SDK response
 */
const updateUserMetadata = (userId, metadata) =>
  getIntegrationSdk().users.updateProfile({ id: toUUID(userId), metadata });

/**
 * Sets private data keys (only the user and the marketplace can read them). Other keys are kept;
 * a key set to null is removed.
 *
 * @param {string|UUID} userId
 * @param {Object} privateData
 * @returns {Promise<Object>} The raw SDK response
 */
const updateUserPrivateData = (userId, privateData) =>
  getIntegrationSdk().users.updateProfile({ id: toUUID(userId), privateData });

/**
 * Grants or revokes the user's rights to post listings and to start transactions.
 *
 * @param {string|UUID} userId
 * @param {Object} rights
 * @param {boolean} rights.postListings
 * @param {boolean} rights.initiateTransactions
 * @returns {Promise<Object>} The raw SDK response
 */
const updateUserPermissions = (userId, { postListings, initiateTransactions }) =>
  getIntegrationSdk().users.updatePermissions({
    id: toUUID(userId),
    postListings: postListings ? PERMISSION_ALLOW : PERMISSION_DENY,
    initiateTransactions: initiateTransactions ? PERMISSION_ALLOW : PERMISSION_DENY,
  });

/**
 * @param {string|UUID} transactionId
 * @param {Array<string>} [include] Relationships to include, e.g. ['customer', 'provider']
 * @returns {Promise<Object|null>} The response document ({ data, included }), or null when there
 *   is no such transaction
 */
const showTransaction = async (transactionId, include = []) => {
  try {
    const response = await getIntegrationSdk().transactions.show({
      id: toUUID(transactionId),
      include,
    });
    return response.data;
  } catch (e) {
    if (e?.status === 404) {
      return null;
    }
    throw e;
  }
};

/**
 * Runs an operator transition.
 *
 * @param {string|UUID} transactionId
 * @param {string} transition e.g. 'transition/operator-cancel'
 * @param {Object} [params] Transition params, e.g. { protectedData, metadata }
 * @returns {Promise<Object>} The raw SDK response
 */
const transitionTransaction = (transactionId, transition, params = {}) =>
  getIntegrationSdk().transactions.transition({ id: toUUID(transactionId), transition, params });

/**
 * Sets transaction metadata keys without a transition. Other keys are kept.
 *
 * @param {string|UUID} transactionId
 * @param {Object} metadata
 * @returns {Promise<Object>} The raw SDK response
 */
const updateTransactionMetadata = (transactionId, metadata) =>
  getIntegrationSdk().transactions.updateMetadata({ id: toUUID(transactionId), metadata });

module.exports = {
  isIntegrationApiConfigured,
  showTransaction,
  transitionTransaction,
  updateTransactionMetadata,
  showUser,
  updateUserMetadata,
  updateUserPrivateData,
  updateUserPermissions,
};
