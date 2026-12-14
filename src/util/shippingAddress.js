/**
 * Members' shipping addresses (US only), checked with Shippo and saved to profile.privateData:
 * - ship to (shipToAddress): where parcels come to the member;
 * - ship from (shipFromAddress): where they send parcels from, also the return address on their
 *   labels. Without one, they send from their ship-to address.
 * Both are frozen into a trade when the member pays for its shipping.
 *
 * Note: keep the fields in sync with server/services/shipping/address.js
 */

export const US_COUNTRY = 'US';

// The fields the member fills in. phone and street2 are optional.
export const ADDRESS_FIELDS = ['name', 'phone', 'street1', 'street2', 'city', 'state', 'zip'];

// Error codes from server/services/shipping/errors.js
export const SHIPPING_NOT_CONFIGURED = 'shipping-not-configured';
export const ADDRESS_INCOMPLETE = 'shipping-address-incomplete';
export const ADDRESS_NOT_VERIFIED = 'shipping-address-not-verified';
export const ADDRESS_CHECK_LIMIT = 'shipping-address-check-limit';

export const SHIP_TO = 'shipTo';
export const SHIP_FROM = 'shipFrom';
const PRIVATE_DATA_KEYS = { [SHIP_TO]: 'shipToAddress', [SHIP_FROM]: 'shipFromAddress' };

const readSavedAddress = (user, kind) => {
  const address = user?.attributes?.profile?.privateData?.[PRIVATE_DATA_KEYS[kind]];
  return address?.street1 && address?.zip ? address : null;
};

/**
 * Where the member receives parcels.
 *
 * @param {Object} [user] currentUser entity
 * @returns {Object|null}
 */
export const getShipToAddress = user => readSavedAddress(user, SHIP_TO);

/**
 * The member's separate ship-from address, or null when they send from their ship-to address.
 *
 * @param {Object} [user] currentUser entity
 * @returns {Object|null}
 */
export const getOwnShipFromAddress = user => readSavedAddress(user, SHIP_FROM);

/**
 * Where the member sends parcels from.
 *
 * @param {Object} [user] currentUser entity
 * @returns {Object|null}
 */
export const getShipFromAddress = user => getOwnShipFromAddress(user) || getShipToAddress(user);

/**
 * Form values for an address: only the fields the member fills in.
 *
 * @param {Object} [address]
 * @returns {Object}
 */
export const toAddressFormValues = address =>
  ADDRESS_FIELDS.reduce((values, key) => ({ ...values, [key]: address?.[key] || '' }), {});

/**
 * The address as display lines, e.g. ['215 Clayton St, Apt 4', 'San Francisco, CA 94117'].
 *
 * @param {Object} [address]
 * @returns {Array<string>}
 */
export const formatAddressLines = address => {
  if (!address) {
    return [];
  }
  const { street1, street2, city, state, zip } = address;
  const street = [street1, street2].filter(Boolean).join(', ');
  const place = [city, [state, zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [street, place].filter(Boolean);
};
