const { jsonEndpoint } = require('../../api-util/jsonEndpoint');
const {
  saveShippingAddress,
  useShipToForShipFrom,
  ShippingError,
  INCOMPLETE_ADDRESS,
  SHIP_FROM,
} = require('../../services/shipping');

// POST /api/shipping-address { kind: 'shipTo'|'shipFrom', address, confirmed? }: checks the address
// with Shippo and saves it to the current user's profile. Answers { kind, address }, or 422
// { code, reasons, suggestion, canConfirm } when Shippo can't confirm it.
// POST { kind: 'shipFrom', sameAsShipTo: true } removes the separate ship-from address.
module.exports = jsonEndpoint(
  {
    name: 'shipping-address-save',
    isDomainError: e => e instanceof ShippingError,
    fallbackCode: 'shipping-failed',
  },
  ({ req, currentUser }) => {
    const { kind, address, confirmed, sameAsShipTo } = req.body || {};
    const userId = currentUser.id.uuid;
    if (kind === SHIP_FROM && sameAsShipTo === true) {
      return useShipToForShipFrom({ userId });
    }
    if (!address || typeof address !== 'object') {
      throw new ShippingError(INCOMPLETE_ADDRESS, 400);
    }
    return saveShippingAddress({ userId, kind, input: address, confirmed: confirmed === true });
  }
);
