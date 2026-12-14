import React, { Component } from 'react';
import classNames from 'classnames';

import { useRouteConfiguration } from '../../context/routeConfigurationContext';

import { FormattedMessage } from '../../util/reactIntl';
import { ensureCurrentUser } from '../../util/data';
import { isUserAuthorized } from '../../util/userHelpers';
import { pathByRouteName } from '../../util/routes';

import { Modal } from '../../components';

import EmailReminder from './EmailReminder';
import css from './ModalMissingInformation.module.css';

const MISSING_INFORMATION_MODAL_WHITELIST = [
  'LoginPage',
  'SignupPage',
  'ContactDetailsPage',
  'EmailVerificationPage',
  'PasswordResetPage',
  'StripePayoutPage',
];

const EMAIL_VERIFICATION = 'EMAIL_VERIFICATION';

// MiniFigLand: taken out of handleMissingInformationReminder, which still uses it, so the on-demand
// reminder skips the same pages
const isPageWhitelisted = (location, routes) =>
  MISSING_INFORMATION_MODAL_WHITELIST.map(page => pathByRouteName(page, routes)).includes(
    location.pathname
  );

// MiniFigLand: requesting or accepting a trade and publishing a figure open the email reminder on
// demand (ui.duck), also for members the automatic reminder skips
const isEmailVerificationPromptShown = props => {
  const { currentUser, isEmailVerificationPromptOpen, location, routeConfiguration } = props;
  const user = ensureCurrentUser(currentUser);
  const emailUnverified = !!user.id && !user.attributes.emailVerified;
  return (
    !!isEmailVerificationPromptOpen &&
    emailUnverified &&
    !isPageWhitelisted(location, routeConfiguration)
  );
};

const isReminderOpen = (props, state) =>
  !!state.showMissingInformationReminder || isEmailVerificationPromptShown(props);

class ModalMissingInformation extends Component {
  constructor(props) {
    super(props);

    this.state = {
      showMissingInformationReminder: null,
      hasSeenMissingInformationReminder: false,
    };
    this.handleMissingInformationReminder = this.handleMissingInformationReminder.bind(this);
    this.returnFocus = null;
  }

  // MiniFigLand: the on-demand reminder opens from a button (request or accept a trade, publish a
  // figure), so focus goes back there when it closes, as with the template's other button-opened
  // modals. The opener names the element (emailVerificationPromptReturnFocusId): its button may
  // have been disabled while the request ran, and Chrome then moved focus to the body. Otherwise
  // it's the element that had focus. That is read here, before the update, because Modal moves
  // focus into the reminder before this component's componentDidUpdate runs. The automatic
  // reminder may already be open when the on-demand one is asked for (publishing reads the user
  // again, which can open it first); focus is then in the reminder, so only the named element
  // counts. The automatic reminder on its own is left as the template has it.
  getSnapshotBeforeUpdate(prevProps, prevState) {
    const askedOnDemand =
      !isEmailVerificationPromptShown(prevProps) && isEmailVerificationPromptShown(this.props);
    if (!askedOnDemand) {
      return null;
    }
    const focused = isReminderOpen(prevProps, prevState) ? null : document.activeElement;
    return {
      elementId: this.props.emailVerificationPromptReturnFocusId || null,
      focused: focused && focused !== document.body ? focused : null,
      pathname: this.props.location?.pathname,
    };
  }

  componentDidUpdate(prevProps, prevState, returnFocus) {
    const { currentUser, currentUserHasListings, currentUserHasOrders, location } = this.props;
    // MiniFigLand: see getSnapshotBeforeUpdate. The element is found when the reminder closes,
    // since it may be drawn after the reminder opened (the wizard's note). Nothing gets focus if
    // the member has moved to another page.
    if (returnFocus) {
      this.returnFocus = returnFocus;
    } else if (this.returnFocus && !isReminderOpen(this.props, this.state)) {
      const { elementId, focused, pathname } = this.returnFocus;
      this.returnFocus = null;
      const element =
        (elementId && document.getElementById(elementId)) || (focused?.isConnected && focused);
      if (element && location?.pathname === pathname) {
        element.focus();
      }
    }
    // MiniFigLand: the on-demand reminder belongs to the page that opened it
    if (prevProps.location?.pathname !== location?.pathname) {
      this.closeEmailVerificationPrompt();
    }
    const user = ensureCurrentUser(currentUser);
    this.handleMissingInformationReminder(
      user,
      currentUserHasListings,
      currentUserHasOrders,
      location
    );
  }

  // MiniFigLand: each page has its own Topbar, so the on-demand reminder closes with the page that
  // opened it
  componentWillUnmount() {
    this.closeEmailVerificationPrompt();
  }

  // MiniFigLand: closes the on-demand reminder (ui.duck)
  closeEmailVerificationPrompt() {
    const { isEmailVerificationPromptOpen, onCloseEmailVerificationPrompt } = this.props;
    if (isEmailVerificationPromptOpen && onCloseEmailVerificationPrompt) {
      onCloseEmailVerificationPrompt();
    }
  }

  handleMissingInformationReminder(
    currentUser,
    currentUserHasListings,
    currentUserHasOrders,
    newLocation
  ) {
    const routes = this.props.routeConfiguration;

    // Is the current page whitelisted?
    const isWhitelisted = isPageWhitelisted(newLocation, routes);

    // Track if path changes inside Page level component
    const pathChanged = newLocation.pathname !== this.props.location.pathname;
    const notRemindedYet =
      !this.state.showMissingInformationReminder && !this.state.hasSeenMissingInformationReminder;

    // Is the reminder already shown on current page
    const showOnPathChange = notRemindedYet || pathChanged;

    if (!isWhitelisted && showOnPathChange) {
      // Emails are sent when order is initiated
      // Customer is likely to get email soon when she books something
      // Provider email should work - she should get an email when someone books a listing
      const hasOrders = currentUserHasOrders === true;
      const hasListingsOrOrders = currentUserHasListings || hasOrders;

      const emailUnverified = !!currentUser.id && !currentUser.attributes.emailVerified;
      const emailVerificationNeeded = hasListingsOrOrders && emailUnverified;

      // Show reminder
      if (emailVerificationNeeded) {
        this.setState({ showMissingInformationReminder: EMAIL_VERIFICATION });
      }
    }
  }

  render() {
    const {
      rootClassName,
      className,
      containerClassName,
      currentUser,
      sendVerificationEmailInProgress,
      sendVerificationEmailError,
      onManageDisableScrolling,
      onResendVerificationEmail,
    } = this.props;

    const user = ensureCurrentUser(currentUser);
    const classes = classNames(rootClassName || css.root, className);

    // MiniFigLand: the reminder also opens on demand (isEmailVerificationPromptShown)
    const showPrompt = isEmailVerificationPromptShown(this.props);
    const showEmailReminder =
      this.state.showMissingInformationReminder === EMAIL_VERIFICATION || showPrompt;

    let content = null;

    const currentUserLoaded = user && user.id;
    if (currentUserLoaded && isUserAuthorized(currentUser)) {
      if (showEmailReminder) {
        content = (
          <EmailReminder
            className={classes}
            user={user}
            onResendVerificationEmail={onResendVerificationEmail}
            sendVerificationEmailInProgress={sendVerificationEmailInProgress}
            sendVerificationEmailError={sendVerificationEmailError}
          />
        );
      }
    }

    const closeButtonMessage = (
      <FormattedMessage id="ModalMissingInformation.closeVerifyEmailReminder" />
    );

    return (
      <Modal
        id="MissingInformationReminder"
        // MiniFigLand: the reminder can open over the order panel's modal, also in the same update
        className={css.modalOnTop}
        stackOnTop
        containerClassName={containerClassName}
        isOpen={isReminderOpen(this.props, this.state)}
        onClose={() => {
          this.setState({
            showMissingInformationReminder: null,
            hasSeenMissingInformationReminder: true,
          });
          // MiniFigLand: closes the on-demand reminder too
          this.closeEmailVerificationPrompt();
        }}
        usePortal
        onManageDisableScrolling={onManageDisableScrolling}
        closeButtonMessage={closeButtonMessage}
      >
        {content}
      </Modal>
    );
  }
}

/**
 * Modal that tells user that they have not saved all the information the service needs.
 * This is used to remind user that they need to verify their email address.
 *
 * @component
 * @param {Object} props
 * @param {string?} props.className add more style rules in addition to components own css.root
 * @param {string?} props.rootClassName overwrite components own css.root
 * @param {string?} props.containerClassName overwrite components own css.container
 * @param {string} props.id
 * @param {Object} props.currentUser API entity
 * @param {Function} props.onManageDisableScrolling
 * @param {Object?} props.sendVerificationEmailError
 * @param {boolean} props.sendVerificationEmailInProgress
 * @param {boolean?} props.isEmailVerificationPromptOpen open the email reminder now (ui.duck)
 * @param {string?} props.emailVerificationPromptReturnFocusId element that gets focus when the
 *   on-demand reminder closes (ui.duck)
 * @param {Function?} props.onCloseEmailVerificationPrompt
 * @returns {JSX.Element} Modal element if user needs to be reminded
 */
const EnhancedModalMissingInformation = props => {
  const routeConfiguration = useRouteConfiguration();

  return <ModalMissingInformation routeConfiguration={routeConfiguration} {...props} />;
};

export default EnhancedModalMissingInformation;
