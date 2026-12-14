const { getShipToAddress, getShipFromAddress } = require('../shipping');

/**
 * A saved address with its member's contact details for the carrier: USPS needs the sender's
 * email and phone to make a label. An address saved before the phone was required takes the
 * member's current one.
 *
 * @param {Object} address Saved address (from a profile, or frozen into a trade)
 * @param {Object} user The address's member, with email and private data (own user or
 *   Integration API)
 * @returns {Object} The address with `email` and `phone`
 */
const withContact = (address, user) => {
  const phone =
    address.phone || getShipFromAddress(user)?.phone || getShipToAddress(user)?.phone || '';
  const email = user?.attributes?.email;
  return { ...address, phone, ...(email ? { email } : {}) };
};

module.exports = { withContact };
