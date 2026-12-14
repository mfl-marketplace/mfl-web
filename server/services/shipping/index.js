/**
 * MiniFigLand shipping: members' addresses, checked with Shippo. Trade shipping (rates, payments,
 * labels, tracking) lives in ../trades and uses these helpers.
 *
 *   address.js      - address fields, reading Shippo's check, saved and Shippo shapes
 *   checkLimiter.js - per-member limit on address checks
 */
const shippo = require('../shippo');
const sharetribe = require('../sharetribe');
const address = require('./address');
const { createCheckLimiter } = require('./checkLimiter');
const errors = require('./errors');

const { ShippingError } = errors;

const ADDRESS_CHECKS_PER_HOUR = 10;
const addressChecks = createCheckLimiter({
  limit: ADDRESS_CHECKS_PER_HOUR,
  windowMs: 60 * 60 * 1000,
});

const isConfigured = () => shippo.isShippoConfigured() && sharetribe.isIntegrationApiConfigured();

/**
 * Checks one of the member's addresses with Shippo and saves it to their profile's private data,
 * which only they and the marketplace can read.
 *
 * Shippo's corrected version is saved when it confirms the address. When it can't, nothing is
 * saved and the member gets Shippo's reasons and suggestion. If Shippo found the street but not
 * every part (e.g. no apartment number), the member may send it again with `confirmed: true` to
 * keep it as entered.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {'shipTo'|'shipFrom'} params.kind Which address
 * @param {Object} params.input The address the member entered
 * @param {boolean} [params.confirmed] The member keeps the address as entered
 * @returns {Promise<Object>} { kind, address }
 * @throws {ShippingError} NOT_CONFIGURED, INVALID_ADDRESS_KIND, INCOMPLETE_ADDRESS,
 *   ADDRESS_CHECK_LIMIT or ADDRESS_NOT_VERIFIED (with { reasons, suggestion, canConfirm })
 */
const saveShippingAddress = async ({ userId, kind, input, confirmed = false }) => {
  if (!isConfigured()) {
    throw new ShippingError(errors.NOT_CONFIGURED, 503);
  }
  if (!address.ADDRESS_KINDS.includes(kind)) {
    throw new ShippingError(errors.INVALID_ADDRESS_KIND, 400);
  }
  const entered = address.pickAddressInput(input);
  // The phone is required from now on, but addresses saved without one still count
  if (!address.isCompleteAddress(entered) || !address.hasPhone(entered)) {
    throw new ShippingError(errors.INCOMPLETE_ADDRESS, 400);
  }
  if (!addressChecks.tryCheck(userId)) {
    throw new ShippingError(errors.ADDRESS_CHECK_LIMIT, 429);
  }

  const check = address.readAddressCheck(await shippo.validateAddress(entered), entered);

  let saved;
  if (check.isValid) {
    saved = address.toSavedAddress(check.suggestion || entered, {
      addressType: check.addressType,
      verifiedBy: 'shippo',
    });
  } else if (confirmed && check.canConfirm) {
    saved = address.toSavedAddress(entered, {
      addressType: check.addressType,
      verifiedBy: 'member',
    });
  } else {
    throw new ShippingError(errors.ADDRESS_NOT_VERIFIED, 422, {
      reasons: check.reasons,
      suggestion: check.suggestion,
      canConfirm: check.canConfirm,
    });
  }

  await sharetribe.updateUserPrivateData(userId, { [address.PRIVATE_DATA_KEYS[kind]]: saved });
  return { kind, address: saved };
};

/**
 * The member sends from their ship-to address again: removes their separate ship-from address.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @returns {Promise<Object>} { kind: 'shipFrom', address: null }
 */
const useShipToForShipFrom = async ({ userId }) => {
  if (!sharetribe.isIntegrationApiConfigured()) {
    throw new ShippingError(errors.NOT_CONFIGURED, 503);
  }
  // A null value removes the key from private data
  await sharetribe.updateUserPrivateData(userId, {
    [address.PRIVATE_DATA_KEYS[address.SHIP_FROM]]: null,
  });
  return { kind: address.SHIP_FROM, address: null };
};

module.exports = {
  isConfigured,
  saveShippingAddress,
  useShipToForShipFrom,
  getShipToAddress: address.getShipToAddress,
  getShipFromAddress: address.getShipFromAddress,
  toShippoAddress: address.toShippoAddress,
  SHIP_TO: address.SHIP_TO,
  SHIP_FROM: address.SHIP_FROM,
  ...errors,
};
