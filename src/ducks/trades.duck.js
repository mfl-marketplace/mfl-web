import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { types as sdkTypes, createImageVariantConfig } from '../util/sdkLoader';
import { storableError } from '../util/errors';
import { isTradeListing, tradeErrorCode } from '../util/trades';
import {
  requestTrade,
  acceptTrade,
  requestTradeChanges,
  updateTradeOffer,
  quoteTradeShipping,
  payTradeShipping,
  syncTradeShipping,
  cancelTrade,
} from '../util/api';
import { addMarketplaceEntities } from './marketplaceData.duck';

/**
 * Trades: the member's own figures for offers, the figures and linked shipment of a trade, and
 * the trade actions. Used by the listing page (request) and the trade page.
 */

const imageParams = {
  'fields.image': ['variants.listing-card', 'variants.listing-card-2x'],
  ...createImageVariantConfig('listing-card', 400, 1),
  ...createImageVariantConfig('listing-card-2x', 800, 1),
};

const { UUID } = sdkTypes;

// The new price comes with trade-price-changed
const toActionError = e => ({ code: tradeErrorCode(e), ...(e?.quote ? { quote: e.quote } : {}) });

// ================ Async thunks ================ //

/**
 * The current user's published trade figures with a figure left to trade.
 *
 * @returns {Array<UUID>} listing ids (ownListing entities)
 */
export const fetchOwnTradeFiguresThunk = createAsyncThunk(
  'trades/fetchOwnFigures',
  async (_, { dispatch, extra: sdk, rejectWithValue }) => {
    try {
      const response = await sdk.ownListings.query({
        states: ['published'],
        include: ['images', 'currentStock'],
        'limit.images': 1,
        perPage: 100,
        ...imageParams,
      });
      dispatch(addMarketplaceEntities(response));
      return tradeableIds(response);
    } catch (e) {
      return rejectWithValue(storableError(e));
    }
  }
);

const tradeableIds = response => {
  const stockById = new Map(
    (response.data.included || [])
      .filter(e => e.type === 'stock')
      .map(stock => [stock.id.uuid, stock.attributes.quantity])
  );
  return response.data.data
    .filter(listing => {
      const stockRef = listing.relationships?.currentStock?.data;
      return isTradeListing(listing) && stockRef && stockById.get(stockRef.id.uuid) > 0;
    })
    .map(listing => listing.id);
};

/**
 * Another member's figures with a figure left to trade, e.g. for the owner asking the requester
 * for a different figure.
 *
 * @param {string} userId
 * @returns {Object} { userId, ids } (listing entities)
 */
export const fetchMemberTradeFiguresThunk = createAsyncThunk(
  'trades/fetchMemberFigures',
  async (userId, { dispatch, extra: sdk, rejectWithValue }) => {
    try {
      const response = await sdk.listings.query({
        authorId: new UUID(userId),
        include: ['images', 'currentStock'],
        'limit.images': 1,
        perPage: 100,
        ...imageParams,
      });
      dispatch(addMarketplaceEntities(response));
      return { userId, ids: tradeableIds(response) };
    } catch (e) {
      return rejectWithValue(storableError(e));
    }
  }
);

/**
 * The offered figure and the linked shipment of a trade, from the trade's metadata.
 *
 * @param {Object} transaction The trade (T1) entity
 * @returns {Object} { tradeId, offeredListingId, shipmentId } (UUIDs or null)
 */
export const fetchTradeDetailsThunk = createAsyncThunk(
  'trades/fetchDetails',
  async (transaction, { dispatch, extra: sdk, rejectWithValue }) => {
    const { offeredListingId, shipmentTransactionId } = transaction.attributes.metadata || {};
    const addEntities = response => {
      dispatch(addMarketplaceEntities(response));
      return response.data.data.id;
    };
    try {
      const [offeredId, shipmentId] = await Promise.all([
        offeredListingId
          ? sdk.listings
              .show({ id: new UUID(offeredListingId), include: ['images'], ...imageParams })
              .then(addEntities)
              // A closed or deleted figure: the trade page shows it without details
              .catch(() => null)
          : null,
        shipmentTransactionId
          ? sdk.transactions
              .show({ id: new UUID(shipmentTransactionId) }, { expand: true })
              .then(addEntities)
          : null,
      ]);
      return { tradeId: transaction.id.uuid, offeredListingId: offeredId, shipmentId };
    } catch (e) {
      return rejectWithValue(storableError(e));
    }
  }
);

// Reloads a trade or shipment after a server action, for the trade page
// Reloads the trade; with its shipment, also the linked shipment, which the server may have moved
// on without touching the trade (e.g. the owner's payment)
const refreshTransaction = (sdk, dispatch, transactionId, { withShipment = false } = {}) =>
  sdk.transactions.show({ id: new UUID(transactionId) }, { expand: true }).then(response => {
    dispatch(addMarketplaceEntities(response));
    return withShipment ? dispatch(fetchTradeDetailsThunk(response.data.data)) : null;
  });

// A trade action on the app's server. With refresh, the trade is reloaded after it ('shipping':
// the trade and its shipment). The email reminder for a refused request or accept
// (trade-email-unverified) is opened by the form that sent it, so it never opens over another page.
const tradeAction = (type, call, { refresh = true } = {}) =>
  createAsyncThunk(type, async (params, { dispatch, extra: sdk, rejectWithValue }) => {
    let result;
    try {
      result = await call(params);
    } catch (e) {
      return rejectWithValue(toActionError(e));
    }
    if (refresh && result?.transactionId) {
      // The action went through: a failed reload only leaves the page as it was
      await refreshTransaction(sdk, dispatch, result.transactionId, {
        withShipment: refresh === 'shipping',
      }).catch(() => null);
    }
    return result;
  });

// { listingId, offeredListingId } => { transactionId }. The listing page opens the new trade.
export const requestTradeThunk = tradeAction('trades/request', requestTrade, { refresh: false });
// transactionId => { transactionId, shipmentTransactionId }
export const acceptTradeThunk = tradeAction('trades/accept', acceptTrade);
// { transactionId, requestedListingId } => { transactionId }
export const requestTradeChangesThunk = tradeAction(
  'trades/requestChanges',
  ({ transactionId, requestedListingId }) =>
    requestTradeChanges(transactionId, { requestedListingId: requestedListingId || null })
);
// { transactionId, offeredListingId } => { transactionId }
export const updateTradeOfferThunk = tradeAction(
  'trades/updateOffer',
  ({ transactionId, offeredListingId }) => updateTradeOffer(transactionId, { offeredListingId })
);

// transactionId (string) => { quote, payBy, customerSessionClientSecret }
export const quoteTradeShippingThunk = tradeAction('trades/quoteShipping', quoteTradeShipping, {
  refresh: false,
});
// { transactionId, confirmationTokenId, expectedTotalCents } => { transactionId, status, ... }.
// The trade reloads once the payment is recorded; while the bank's check is pending, it doesn't.
export const payTradeShippingThunk = createAsyncThunk(
  'trades/payShipping',
  async ({ transactionId, ...body }, { dispatch, extra: sdk, rejectWithValue }) => {
    let result;
    try {
      result = await payTradeShipping(transactionId, body);
    } catch (e) {
      return rejectWithValue(toActionError(e));
    }
    if (result.status !== 'requires_action') {
      await refreshTransaction(sdk, dispatch, result.transactionId, { withShipment: true }).catch(
        () => null
      );
    }
    return result;
  }
);
// { transactionId, paymentIntentId? } => { transactionId, status }
export const syncTradeShippingThunk = tradeAction(
  'trades/syncShipping',
  ({ transactionId, paymentIntentId }) =>
    syncTradeShipping(transactionId, paymentIntentId ? { paymentIntentId } : {}),
  { refresh: 'shipping' }
);
// transactionId (string) => { transactionId }
export const cancelTradeThunk = tradeAction('trades/cancel', cancelTrade, { refresh: 'shipping' });

/**
 * A transition the member runs themselves on the trade or its shipment: decline, withdraw,
 * mark received, report a problem or review.
 *
 * @param {Object} params { transactionId (UUID), transition, params? }
 */
export const transitionTradeThunk = createAsyncThunk(
  'trades/transition',
  async ({ transactionId, transition, params = {} }, { dispatch, extra: sdk, rejectWithValue }) => {
    try {
      const response = await sdk.transactions.transition(
        { id: transactionId, transition, params },
        { expand: true }
      );
      dispatch(addMarketplaceEntities(response));
      return { transactionId: transactionId.uuid, transition };
    } catch (e) {
      return rejectWithValue({ code: 'trade-failed', transition });
    }
  }
);

// ================ Slice ================ //

const ACTIONS = {
  [requestTradeThunk.typePrefix]: 'request',
  [acceptTradeThunk.typePrefix]: 'accept',
  [requestTradeChangesThunk.typePrefix]: 'requestChanges',
  [updateTradeOfferThunk.typePrefix]: 'updateOffer',
  [transitionTradeThunk.typePrefix]: 'transition',
  [quoteTradeShippingThunk.typePrefix]: 'quoteShipping',
  [payTradeShippingThunk.typePrefix]: 'payShipping',
  [syncTradeShippingThunk.typePrefix]: 'syncShipping',
  [cancelTradeThunk.typePrefix]: 'cancel',
};
const actionOf = type => ACTIONS[type.replace(/\/(pending|fulfilled|rejected)$/, '')];

const initialState = {
  ownFigureIds: [],
  fetchOwnFiguresInProgress: false,
  fetchOwnFiguresError: null,
  // By user id: listing ids of another member's tradeable figures
  memberFigureIdsByUserId: {},
  // By trade id: { offeredListingId, shipmentId }
  detailsByTradeId: {},
  fetchDetailsInProgress: false,
  fetchDetailsError: null,
  // The trade action running now ('request', 'accept', ...) and the last one's error
  actionInProgress: null,
  actionError: null,
};

const tradesSlice = createSlice({
  name: 'trades',
  initialState,
  reducers: {
    clearTradeActionError: state => {
      state.actionError = null;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(fetchOwnTradeFiguresThunk.pending, state => {
        state.fetchOwnFiguresInProgress = true;
        state.fetchOwnFiguresError = null;
      })
      .addCase(fetchOwnTradeFiguresThunk.fulfilled, (state, action) => {
        state.fetchOwnFiguresInProgress = false;
        state.ownFigureIds = action.payload;
      })
      .addCase(fetchOwnTradeFiguresThunk.rejected, (state, action) => {
        state.fetchOwnFiguresInProgress = false;
        state.fetchOwnFiguresError = action.payload || null;
      })
      .addCase(fetchMemberTradeFiguresThunk.fulfilled, (state, action) => {
        state.memberFigureIdsByUserId[action.payload.userId] = action.payload.ids;
      })
      .addCase(fetchTradeDetailsThunk.pending, state => {
        state.fetchDetailsInProgress = true;
        state.fetchDetailsError = null;
      })
      .addCase(fetchTradeDetailsThunk.fulfilled, (state, action) => {
        const { tradeId, ...details } = action.payload;
        state.fetchDetailsInProgress = false;
        state.detailsByTradeId[tradeId] = details;
      })
      .addCase(fetchTradeDetailsThunk.rejected, (state, action) => {
        state.fetchDetailsInProgress = false;
        state.fetchDetailsError = action.payload || null;
      })
      .addMatcher(
        action => !!actionOf(action.type) && action.type.endsWith('/pending'),
        (state, action) => {
          state.actionInProgress = actionOf(action.type);
          state.actionError = null;
        }
      )
      .addMatcher(
        action => !!actionOf(action.type) && action.type.endsWith('/fulfilled'),
        state => {
          state.actionInProgress = null;
        }
      )
      .addMatcher(
        action => !!actionOf(action.type) && action.type.endsWith('/rejected'),
        (state, action) => {
          state.actionInProgress = null;
          state.actionError = { action: actionOf(action.type), ...(action.payload || {}) };
        }
      );
  },
});

export const { clearTradeActionError } = tradesSlice.actions;

export default tradesSlice.reducer;
