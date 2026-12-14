import React, { useState } from 'react';
import '@testing-library/jest-dom';

import { renderWithProviders as render, testingLibrary } from '../../util/testHelpers';
import { createCurrentUser } from '../../util/testData';
import { Modal } from '../../components';
import ModalMissingInformation from './ModalMissingInformation';

const { screen, fireEvent, within, cleanup } = testingLibrary;
const noop = () => null;
const unverifiedUser = createCurrentUser('member-1', { emailVerified: false });
const TITLE = 'ModalMissingInformation.verifyEmailTitle';
const LISTING_PATH = '/l/red-guard/00000000-0000-0000-0000-000000000001';

const pressEscape = () => fireEvent.keyUp(document.body, { key: 'Escape' });
const reminderContainer = () => screen.getByText(TITLE).closest('[role="main"]');
const isOpenInPortal = el => !!el.closest('.isOpenInPortal');
const closeReminder = () =>
  fireEvent.click(within(reminderContainer()).getByTitle('Modal.closeModal'));

// The reminder comes first in the tree, as the Topbar comes before the page. "Request trade" opens
// the on-demand reminder at once; "Server answers" opens it the way a refused request does, after
// the member's click, without moving focus. returnFocusId is what the opener names (ui.duck), and
// showNoteOnOpen draws an element in the same update that opens the reminder, like the listing
// wizard's draft note.
const Harness = ({
  inPanel = false,
  hasListings = false,
  showButton = true,
  returnFocusId = null,
  showNoteOnOpen = false,
  pathname = LISTING_PATH,
}) => {
  const [prompt, setPrompt] = useState({ open: false, noteShown: false });
  const [panelOpen, setPanelOpen] = useState(false);
  const openPrompt = () => setPrompt({ open: true, noteShown: showNoteOnOpen });
  const requestButton = showButton ? (
    <button id="request-button" type="button" onClick={openPrompt}>
      Request trade
    </button>
  ) : null;
  return (
    <>
      <ModalMissingInformation
        id="MissingInformationReminder"
        currentUser={unverifiedUser}
        currentUserHasListings={hasListings}
        currentUserHasOrders={false}
        location={{ pathname }}
        onManageDisableScrolling={noop}
        onResendVerificationEmail={noop}
        sendVerificationEmailInProgress={false}
        sendVerificationEmailError={null}
        isEmailVerificationPromptOpen={prompt.open}
        emailVerificationPromptReturnFocusId={prompt.open ? returnFocusId : null}
        onCloseEmailVerificationPrompt={() => setPrompt(p => ({ ...p, open: false }))}
      />
      <button type="button" onClick={() => setPanelOpen(true)}>
        Open order panel
      </button>
      <button type="button" onClick={openPrompt}>
        Server answers
      </button>
      {prompt.noteShown ? (
        <p id="draft-note" tabIndex={-1}>
          Still a draft
        </p>
      ) : null}
      {inPanel ? (
        <Modal
          id="OrderFormInModal"
          isOpen={panelOpen}
          onClose={() => setPanelOpen(false)}
          usePortal={panelOpen}
          onManageDisableScrolling={noop}
        >
          {requestButton}
        </Modal>
      ) : (
        requestButton
      )}
    </>
  );
};

describe('ModalMissingInformation, on-demand email reminder', () => {
  let pageRoot;
  let portalRoot;
  beforeEach(() => {
    pageRoot = document.createElement('div');
    pageRoot.id = 'root';
    portalRoot = document.createElement('div');
    portalRoot.id = 'portal-root';
    document.body.append(pageRoot, portalRoot);
  });
  afterEach(() => {
    cleanup();
    pageRoot.remove();
    portalRoot.remove();
  });
  const renderInPage = ui => render(ui, { container: pageRoot });

  const expectReminderOpen = () => {
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(isOpenInPortal(reminderContainer())).toBe(true);
    // Modal moved focus into the reminder
    expect(reminderContainer().contains(document.activeElement)).toBe(true);
  };

  const openFromButton = () => {
    const button = screen.getByRole('button', { name: 'Request trade' });
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expectReminderOpen();
    return button;
  };

  it('gives focus back to the button when Later closes it', () => {
    renderInPage(<Harness />);
    const button = openFromButton();
    expect(pageRoot).toHaveAttribute('inert');
    closeReminder();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(pageRoot).not.toHaveAttribute('inert');
    expect(document.activeElement).toBe(button);
  });

  it('gives focus back to the button when Escape closes it', () => {
    renderInPage(<Harness />);
    const button = openFromButton();
    pressEscape();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(button);
  });

  it('over the phone order panel, Escape closes only the reminder and focus goes back in the panel', () => {
    renderInPage(<Harness inPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Open order panel' }));
    const button = openFromButton();
    expect(isOpenInPortal(button)).toBe(true);
    pressEscape();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(isOpenInPortal(button)).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');
    expect(document.activeElement).toBe(button);
    // A second Escape closes the panel and frees the page
    pressEscape();
    expect(isOpenInPortal(screen.getByRole('button', { name: 'Request trade' }))).toBe(false);
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  it('over the phone order panel, Later closes only the reminder and focus goes back in the panel', () => {
    renderInPage(<Harness inPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Open order panel' }));
    const button = openFromButton();
    closeReminder();
    expect(isOpenInPortal(button)).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');
    expect(document.activeElement).toBe(button);
  });

  it('skips the element if it left the page while the reminder was open', () => {
    const { rerender } = renderInPage(<Harness />);
    const button = openFromButton();
    rerender(<Harness showButton={false} />);
    expect(button.isConnected).toBe(false);
    closeReminder();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(button);
  });

  it('focuses the element the opener names when its button lost focus while the request ran', () => {
    renderInPage(<Harness returnFocusId="request-button" />);
    const button = screen.getByRole('button', { name: 'Request trade' });
    button.focus();
    // Chrome moves focus to the body when a focused button is disabled during its request
    button.blur();
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Server answers' }));
    expectReminderOpen();
    closeReminder();
    expect(document.activeElement).toBe(button);
  });

  it('finds the named element when the reminder closes, so one drawn as it opened gets focus', () => {
    renderInPage(<Harness returnFocusId="draft-note" showNoteOnOpen />);
    expect(document.getElementById('draft-note')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Server answers' }));
    expectReminderOpen();
    pressEscape();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById('draft-note'));
  });

  it('gives no focus back once the member is on another page', () => {
    const { rerender } = renderInPage(<Harness returnFocusId="request-button" />);
    const button = openFromButton();
    // The reminder belongs to the page that opened it, so it closes on the new one
    rerender(<Harness returnFocusId="request-button" pathname="/inbox/orders" />);
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(button);
  });

  it('focuses the named element when the automatic reminder was already open', () => {
    const { rerender } = renderInPage(<Harness hasListings returnFocusId="request-button" />);
    // componentDidUpdate opens the automatic reminder, as reading the user again does on publish
    rerender(<Harness hasListings returnFocusId="request-button" />);
    expectReminderOpen();
    // The refusal asks for the on-demand reminder while it is open
    fireEvent.click(screen.getByRole('button', { name: 'Server answers' }));
    expectReminderOpen();
    closeReminder();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Request trade' }));
  });

  it('leaves the automatic reminder as the template has it (no focus return)', () => {
    const { rerender } = renderInPage(<Harness hasListings />);
    const other = screen.getByRole('button', { name: 'Open order panel' });
    other.focus();
    // componentDidUpdate opens the automatic reminder
    rerender(<Harness hasListings />);
    expect(isOpenInPortal(reminderContainer())).toBe(true);
    closeReminder();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(document.activeElement).not.toBe(other);
  });
});
