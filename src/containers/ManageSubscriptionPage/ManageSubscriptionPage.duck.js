import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import {
  fetchMembership,
  syncMembership,
  createMembershipCheckout,
  createMembershipBillingPortal,
} from '../../util/api';
import { fetchCurrentUser } from '../../ducks/user.duck';

// Error codes the server sends (server/services/membership/errors.js)
export const MEMBERSHIP_NOT_CONFIGURED = 'membership-not-configured';
export const MEMBERSHIP_EXISTS = 'membership-exists';
const NO_BILLING_ACCOUNT = 'membership-no-billing-account';

const toStorableError = e => ({ code: e?.code || 'membership-failed' });

/**
 * Where Stripe sent the user back from, read from the return URL's query string
 * (see server/services/membership/checkout.js and portal.js).
 *
 * @param {string} search location.search
 * @returns {Object|null} { type: 'checkout', sessionId } | { type: 'checkout-cancelled' } |
 *   { type: 'portal' } | null
 */
export const getStripeReturn = search => {
  const params = new URLSearchParams(search || '');
  const sessionId = params.get('session_id');
  if (params.get('checkout') === 'success' && sessionId) {
    return { type: 'checkout', sessionId };
  }
  if (params.get('checkout') === 'cancelled') {
    return { type: 'checkout-cancelled' };
  }
  if (params.get('portal') === 'return') {
    return { type: 'portal' };
  }
  return null;
};

// ================ Async thunks ================ //

export const loadMembershipThunk = createAsyncThunk(
  'ManageSubscriptionPage/loadMembership',
  async ({ search }, { dispatch, rejectWithValue }) => {
    const stripeReturn = getStripeReturn(search);
    const shouldSync = stripeReturn?.type === 'checkout' || stripeReturn?.type === 'portal';

    try {
      if (!shouldSync) {
        return await fetchMembership();
      }

      // Back from Stripe: update the membership now instead of waiting for Stripe's webhook.
      // If that fails, the webhook still does it, so just show what Stripe has.
      const sessionIdMaybe = stripeReturn.sessionId ? { sessionId: stripeReturn.sessionId } : {};
      const result = await syncMembership(sessionIdMaybe).catch(() => fetchMembership());

      // The rights to list and trade may have changed. The rest of the app reads them from here.
      await dispatch(fetchCurrentUser({ enforce: true })).catch(() => null);
      return result;
    } catch (e) {
      return rejectWithValue(toStorableError(e));
    }
  }
);

/**
 * Asks the server for a Stripe page: Checkout for a new membership, or the customer portal.
 * Resolves to { url }; the page then sends the browser there.
 *
 * @param {Object} params
 * @param {'checkout'|'portal'} params.action
 * @param {string} [params.planId] Plan to subscribe to, or to change to in the portal
 */
export const redirectToStripeThunk = createAsyncThunk(
  'ManageSubscriptionPage/redirectToStripe',
  async ({ action, planId }, { dispatch, rejectWithValue }) => {
    try {
      const planIdMaybe = planId ? { planId } : {};
      const { url } =
        action === 'checkout'
          ? await createMembershipCheckout(planIdMaybe)
          : await createMembershipBillingPortal(planIdMaybe);
      return { url };
    } catch (e) {
      const error = toStorableError(e);
      if (error.code === MEMBERSHIP_EXISTS || error.code === NO_BILLING_ACCOUNT) {
        // The page was out of date, e.g. the user subscribed in another tab
        dispatch(loadMembershipThunk({ search: '' }));
      }
      return rejectWithValue(error);
    }
  }
);

// ================ Slice ================ //

const initialState = {
  plans: [],
  membership: null,
  hasBillingAccount: false,
  loadInProgress: false,
  loadError: null,
  loadRequestId: null,
  // { action, planId } while the Stripe page is being made and opened
  redirectTarget: null,
  redirectError: null,
};

const manageSubscriptionPageSlice = createSlice({
  name: 'ManageSubscriptionPage',
  initialState,
  reducers: {
    // The browser restored the page from its back-forward cache after the user left for Stripe
    clearRedirect: state => {
      state.redirectTarget = null;
    },
  },
  extraReducers: builder => {
    builder
      .addCase(loadMembershipThunk.pending, (state, action) => {
        state.loadInProgress = true;
        state.loadError = null;
        state.loadRequestId = action.meta.requestId;
      })
      .addCase(loadMembershipThunk.fulfilled, (state, action) => {
        // Only the latest load counts
        if (action.meta.requestId !== state.loadRequestId) {
          return;
        }
        const { plans, membership, hasBillingAccount } = action.payload;
        state.plans = plans;
        state.membership = membership;
        state.hasBillingAccount = hasBillingAccount;
        state.loadInProgress = false;
      })
      .addCase(loadMembershipThunk.rejected, (state, action) => {
        if (action.meta.requestId !== state.loadRequestId) {
          return;
        }
        state.loadInProgress = false;
        state.loadError = action.payload || toStorableError(action.error);
      })
      .addCase(redirectToStripeThunk.pending, (state, action) => {
        state.redirectTarget = action.meta.arg;
        state.redirectError = null;
      })
      .addCase(redirectToStripeThunk.rejected, (state, action) => {
        state.redirectTarget = null;
        state.redirectError = action.payload || toStorableError(action.error);
      });
  },
});

export const { clearRedirect } = manageSubscriptionPageSlice.actions;

export default manageSubscriptionPageSlice.reducer;

// ================ Load data ================ //

// Runs in the browser only: the route needs a logged-in user, and those routes aren't loaded on
// the server.
export const loadData = (params, search) => dispatch => {
  return dispatch(loadMembershipThunk({ search }));
};
