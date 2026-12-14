/**
 * Shipping addresses. Trades ship within the US, so addresses are US only.
 *
 * Saved shape (profile.privateData.shippingAddress, frozen into trades when a member pays):
 * { name, phone, street1, street2, city, state, zip, country: 'US', isResidential,
 *   verifiedBy: 'shippo' | 'member', verifiedAt }
 *
 * Note: keep the fields in sync with src/util/shippingAddress.js
 */

const US = 'US';
const MAX_FIELD_LENGTH = 100;
const US_STATE = /^[A-Z]{2}$/;
const US_ZIP = /^\d{5}(-\d{4})?$/;

// Shippo found the building but not the apartment or suite. A member whose address really has no
// unit number may confirm it as entered.
const CONFIRMABLE_ERROR_CODES = ['address_confirmed_missing_secondary'];

const clean = value =>
  typeof value === 'string'
    ? value
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, MAX_FIELD_LENGTH)
    : '';

/**
 * The address fields the member entered, trimmed. Unknown fields are dropped.
 *
 * @param {Object} input
 * @returns {Object} { name, phone, street1, street2, city, state, zip, country }
 */
const pickAddressInput = input => ({
  name: clean(input?.name),
  phone: clean(input?.phone),
  street1: clean(input?.street1),
  street2: clean(input?.street2),
  city: clean(input?.city),
  state: clean(input?.state).toUpperCase(),
  zip: clean(input?.zip),
  country: US,
});

/**
 * @param {Object} [address]
 * @returns {boolean} true when it has a name, street, city, a 2-letter state and a US ZIP code
 */
const isCompleteAddress = address =>
  !!(
    address?.name &&
    address?.street1 &&
    address?.city &&
    US_STATE.test(address?.state || '') &&
    US_ZIP.test(address?.zip || '')
  );

/**
 * @param {Object} [address]
 * @returns {boolean} true when it has a US phone number: 10 digits, or 11 starting with 1.
 *   USPS needs the sender's phone on labels.
 */
const hasPhone = address => {
  const digits = (address?.phone || '').replace(/\D/g, '');
  return digits.length === 10 || (digits.length === 11 && digits.startsWith('1'));
};

const lower = value => (value || '').toLowerCase();

const isSameAddress = (a, b) =>
  ['street1', 'street2', 'city', 'state', 'zip'].every(key => lower(a[key]) === lower(b[key]));

const fromRecommendedAddress = (recommended, input) => ({
  ...input,
  street1: recommended.address_line_1 || input.street1,
  street2: recommended.address_line_2 || '',
  city: recommended.city_locality || input.city,
  state: (recommended.state_province || input.state).toUpperCase(),
  zip: recommended.postal_code || input.zip,
});

/**
 * Reads the answer of Shippo's address check (Address Validation API v2).
 *
 * @param {Object} response Shippo's response
 * @param {Object} input The address that was checked (from pickAddressInput)
 * @returns {Object} {
 *   isValid: Shippo confirmed the address,
 *   canConfirm: the member may keep the address as entered (Shippo found the street but couldn't
 *     confirm every part),
 *   reasons: Shippo's explanations,
 *   suggestion: Shippo's corrected address, null when there's none or it's the same,
 *   addressType: 'residential', 'commercial', 'po_box', 'military' or 'unknown'
 * }
 */
const readAddressCheck = (response, input) => {
  const analysis = response?.analysis || {};
  const value = analysis.validation_result?.value;
  const reasons = analysis.validation_result?.reasons || [];
  const errors = reasons.filter(reason => reason.type === 'error');
  const recommended = response?.recommended_address;
  const suggestion = recommended ? fromRecommendedAddress(recommended, input) : null;
  // Shippo only tidied the address up (e.g. "washington" => "Washington", ZIP+4 added) and is
  // sure of its version: save that without asking the member.
  const isConfidentCorrection =
    value === 'partially_valid' &&
    errors.length === 0 &&
    recommended?.confidence_result?.score === 'high';

  return {
    isValid: value === 'valid' || isConfidentCorrection,
    canConfirm:
      value === 'partially_valid' ||
      (errors.length > 0 && errors.every(reason => CONFIRMABLE_ERROR_CODES.includes(reason.code))),
    reasons: reasons.map(reason => reason.description).filter(Boolean),
    suggestion: suggestion && !isSameAddress(suggestion, input) ? suggestion : null,
    addressType: analysis.address_type || 'unknown',
  };
};

const isResidentialType = addressType =>
  addressType === 'residential' ? true : addressType === 'commercial' ? false : null;

/**
 * The address to save to the member's profile.
 *
 * @param {Object} address From pickAddressInput, or Shippo's corrected version of it
 * @param {Object} check
 * @param {string} check.addressType From readAddressCheck
 * @param {string} check.verifiedBy 'shippo', or 'member' when they confirmed it as entered
 * @param {Date} [now]
 * @returns {Object}
 */
const toSavedAddress = (address, { addressType, verifiedBy }, now = new Date()) => ({
  name: address.name,
  phone: address.phone,
  street1: address.street1,
  street2: address.street2,
  city: address.city,
  state: address.state,
  zip: address.zip,
  country: US,
  isResidential: isResidentialType(addressType),
  verifiedBy,
  verifiedAt: now.toISOString(),
});

/**
 * The member's saved address.
 *
 * @param {Object} user A Sharetribe user or current user, with private data
 * @returns {Object|null}
 */
// Each member has a ship-to address (where parcels come to them) and may have a separate ship-from
// address (where they send parcels from, also the return address on their labels). Without one,
// they send from their ship-to address. Both live in profile.privateData under these keys.
const SHIP_TO = 'shipTo';
const SHIP_FROM = 'shipFrom';
const ADDRESS_KINDS = [SHIP_TO, SHIP_FROM];
const PRIVATE_DATA_KEYS = { [SHIP_TO]: 'shipToAddress', [SHIP_FROM]: 'shipFromAddress' };

const readSavedAddress = (user, kind) => {
  const address = user?.attributes?.profile?.privateData?.[PRIVATE_DATA_KEYS[kind]];
  return isCompleteAddress(address) ? address : null;
};

/**
 * Where the member receives parcels.
 *
 * @param {Object} user User entity with profile.privateData (own user or Integration API)
 * @returns {Object|null}
 */
const getShipToAddress = user => readSavedAddress(user, SHIP_TO);

/**
 * Where the member sends parcels from: their ship-from address, or else their ship-to address.
 *
 * @param {Object} user User entity with profile.privateData (own user or Integration API)
 * @returns {Object|null}
 */
const getShipFromAddress = user => readSavedAddress(user, SHIP_FROM) || getShipToAddress(user);

/**
 * A saved address as a Shippo address object, for shipments and labels.
 *
 * @param {Object} address Saved address, with the member's `email` added for labels (USPS needs
 *   the sender's email and phone)
 * @returns {Object}
 */
const toShippoAddress = address => ({
  name: address.name,
  street1: address.street1,
  ...(address.street2 ? { street2: address.street2 } : {}),
  city: address.city,
  state: address.state,
  zip: address.zip,
  country: address.country || US,
  ...(address.phone ? { phone: address.phone } : {}),
  ...(address.email ? { email: address.email } : {}),
  ...(typeof address.isResidential === 'boolean' ? { isResidential: address.isResidential } : {}),
});

module.exports = {
  pickAddressInput,
  isCompleteAddress,
  hasPhone,
  readAddressCheck,
  toSavedAddress,
  getShipToAddress,
  getShipFromAddress,
  toShippoAddress,
  SHIP_TO,
  SHIP_FROM,
  ADDRESS_KINDS,
  PRIVATE_DATA_KEYS,
};
