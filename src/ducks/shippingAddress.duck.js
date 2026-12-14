import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import { saveShippingAddress } from '../util/api';
import { SHIP_TO, SHIP_FROM } from '../util/shippingAddress';
import { fetchCurrentUser } from './user.duck';

/**
 * Saving the current user's ship-to and ship-from addresses. Shared by the Shipping addresses page
 * and the trade page, which both use ShippingAddressForm.
 */

const toStorableError = e => ({
  code: e?.code || 'shipping-failed',
  reasons: Array.isArray(e?.reasons) ? e.reasons : [],
  suggestion: e?.suggestion || null,
  canConfirm: !!e?.canConfirm,
});

// ================ Async thunks ================ //

/**
 * Checks the address with Shippo and saves it, or with sameAsShipTo removes the separate ship-from
 * address. Then reloads the current user, whose private data now has the change.
 *
 * @param {Object} params
 * @param {'shipTo'|'shipFrom'} params.kind
 * @param {Object} [params.address]
 * @param {boolean} [params.confirmed] Keep the address as entered when Shippo can't confirm every
 *   part of it
 * @param {boolean} [params.sameAsShipTo] Ship from the ship-to address (kind 'shipFrom' only)
 * @returns {Object} { kind, address }
 */
export const saveShippingAddressThunk = createAsyncThunk(
  'shippingAddress/save',
  async ({ kind, address, confirmed = false, sameAsShipTo = false }, thunkAPI) => {
    const { dispatch, rejectWithValue } = thunkAPI;
    try {
      const body = sameAsShipTo ? { kind, sameAsShipTo } : { kind, address, confirmed };
      const result = await saveShippingAddress(body);
      await dispatch(fetchCurrentUser({ enforce: true })).catch(() => null);
      return result;
    } catch (e) {
      return rejectWithValue(toStorableError(e));
    }
  }
);

// ================ Slice ================ //

// Per address kind. saveCount increases with every save, so a form can tell its own save worked.
const initialKindState = { inProgress: false, error: null, saveCount: 0 };
const initialState = { [SHIP_TO]: initialKindState, [SHIP_FROM]: initialKindState };

const shippingAddressSlice = createSlice({
  name: 'shippingAddress',
  initialState,
  reducers: {
    // Clears errors; keeps the save counts
    clearShippingAddressState: state => {
      [SHIP_TO, SHIP_FROM].forEach(kind => {
        state[kind].inProgress = false;
        state[kind].error = null;
      });
    },
  },
  extraReducers: builder => {
    builder
      .addCase(saveShippingAddressThunk.pending, (state, action) => {
        const kindState = state[action.meta.arg.kind];
        kindState.inProgress = true;
        kindState.error = null;
      })
      .addCase(saveShippingAddressThunk.fulfilled, (state, action) => {
        const kindState = state[action.meta.arg.kind];
        kindState.inProgress = false;
        kindState.saveCount += 1;
      })
      .addCase(saveShippingAddressThunk.rejected, (state, action) => {
        const kindState = state[action.meta.arg.kind];
        kindState.inProgress = false;
        kindState.error = action.payload || { code: 'shipping-failed' };
      });
  },
});

export const { clearShippingAddressState } = shippingAddressSlice.actions;

export default shippingAddressSlice.reducer;
