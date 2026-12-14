/**
 * MiniFigLand trades on the client. A trade is two linked transactions:
 * - the trade (T1, process 'trade') on the owner's figure: the requester is the customer;
 * - the shipment (T2, process 'trade-shipment') on the requester's figure: the owner is the
 *   customer. The server starts it when the owner accepts.
 * In each, the customer pays for the parcel coming to them and the provider ships it.
 *
 * Note: keep in sync with server/services/trades/processes.js
 */
import { TRADE_PROCESS_NAME } from '../transactions/transaction';
import { getStateAfterTransition as getShipmentStateAfter } from '../transactions/transactionProcessTradeShipment';
import { graph as tradeGraph } from '../transactions/transactionProcessTrade';

// Console listing types traded with the trade process (Console only offers the default processes,
// so src/config/listing/listing.js moves these to it).
export const TRADE_LISTING_TYPES = ['minifigure'];
export const TRADE_PROCESS_ALIAS = `${TRADE_PROCESS_NAME}/release-1`;

// Error codes from server/services/trades/errors.js
export const TRADE_NOT_MEMBER = 'trade-not-member';
export const TRADE_ALLOWANCE_USED = 'trade-allowance-used';
export const TRADE_ADDRESS_MISSING = 'trade-address-missing';
export const TRADE_EMAIL_UNVERIFIED = 'trade-email-unverified';
export const TRADE_LISTING_UNAVAILABLE = 'trade-listing-unavailable';
export const TRADE_OWN_LISTING = 'trade-own-listing';
export const TRADE_OFFER_INVALID = 'trade-offer-invalid';
export const TRADE_REQUESTED_FIGURE_INVALID = 'trade-requested-figure-invalid';
export const TRADE_FIGURE_RESERVED = 'trade-figure-reserved';
export const TRADE_WRONG_STATE = 'trade-wrong-state';

/**
 * @param {Object} [listing] Listing entity
 * @returns {boolean}
 */
export const isTradeListing = listing =>
  TRADE_LISTING_TYPES.includes(listing?.attributes?.publicData?.listingType);

/**
 * @param {string} [listingType]
 * @returns {boolean}
 */
export const isTradeListingType = listingType => TRADE_LISTING_TYPES.includes(listingType);

const stateAfterTradeTransition = lastTransition => {
  const found = Object.values(tradeGraph.states).find(state => state.on?.[lastTransition]);
  return found ? found.on[lastTransition] : null;
};

/**
 * The state of a trade or shipment transaction, from its last transition. The trade's 'accepted'
 * is 'awaiting-payment' here, like the shipment's, since both wait for a shipping payment.
 *
 * @param {Object} [transaction]
 * @returns {string|null} e.g. 'requested', 'awaiting-payment', 'label-ready'
 */
export const getTradeState = transaction => {
  const lastTransition = transaction?.attributes?.lastTransition;
  const state =
    transaction?.attributes?.processName === TRADE_PROCESS_NAME
      ? stateAfterTradeTransition(lastTransition)
      : getShipmentStateAfter(lastTransition);
  return state === 'accepted' ? 'awaiting-payment' : state;
};

/**
 * Error code from a failed trade request, e.g. 'trade-not-member'.
 *
 * @param {Object} [error] Error from src/util/api.js
 * @returns {string}
 */
export const tradeErrorCode = error =>
  typeof error?.code === 'string' && error.code.startsWith('trade-') ? error.code : 'trade-failed';
