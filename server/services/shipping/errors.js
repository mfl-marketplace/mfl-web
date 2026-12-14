/**
 * Errors the shipping endpoints send to the browser as { code, ...details } with the given HTTP
 * status. Anything else is logged and answered with a generic 500.
 */
class ShippingError extends Error {
  /**
   * @param {string} code One of the codes below
   * @param {number} status HTTP status
   * @param {Object} [details] Extra fields for the browser
   */
  constructor(code, status, details = {}) {
    super(code);
    this.name = 'ShippingError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// Shippo or the Integration API credentials are not set on the server.
const NOT_CONFIGURED = 'shipping-not-configured';
// A required address field is missing or malformed (e.g. a ZIP code that isn't 5 digits).
const INCOMPLETE_ADDRESS = 'shipping-address-incomplete';
// The address kind is neither shipTo nor shipFrom.
const INVALID_ADDRESS_KIND = 'shipping-address-kind-invalid';
// Shippo couldn't confirm the address. Details: { reasons, suggestion, canConfirm }.
const ADDRESS_NOT_VERIFIED = 'shipping-address-not-verified';
// The member has checked too many addresses in the last hour.
const ADDRESS_CHECK_LIMIT = 'shipping-address-check-limit';

module.exports = {
  ShippingError,
  NOT_CONFIGURED,
  INCOMPLETE_ADDRESS,
  INVALID_ADDRESS_KIND,
  ADDRESS_NOT_VERIFIED,
  ADDRESS_CHECK_LIMIT,
};
