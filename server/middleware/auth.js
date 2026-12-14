const { getSdk, handleError } = require('../api-util/sdk');

/**
 * Authenticates the user of the request with the session cookie and returns the current user.
 *
 * @param {Object} req Express request
 * @param {Object} res Express response (a refreshed token is saved to the cookie)
 * @returns {Promise<Object>} The Marketplace API current user, with email and profile metadata
 * @throws {Error} 401 when there is no logged-in user
 */
const authenticateUser = async (req, res) => {
  const response = await getSdk(req, res).currentUser.show();
  const currentUser = response?.data?.data;

  if (!currentUser) {
    const error = new Error('Unauthorized');
    error.status = 401;
    error.statusText = 'Unauthorized';
    error.data = {};
    throw error;
  }
  return currentUser;
};

/**
 * Lets only logged-in users through, and adds them to the request:
 * `req.currentUser` (the Marketplace API current user) and `req.tokenUserId`.
 */
const auth = async (req, res, next) => {
  try {
    const currentUser = await authenticateUser(req, res);
    req.currentUser = currentUser;
    req.tokenUserId = currentUser.id.uuid;
    next();
  } catch (error) {
    // A logged-out visitor is not an error worth logging
    const isLoggedOut = error?.status === 401 || error?.status === 403;
    handleError(res, error, { skipErrorLogging: isLoggedOut });
  }
};

module.exports = auth;
module.exports.authenticateUser = authenticateUser;
