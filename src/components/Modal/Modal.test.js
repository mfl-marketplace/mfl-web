import React, { useState } from 'react';
import '@testing-library/jest-dom';

import { renderWithProviders as render, testingLibrary } from '../../util/testHelpers';

import Modal from './Modal';

const { screen, fireEvent, within, cleanup } = testingLibrary;

const noop = () => null;

const pressEscape = () => fireEvent.keyUp(document.body, { key: 'Escape' });

// CSS modules map class names to themselves in tests (identity-obj-proxy)
const isOpenInPortal = text => !!screen.getByText(text).closest('.isOpenInPortal');

const closeButtonOf = text =>
  within(screen.getByText(text).closest('[role="main"]')).getByTitle('Modal.closeModal');

// The order panel on phones with the email reminder opened from it. Like ModalInMobile, the panel
// uses the portal only while it is open. By default the reminder comes first in the tree, as the
// Topbar comes before the page content, so its Escape listener runs first.
const OrderPanelWithReminder = ({ reminderFirst = true, showReminder = true }) => {
  const [panelOpen, setPanelOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);

  const reminder = showReminder ? (
    <Modal
      id="Reminder"
      isOpen={reminderOpen}
      onClose={() => setReminderOpen(false)}
      usePortal
      onManageDisableScrolling={noop}
    >
      <p>Verify your email</p>
    </Modal>
  ) : null;

  return (
    <>
      <button type="button" onClick={() => setPanelOpen(true)}>
        Open order panel
      </button>
      {reminderFirst ? reminder : null}
      <Modal
        id="OrderPanel"
        isOpen={panelOpen}
        onClose={() => setPanelOpen(false)}
        usePortal={panelOpen}
        onManageDisableScrolling={noop}
      >
        <button type="button" onClick={() => setReminderOpen(true)}>
          Request trade
        </button>
      </Modal>
      {reminderFirst ? null : reminder}
    </>
  );
};

// A modal drawn above the others (stackOnTop), like the email reminder, and the order panel, each
// opened from the page. "Open both" opens them in the same update, as when the panel opens and
// the automatic reminder shows for the same new URL.
const ReminderOnTopAndPanel = ({ reminderFirst = true }) => {
  const [panelOpen, setPanelOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);

  const reminder = (
    <Modal
      id="Reminder"
      isOpen={reminderOpen}
      onClose={() => setReminderOpen(false)}
      usePortal
      stackOnTop
      onManageDisableScrolling={noop}
    >
      <p>Verify your email</p>
    </Modal>
  );

  return (
    <>
      <button type="button" onClick={() => setReminderOpen(true)}>
        Open reminder
      </button>
      <button type="button" onClick={() => setPanelOpen(true)}>
        Open order panel
      </button>
      <button
        type="button"
        onClick={() => {
          setReminderOpen(true);
          setPanelOpen(true);
        }}
      >
        Open both
      </button>
      {reminderFirst ? reminder : null}
      <Modal
        id="OrderPanel"
        isOpen={panelOpen}
        onClose={() => setPanelOpen(false)}
        usePortal={panelOpen}
        onManageDisableScrolling={noop}
      >
        <p>Order panel</p>
      </Modal>
      {reminderFirst ? null : reminder}
    </>
  );
};

const containerOf = text => screen.getByText(text).closest('[role="main"]');

describe('Modal', () => {
  let pageRoot;
  let portalRoot;

  // The page and the portal root, as in public/index.html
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

  const openReminderOverOrderPanel = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Open order panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Request trade' }));
    expect(isOpenInPortal('Request trade')).toBe(true);
    expect(isOpenInPortal('Verify your email')).toBe(true);
  };

  it.each([
    { kind: 'a portal modal', usePortalWhenClosed: true },
    {
      kind: 'a modal that uses the portal only while open (ModalInMobile)',
      usePortalWhenClosed: false,
    },
  ])('makes the page inert only while $kind is open', ({ usePortalWhenClosed }) => {
    const inertWhenOnCloseRuns = [];
    const onClose = () => inertWhenOnCloseRuns.push(pageRoot.hasAttribute('inert'));
    const modal = isOpen => (
      <Modal
        id="SingleModal"
        isOpen={isOpen}
        onClose={onClose}
        usePortal={isOpen || usePortalWhenClosed}
        onManageDisableScrolling={noop}
      >
        <p>Modal content</p>
      </Modal>
    );

    // Open when it mounts
    const { rerender, unmount } = renderInPage(modal(true));
    expect(pageRoot).toHaveAttribute('inert');

    // Closed by its parent, without the close button (e.g. Back closes the order panel)
    rerender(modal(false));
    expect(pageRoot).not.toHaveAttribute('inert');

    // The close button frees the page before onClose runs, so onClose can move focus back into it
    rerender(modal(true));
    expect(pageRoot).toHaveAttribute('inert');
    fireEvent.click(closeButtonOf('Modal content'));
    expect(inertWhenOnCloseRuns).toEqual([false]);
    rerender(modal(false));
    expect(pageRoot).not.toHaveAttribute('inert');

    // Unmounted while open
    rerender(modal(true));
    expect(pageRoot).toHaveAttribute('inert');
    unmount();
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  it('keeps the page inert until the last of two stacked portal modals closes', () => {
    renderInPage(<OrderPanelWithReminder />);
    openReminderOverOrderPanel();
    expect(pageRoot).toHaveAttribute('inert');

    fireEvent.click(closeButtonOf('Verify your email'));
    expect(isOpenInPortal('Verify your email')).toBe(false);
    expect(isOpenInPortal('Request trade')).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');

    fireEvent.click(closeButtonOf('Request trade'));
    expect(isOpenInPortal('Request trade')).toBe(false);
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  it.each([
    { order: 'the reminder', reminderFirst: true },
    { order: 'the order panel', reminderFirst: false },
  ])('closes only the topmost modal on Escape ($order first in the tree)', ({ reminderFirst }) => {
    renderInPage(<OrderPanelWithReminder reminderFirst={reminderFirst} />);
    openReminderOverOrderPanel();

    pressEscape();
    expect(isOpenInPortal('Verify your email')).toBe(false);
    expect(isOpenInPortal('Request trade')).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');

    pressEscape();
    expect(isOpenInPortal('Request trade')).toBe(false);
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  it('leaves a modal without a portal open when Escape closes a portal modal over it', () => {
    const onClosePortalModal = jest.fn();
    const onCloseInPlaceModal = jest.fn();
    const modals = portalModalOpen => (
      <>
        <Modal
          id="PortalModal"
          isOpen={portalModalOpen}
          onClose={onClosePortalModal}
          usePortal
          onManageDisableScrolling={noop}
        >
          <p>Portal modal</p>
        </Modal>
        <Modal
          id="InPlaceModal"
          isOpen
          onClose={onCloseInPlaceModal}
          onManageDisableScrolling={noop}
        >
          <p>In-place modal</p>
        </Modal>
      </>
    );

    const { rerender } = renderInPage(modals(false));
    rerender(modals(true));

    pressEscape();
    expect(onClosePortalModal).toHaveBeenCalledTimes(1);
    expect(onCloseInPlaceModal).not.toHaveBeenCalled();

    // With no portal modal open, Escape closes it as before
    rerender(modals(false));
    pressEscape();
    expect(onCloseInPlaceModal).toHaveBeenCalledTimes(1);
    expect(onClosePortalModal).toHaveBeenCalledTimes(1);
  });

  it('keeps the page inert when the top modal unmounts while the one below stays open', () => {
    const { rerender } = renderInPage(<OrderPanelWithReminder />);
    openReminderOverOrderPanel();

    rerender(<OrderPanelWithReminder showReminder={false} />);
    expect(screen.queryByText('Verify your email')).not.toBeInTheDocument();
    expect(isOpenInPortal('Request trade')).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');

    pressEscape();
    expect(isOpenInPortal('Request trade')).toBe(false);
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  it('keeps a modal drawn on top (stackOnTop) topmost when another opens after it', () => {
    renderInPage(<ReminderOnTopAndPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Open reminder' }));
    expect(containerOf('Verify your email').contains(document.activeElement)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Open order panel' }));
    expect(isOpenInPortal('Order panel')).toBe(true);
    // The panel opens under the reminder, so focus stays in the reminder
    expect(containerOf('Verify your email').contains(document.activeElement)).toBe(true);

    // Escape closes the reminder, the one the member sees, and focus goes into the panel
    pressEscape();
    expect(isOpenInPortal('Verify your email')).toBe(false);
    expect(isOpenInPortal('Order panel')).toBe(true);
    expect(containerOf('Order panel').contains(document.activeElement)).toBe(true);
    expect(pageRoot).toHaveAttribute('inert');

    pressEscape();
    expect(isOpenInPortal('Order panel')).toBe(false);
    expect(pageRoot).not.toHaveAttribute('inert');
  });

  [true, false].forEach(reminderFirst => {
    it(`keeps it topmost when both open in the same update (reminder ${
      reminderFirst ? 'first' : 'last'
    } in the tree)`, () => {
      renderInPage(<ReminderOnTopAndPanel reminderFirst={reminderFirst} />);
      fireEvent.click(screen.getByRole('button', { name: 'Open both' }));
      expect(isOpenInPortal('Verify your email')).toBe(true);
      expect(isOpenInPortal('Order panel')).toBe(true);
      expect(containerOf('Verify your email').contains(document.activeElement)).toBe(true);

      pressEscape();
      expect(isOpenInPortal('Verify your email')).toBe(false);
      expect(isOpenInPortal('Order panel')).toBe(true);
      expect(containerOf('Order panel').contains(document.activeElement)).toBe(true);

      pressEscape();
      expect(isOpenInPortal('Order panel')).toBe(false);
      expect(pageRoot).not.toHaveAttribute('inert');
    });
  });
});
