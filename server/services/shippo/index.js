const { Shippo } = require('shippo');

/**
 * Shippo: address checks, shipping rates, labels and tracking. Domain services call these functions
 * instead of the Shippo SDK. Never send Shippo's errors to the browser.
 *
 * Env:
 * - SHIPPO_API_KEY_HEADER: the API token (shippo_test_... on dev). The SDK adds "ShippoToken ".
 * - SHIPPO_API_VERSION: optional, defaults to 2018-02-08 (the version the SDK is built for).
 *
 * Everything goes through the official SDK, except the address check: Shippo's newer Address
 * Validation API (v2) isn't in the SDK yet, so it's called over HTTPS.
 */

const API_URL = 'https://api.goshippo.com';
const DEFAULT_API_VERSION = '2018-02-08';
const REQUEST_TIMEOUT_MS = 20000;

let shippoClient = null;

const isShippoConfigured = () => !!process.env.SHIPPO_API_KEY_HEADER;

const getToken = () => {
  const { SHIPPO_API_KEY_HEADER } = process.env;
  if (!SHIPPO_API_KEY_HEADER) {
    throw new Error('SHIPPO_API_KEY_HEADER is not set.');
  }
  return SHIPPO_API_KEY_HEADER;
};

const getShippo = () => {
  if (!shippoClient) {
    shippoClient = new Shippo({
      apiKeyHeader: getToken(),
      shippoApiVersion: process.env.SHIPPO_API_VERSION || DEFAULT_API_VERSION,
      timeoutMs: REQUEST_TIMEOUT_MS,
    });
  }
  return shippoClient;
};

const authorizationHeader = () => {
  const token = getToken();
  return token.startsWith('ShippoToken ') ? token : `ShippoToken ${token}`;
};

/**
 * Checks an address with Shippo's Address Validation API (v2).
 *
 * @param {Object} address
 * @param {string} [address.name]
 * @param {string} address.street1
 * @param {string} [address.street2]
 * @param {string} [address.city]
 * @param {string} [address.state]
 * @param {string} [address.zip]
 * @param {string} address.country ISO 3166-1 alpha-2 code
 * @returns {Promise<Object>} Shippo's response (snake_case): { original_address,
 *   recommended_address?, analysis: { validation_result: { value, reasons }, address_type } }
 */
const validateAddress = async ({ name, street1, street2, city, state, zip, country }) => {
  const params = new URLSearchParams();
  const add = (key, value) => (value ? params.set(key, value) : null);
  add('name', name);
  add('address_line_1', street1);
  add('address_line_2', street2);
  add('city_locality', city);
  add('state_province', state);
  add('postal_code', zip);
  add('country_code', country);

  const response = await fetch(`${API_URL}/v2/addresses/validate?${params}`, {
    headers: { Authorization: authorizationHeader(), Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    const error = new Error(`Shippo address validation failed with HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
};

/**
 * Creates a shipment and returns it with its rates (synchronously, async: false).
 *
 * @param {Object} params
 * @param {Object} params.addressFrom Shippo address
 * @param {Object} params.addressTo Shippo address
 * @param {Object} params.parcel Shippo parcel
 * @param {string} [params.metadata] Up to 100 characters
 * @returns {Promise<Object>} Shipment, with `rates`
 */
const createShipment = ({ addressFrom, addressTo, parcel, metadata }) =>
  getShippo().shipments.create({
    addressFrom,
    addressTo,
    parcels: [parcel],
    async: false,
    ...(metadata ? { metadata } : {}),
  });

/**
 * @param {string} rateId
 * @returns {Promise<Object>} The rate
 */
const getRate = rateId => getShippo().rates.get(rateId);

/**
 * Buys a label for a rate. Shippo only sells labels for rates less than 7 days old. Check the
 * returned transaction's `status`: only SUCCESS has a label.
 *
 * @param {Object} params
 * @param {string} params.rateId
 * @param {string} params.metadata Up to 100 characters, e.g. the Sharetribe transaction id
 * @param {string} [params.labelFileType] Defaults to PDF_4x6
 * @returns {Promise<Object>} Shippo transaction (the label)
 */
const buyLabel = ({ rateId, metadata, labelFileType = 'PDF_4x6' }) =>
  getShippo().transactions.create({ rate: rateId, labelFileType, metadata, async: false });

/**
 * A label (Shippo transaction). Its `labelUrl` expires, so read the label again whenever the
 * member opens it.
 *
 * @param {string} shippoTransactionId
 * @returns {Promise<Object>}
 */
const getLabel = shippoTransactionId => getShippo().transactions.get(shippoTransactionId);

/**
 * Requests a refund for an unused label. Shippo processes it within 14 business days, and only
 * within 90 days of buying the label.
 *
 * @param {string} shippoTransactionId
 * @returns {Promise<Object>} The refund
 */
const refundLabel = shippoTransactionId =>
  getShippo().refunds.create({ transaction: shippoTransactionId, async: false });

/**
 * The latest tracking status and history of a parcel.
 *
 * @param {string} carrier Carrier token, e.g. 'usps' ('shippo' in test mode)
 * @param {string} trackingNumber
 * @returns {Promise<Object>} Track
 */
const getTrack = (carrier, trackingNumber) =>
  getShippo().trackingStatus.get(trackingNumber, carrier);

module.exports = {
  isShippoConfigured,
  validateAddress,
  createShipment,
  getRate,
  buyLabel,
  getLabel,
  refundLabel,
  getTrack,
};
