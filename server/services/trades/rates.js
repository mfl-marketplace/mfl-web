const crypto = require('crypto');
const shippo = require('../shippo');
const { toShippoAddress } = require('../shipping');
const settings = require('./shippingSettings');
const errors = require('./errors');

const { TradeError } = errors;

/**
 * @param {string|number} amount Shippo amount in dollars, e.g. "6.29"
 * @returns {number} Cents, e.g. 629
 */
const toCents = amount => Math.round(Number(amount) * 100);

const cheapest = rates =>
  rates.reduce(
    (best, rate) => (!best || toCents(rate.amount) < toCents(best.amount) ? rate : best),
    null
  );

/**
 * The rate to buy: the cheapest rate of the first preferred service on offer, or else the
 * cheapest rate. Only USD rates count.
 *
 * @param {Array<Object>} rates Shippo rates
 * @param {Array<string>} [serviceLevels] Service level tokens, most preferred first
 * @returns {Object|null} The rate
 */
const pickRate = (rates, serviceLevels = settings.SERVICE_LEVELS) => {
  const usable = (rates || []).filter(
    rate => rate?.objectId && rate.currency === 'USD' && Number.isFinite(Number(rate.amount))
  );
  for (const token of serviceLevels.filter(Boolean)) {
    const offered = usable.filter(rate => rate.servicelevel?.token === token);
    if (offered.length > 0) {
      return cheapest(offered);
    }
  }
  return cheapest(usable);
};

const ADDRESS_KEY_FIELDS = ['name', 'street1', 'street2', 'city', 'state', 'zip', 'country'];

/**
 * A short fingerprint of an address. Stripe and transaction metadata keep this instead of the
 * address, to tell later whether a rate was for the same addresses.
 *
 * @param {Object} address Saved address
 * @returns {string}
 */
const addressKey = address => {
  const normalized = ADDRESS_KEY_FIELDS.map(field =>
    String(address?.[field] || '')
      .trim()
      .toLowerCase()
  ).join('|');
  return crypto
    .createHash('sha256')
    .update(normalized)
    .digest('hex')
    .slice(0, 16);
};

/**
 * Rates one parcel with Shippo and prices it for the member: the rate plus the markup.
 *
 * @param {Object} params
 * @param {Object} params.origin Saved address of the sender
 * @param {Object} params.destination Saved address of the receiver
 * @param {string} params.reference Shippo metadata, up to 100 characters
 * @param {string} [params.preferredService] Service level token to buy if it's on offer
 * @returns {Promise<Object>} The quote
 * @throws {TradeError} NO_SHIPPING_RATE
 */
const quoteParcel = async ({ origin, destination, reference, preferredService }) => {
  const shipment = await shippo.createShipment({
    addressFrom: toShippoAddress(origin),
    addressTo: toShippoAddress(destination),
    parcel: settings.PARCEL,
    metadata: reference,
  });
  const serviceLevels = preferredService
    ? [preferredService, ...settings.SERVICE_LEVELS]
    : settings.SERVICE_LEVELS;
  const rate = pickRate(shipment.rates, serviceLevels);
  if (!rate) {
    throw new TradeError(errors.NO_SHIPPING_RATE, 409);
  }
  const rateCents = toCents(rate.amount);
  const markupCents = settings.markupCents();
  return {
    rateId: rate.objectId,
    shipmentId: shipment.objectId,
    carrier: rate.provider,
    service: rate.servicelevel?.token || null,
    serviceName: rate.servicelevel?.name || null,
    estimatedDays: rate.estimatedDays ?? null,
    rateCents,
    markupCents,
    totalCents: rateCents + markupCents,
    currency: settings.CURRENCY,
    originKey: addressKey(origin),
    destinationKey: addressKey(destination),
  };
};

/**
 * What the member sees of a quote.
 *
 * @param {Object} quote From quoteParcel
 * @returns {Object}
 */
const toPublicQuote = quote => ({
  totalCents: quote.totalCents,
  rateCents: quote.rateCents,
  markupCents: quote.markupCents,
  currency: quote.currency,
  carrier: quote.carrier,
  serviceName: quote.serviceName,
  estimatedDays: quote.estimatedDays,
});

module.exports = { toCents, pickRate, addressKey, quoteParcel, toPublicQuote };
