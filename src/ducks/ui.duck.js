import { createSlice } from '@reduxjs/toolkit';

// ================ Slice ================ //

const initialState = {
  disableScrollRequests: [],
  // MiniFigLand: the email verification reminder (ModalMissingInformation), opened when a member
  // with an unverified email address tries to trade or publish a figure. returnFocusId names the
  // element that gets focus when it closes: the button that opened it may have been disabled while
  // its request ran, and a disabled button loses focus.
  emailVerificationPromptOpen: false,
  emailVerificationPromptReturnFocusId: null,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    disableScrolling: (state, action) => {
      const { componentId, disableScrolling } = action.payload;
      const disableScrollRequests = state.disableScrollRequests;
      const componentIdExists = disableScrollRequests.find(c => c.componentId === componentId);

      if (componentIdExists) {
        const disableScrollRequestArray = disableScrollRequests.map(c => {
          return c.componentId === componentId ? { ...c, disableScrolling } : c;
        });
        state.disableScrollRequests = [...disableScrollRequestArray];
      } else {
        state.disableScrollRequests = [...disableScrollRequests, { componentId, disableScrolling }];
      }
    },
    openEmailVerificationPrompt: (state, action) => {
      state.emailVerificationPromptOpen = true;
      state.emailVerificationPromptReturnFocusId = action.payload?.returnFocusId || null;
    },
    closeEmailVerificationPrompt: state => {
      state.emailVerificationPromptOpen = false;
      state.emailVerificationPromptReturnFocusId = null;
    },
  },
});

// ================ Exports ================ //

export const {
  disableScrolling,
  openEmailVerificationPrompt,
  closeEmailVerificationPrompt,
} = uiSlice.actions;
export default uiSlice.reducer;

// ================ Helper function ================ //

export const manageDisableScrolling = (componentId, shouldDisableScrolling) =>
  disableScrolling({ componentId, disableScrolling: shouldDisableScrolling });

// ================ Selectors ================ //

export const isScrollingDisabled = state => {
  const { disableScrollRequests } = state.ui;
  return disableScrollRequests.some(r => r.disableScrolling);
};
