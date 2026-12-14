/**
 * Modal creates popup which on mobile layout fills the entire visible page.
 *
 * Example:
 * <Parent>
 *   <Modal id="UniqueIdForThisModal" isOpen={this.state.modalIsOpen} onClose={handleClose}>
 *     <FormX />
 *   </Modal>
 * </Parent>
 */
import React, { Component } from 'react';
import ReactDOM from 'react-dom';
import classNames from 'classnames';
import { FormattedMessage, injectIntl } from '../../util/reactIntl';
import { Button, IconClose } from '../../components';

import css from './Modal.module.css';

const KEY_ESCAPE = 'Escape';
const PAGE_ROOT_ID = 'root';
const PORTAL_ROOT_ID = 'portal-root';

// MiniFigLand: a modal can open on top of another, such as the email reminder over the order panel
// on phones. The template assumed one open modal: closing the top one made the page behind the
// other reachable again, and one Escape closed both. So the open portal modals are listed here in
// the order they are drawn, bottom to top: the page stays inert until the last one closes, Escape
// closes only the topmost, and focus goes to the topmost. That is the order they opened, except
// that a modal drawn above the others (stackOnTop, the email reminder) stays on top of the list
// when another opens after it, or in the same update. Only lifecycle methods and handlers change
// the list, so it stays empty on the server.
const openPortalModals = [];
// Escape keyups that already closed the topmost modal. Every Modal listens to keyup on body, and
// once the topmost has closed, the one below it is topmost for the rest of the same event.
const usedEscapeEvents = new WeakSet();

const updatePageInert = () => {
  const pageRoot = document.getElementById(PAGE_ROOT_ID);
  if (openPortalModals.length > 0) {
    pageRoot?.setAttribute('inert', '');
  } else {
    pageRoot?.removeAttribute('inert');
  }
};

const topPortalModal = () => openPortalModals[openPortalModals.length - 1];

const addOpenPortalModal = modal => {
  if (!openPortalModals.includes(modal)) {
    const firstOnTop = modal.props.stackOnTop
      ? -1
      : openPortalModals.findIndex(m => m.props.stackOnTop);
    if (firstOnTop > -1) {
      openPortalModals.splice(firstOnTop, 0, modal);
    } else {
      openPortalModals.push(modal);
    }
  }
  updatePageInert();
};

// When the topmost closes, focus goes into the one now on top, as it did when that one opened
const removeOpenPortalModal = modal => {
  const index = openPortalModals.indexOf(modal);
  if (index > -1) {
    const wasTop = modal === topPortalModal();
    openPortalModals.splice(index, 1);
    if (wasTop && topPortalModal()) {
      topPortalModal().refDiv.current?.focus();
    }
  }
  updatePageInert();
};

class Portal extends React.Component {
  constructor(props) {
    super(props);
    this.el = document.createElement('div');
  }

  componentDidMount() {
    // The portal element is inserted in the DOM tree after
    // the Modal's children are mounted, meaning that children
    // will be mounted on a detached DOM node. If a child
    // component requires to be attached to the DOM tree
    // immediately when mounted, for example to measure a
    // DOM node, or uses 'autoFocus' in a descendant, add
    // state to Modal and only render the children when Modal
    // is inserted in the DOM tree.
    this.props.portalRoot.appendChild(this.el);
  }

  componentWillUnmount() {
    this.props.portalRoot.removeChild(this.el);
  }

  render() {
    return ReactDOM.createPortal(this.props.children, this.el);
  }
}

/**
 * Modal
 *
 * @component
 * @param {Object} props
 * @param {string?} props.className add more style rules in addition to components own css.root
 * @param {string?} props.scrollLayerClassName overwrite components own css.scrollLayer
 * @param {string?} props.containerClassName overwrite components own css.container
 * @param {string?} props.contentClassName overwrite components own css.content
 * @param {string?} props.isClosedClassName overwrite components own css.isClosed
 * @param {ReactNode} props.closeButtonMessage
 * @param {Object} props.lightCloseButton use lighter close button styles
 * @param {string} props.id
 * @param {Object} props.intl
 * @param {boolean} props.isOpen
 * @param {Function} props.onClose
 * @param {Function} props.onManageDisableScrolling
 * @param {boolean} props.usePortal
 * @param {boolean?} props.stackOnTop drawn above other open modals (MiniFigLand: the email reminder)
 * @returns {JSX.Element} Modal element
 */
export class ModalComponent extends Component {
  constructor(props) {
    super(props);
    this.handleBodyKeyUp = this.handleBodyKeyUp.bind(this);
    this.handleClose = this.handleClose.bind(this);
    this.handleResize = this.handleResize.bind(this);

    this.refDiv = React.createRef();
    this.vh = null;

    this.state = {
      portalRoot: null,
    };
  }

  componentDidMount() {
    const { id, isOpen, onManageDisableScrolling, usePortal } = this.props;
    onManageDisableScrolling(id, isOpen);
    if (usePortal && isOpen) {
      // MiniFigLand: see openPortalModals
      addOpenPortalModal(this);
    }
    window.document.body.addEventListener('keyup', this.handleBodyKeyUp);

    // A hack to update container height for mobile Safari,
    // when resizing happens due to scroll.
    // css.isOpenInPortal has "height: calc(var(--vh, 1vh) * 100)"
    this.vh = window.innerHeight * 0.01;
    window.document.documentElement.style.setProperty('--vh', `${this.vh}px`);
    window.addEventListener('resize', this.handleResize);

    this.setState({
      portalRoot: document.getElementById(PORTAL_ROOT_ID),
    });
  }

  componentDidUpdate(prevProps) {
    const { id, isOpen, onManageDisableScrolling, focusElementId } = prevProps;
    // MiniFigLand: ModalInMobile turns usePortal off together with isOpen, so a closing modal is
    // found from its previous props. The template only checked the new usePortal and left the page
    // inert when ModalInMobile closed without its close button, such as on Back or a resize to the
    // desktop layout.
    const wasOpenInPortal = !!(prevProps.usePortal && isOpen);
    const isOpenInPortal = !!(this.props.usePortal && this.props.isOpen);
    if (wasOpenInPortal && !isOpenInPortal) {
      removeOpenPortalModal(this);
    }
    // MiniFigLand: listed before it takes focus, which it does only if it is the topmost
    if (isOpenInPortal && !wasOpenInPortal) {
      addOpenPortalModal(this);
    }

    if (this.props.isOpen !== isOpen) {
      onManageDisableScrolling(id, this.props.isOpen);

      // Because we are using portal,
      // we need to set the focus inside Modal manually
      if (this.props.usePortal) {
        if (this.props.isOpen) {
          // MiniFigLand: a modal that opens under one drawn above it leaves focus there
          if (topPortalModal() === this) {
            this.refDiv.current.focus();
          }
        } else if (focusElementId) {
          document.getElementById(focusElementId)?.focus();
        }
      }
    }
  }

  componentWillUnmount() {
    const { id, onManageDisableScrolling, focusElementId } = this.props;
    window.document.body.removeEventListener('keyup', this.handleBodyKeyUp);
    // MiniFigLand: the listener is added on window. The template removed it from body, so it was
    // never removed and kept every closed page's modals in memory.
    window.removeEventListener('resize', this.handleResize);
    onManageDisableScrolling(id, false);
    // MiniFigLand: the page stays inert while another portal modal is open
    removeOpenPortalModal(this);
    if (focusElementId) {
      document.getElementById(focusElementId)?.focus();
    }
  }

  handleBodyKeyUp(event) {
    const { isOpen } = this.props;
    if (event.key === KEY_ESCAPE && isOpen) {
      // MiniFigLand: while a portal modal is open, Escape closes only the topmost one. The modals
      // below it and the ones without a portal ignore it, also after the topmost has closed.
      const topModal = openPortalModals[openPortalModals.length - 1];
      if (usedEscapeEvents.has(event) || (topModal && topModal !== this)) {
        return;
      }
      if (topModal) {
        usedEscapeEvents.add(event);
      }
      this.handleClose(event);
    }
  }

  handleClose(event) {
    const { id, onClose, onManageDisableScrolling } = this.props;
    onManageDisableScrolling(id, false);
    // MiniFigLand: the page stays inert while another portal modal is open. This runs before
    // onClose, which may move focus back into the page.
    removeOpenPortalModal(this);
    onClose(event);
  }

  handleResize() {
    this.vh = window.innerHeight * 0.01;
    window.document.documentElement.style.setProperty('--vh', `${this.vh}px`);
  }

  render() {
    const {
      children,
      className,
      scrollLayerClassName,
      closeButtonMessage,
      containerClassName,
      contentClassName,
      lightCloseButton,
      intl,
      isClosedClassName = css.isClosed,
      isOpen,
      usePortal,
    } = this.props;

    const closeModalMessage = intl.formatMessage({ id: 'Modal.closeModal' });
    const closeMessage = closeButtonMessage || intl.formatMessage({ id: 'Modal.close' });
    const closeButtonClasses = classNames(css.close, {
      [css.closeLight]: lightCloseButton,
    });
    const closeBtn = isOpen ? (
      <nav className={css.marketplaceModalCloseNav} aria-label={closeModalMessage}>
        <Button
          onClick={this.handleClose}
          rootClassName={closeButtonClasses}
          title={closeModalMessage}
          aria-expanded={isOpen}
        >
          <span className={css.closeText}>{closeMessage}</span>
          <IconClose rootClassName={css.closeIcon} ariaLabel={closeMessage} />
        </Button>
      </nav>
    ) : null;

    // Modal uses given styles to wrap child components.
    // If props doesn't contain isClosedClassName, styles default to css.isClosed
    // This makes it possible to create ModalInMobile on top of Modal where style modes are:
    // visible, hidden, or none (ModalInMobile's children are always visible on desktop layout.)
    const isOpenClass = usePortal ? css.isOpenInPortal : css.isOpenInPlace;
    const modalClass = isOpen ? isOpenClass : isClosedClassName;
    const classes = classNames(modalClass, className);
    const scrollLayerClasses = scrollLayerClassName || css.scrollLayer;
    const containerClasses = containerClassName || css.container;
    const portalRoot = this.state.portalRoot;

    // If you want to use Portal https://reactjs.org/docs/portals.html
    // you need to use 'userPortal' flag.
    // ModalInMobile component needs to use the old Modal without the portal
    // because it's relying that the content is rendered inside
    // the DOM hierarchy of the parent component unlike Modal inside Portal.

    return !usePortal ? (
      <div className={classes}>
        <div className={scrollLayerClasses}>
          <div className={containerClasses}>
            {closeBtn}
            <div className={classNames(contentClassName || css.content)}>{children}</div>
          </div>
        </div>
      </div>
    ) : portalRoot ? (
      <Portal portalRoot={portalRoot}>
        <div className={classes}>
          <div className={scrollLayerClasses}>
            <div
              className={classNames(containerClasses, css.focusedDiv)}
              ref={this.refDiv}
              tabIndex="-1"
              role="main"
              aria-label="modal"
            >
              {closeBtn}
              <div className={classNames(contentClassName || css.content)}>{children}</div>
            </div>
          </div>
        </div>
      </Portal>
    ) : null;
  }
}

export default injectIntl(ModalComponent);
