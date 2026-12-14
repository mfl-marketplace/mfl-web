import React, { useEffect, useState } from 'react';
import { compose } from 'redux';
import { connect } from 'react-redux';
import { useHistory, useLocation } from 'react-router-dom';
import classNames from 'classnames';

import { useConfiguration } from '../../context/configurationContext';
import { FormattedMessage, useIntl } from '../../util/reactIntl';
import { types as sdkTypes } from '../../util/sdkLoader';
import { formatMoney } from '../../util/currency';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { showCreateListingLinkForUser, showPaymentDetailsForUser } from '../../util/userHelpers';

import { Page, UserNav, H3, LayoutSideNavigation, IconSpinner } from '../../components';

import TopbarContainer from '../../containers/TopbarContainer/TopbarContainer';
import FooterContainer from '../../containers/FooterContainer/FooterContainer';

import PlanCard from './PlanCard/PlanCard';
import {
  getStripeReturn,
  redirectToStripeThunk,
  clearRedirect,
  MEMBERSHIP_NOT_CONFIGURED,
  MEMBERSHIP_EXISTS,
} from './ManageSubscriptionPage.duck';
import css from './ManageSubscriptionPage.module.css';

const { Money } = sdkTypes;

const formatDate = (intl, isoDate) =>
  intl.formatDate(new Date(isoDate), { year: 'numeric', month: 'long', day: 'numeric' });

const formatPlanPrice = (intl, plan) =>
  intl.formatMessage(
    { id: 'ManageSubscriptionPage.price' },
    {
      price: formatMoney(intl, new Money(plan.unitAmount, plan.currency.toUpperCase())),
      interval: plan.interval,
    }
  );

/**
 * What a plan's button does. Without a membership it starts Stripe Checkout. For members, every
 * button opens the Stripe customer portal: on the current plan to manage billing, on another plan
 * to confirm the change to it.
 */
const getPlanAction = (plan, plans, membership) => {
  if (!membership) {
    return { action: 'checkout', planId: plan.id, labelId: 'ManageSubscriptionPage.subscribe' };
  }
  if (plan.id === membership.planId) {
    return { action: 'portal', isCurrent: true, labelId: 'ManageSubscriptionPage.manageBilling' };
  }
  const currentPlan = plans.find(p => p.id === membership.planId);
  const isUpgrade = !currentPlan || plan.unitAmount > currentPlan.unitAmount;
  return {
    action: 'portal',
    planId: plan.id,
    labelId: isUpgrade ? 'ManageSubscriptionPage.upgrade' : 'ManageSubscriptionPage.switch',
  };
};

const Notice = props => {
  const { type, role = 'status', children } = props;
  return (
    <p className={classNames(css.notice, css[type])} role={role}>
      {children}
    </p>
  );
};

// The member's plan and what happens to it next
const MembershipStatus = props => {
  const { membership, plans, intl } = props;
  const planName = plans.find(p => p.id === membership.planId)?.name;
  const nextPlanName = plans.find(p => p.id === membership.scheduledPlanId)?.name;

  if (membership.status === 'past_due') {
    return (
      <Notice type="warning" role="alert">
        <FormattedMessage id="ManageSubscriptionPage.pastDue" values={{ planName }} />
      </Notice>
    );
  }
  if (membership.cancelAt) {
    return (
      <Notice type="warning">
        <FormattedMessage
          id="ManageSubscriptionPage.endsOn"
          values={{ planName, date: formatDate(intl, membership.cancelAt) }}
        />
      </Notice>
    );
  }
  if (nextPlanName && membership.scheduledChangeAt) {
    return (
      <p className={css.intro}>
        <FormattedMessage
          id="ManageSubscriptionPage.changesOn"
          values={{ planName, nextPlanName, date: formatDate(intl, membership.scheduledChangeAt) }}
        />
      </p>
    );
  }
  return membership.currentPeriodEnd ? (
    <p className={css.intro}>
      <FormattedMessage
        id="ManageSubscriptionPage.renewsOn"
        values={{ planName, date: formatDate(intl, membership.currentPeriodEnd) }}
      />
    </p>
  ) : null;
};

// What happened in Stripe, shown once when Stripe sends the user back
const StripeReturnNotice = props => {
  const { stripeReturn, membership, plans } = props;
  if (stripeReturn?.type === 'checkout') {
    const planName = plans.find(p => p.id === membership?.planId)?.name;
    return planName ? (
      <Notice type="success">
        <FormattedMessage id="ManageSubscriptionPage.checkoutSuccess" values={{ planName }} />
      </Notice>
    ) : (
      <Notice>
        <FormattedMessage id="ManageSubscriptionPage.checkoutProcessing" />
      </Notice>
    );
  }
  if (stripeReturn?.type === 'checkout-cancelled' && !membership) {
    return (
      <Notice>
        <FormattedMessage id="ManageSubscriptionPage.checkoutCancelled" />
      </Notice>
    );
  }
  return null;
};

const getErrorMessageId = (error, fallbackId) =>
  error?.code === MEMBERSHIP_NOT_CONFIGURED
    ? 'ManageSubscriptionPage.notAvailable'
    : error?.code === MEMBERSHIP_EXISTS
    ? 'ManageSubscriptionPage.membershipExists'
    : fallbackId;

/**
 * Account settings tab where users subscribe to a membership plan, and members open Stripe to
 * manage billing or change their plan.
 *
 * @component
 * @param {Object} props
 * @param {propTypes.currentUser} props.currentUser
 * @param {boolean} props.scrollingDisabled
 * @param {Array<Object>} props.plans Plans from the server
 * @param {Object|null} props.membership The user's membership, null when they have none
 * @param {boolean} props.loadInProgress
 * @param {Object|null} props.loadError { code }
 * @param {Object|null} props.redirectTarget { action, planId } while Stripe is being opened
 * @param {Object|null} props.redirectError { code }
 * @param {Function} props.onRedirectToStripe ({ action, planId }) => Promise<{ url }>
 * @param {Function} props.onClearRedirect
 * @returns {JSX.Element}
 */
export const ManageSubscriptionPageComponent = props => {
  const config = useConfiguration();
  const intl = useIntl();
  const history = useHistory();
  const location = useLocation();
  const {
    currentUser,
    scrollingDisabled,
    plans,
    membership,
    loadInProgress,
    loadError,
    redirectTarget,
    redirectError,
    onRedirectToStripe,
    onClearRedirect,
  } = props;

  // Read once: the query string is removed below, but the notice should stay.
  const [stripeReturn] = useState(() => getStripeReturn(location.search));
  const hasStripeReturnInUrl = !!getStripeReturn(location.search);
  const isLoaded = plans.length > 0 && !loadInProgress;

  // Drop Stripe's return parameters once they are used, so a reload doesn't repeat the notice.
  useEffect(() => {
    if (hasStripeReturnInUrl && isLoaded) {
      history.replace({ pathname: location.pathname, hash: location.hash });
    }
  }, [hasStripeReturnInUrl, isLoaded, history, location.pathname, location.hash]);

  // Coming back from Stripe with the browser's Back button can restore this page as it was left,
  // with a button still spinning.
  useEffect(() => {
    const handlePageShow = e => {
      if (e.persisted) {
        onClearRedirect();
      }
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, [onClearRedirect]);

  const handleSelect = ({ action, planId }) => {
    onRedirectToStripe({ action, planId })
      .then(({ url }) => window.location.assign(url))
      // The error is in the page state
      .catch(() => null);
  };

  const title = intl.formatMessage({ id: 'ManageSubscriptionPage.title' });
  const showManageListingsLink = showCreateListingLinkForUser(config, currentUser);
  const { showPayoutDetails, showPaymentMethods } = showPaymentDetailsForUser(config, currentUser);
  const accountSettingsNavProps = {
    currentPage: 'ManageSubscriptionPage',
    showPaymentMethods,
    showPayoutDetails,
  };

  const showLoading = loadInProgress && plans.length === 0;

  return (
    <Page title={title} scrollingDisabled={scrollingDisabled}>
      <LayoutSideNavigation
        topbar={
          <>
            <TopbarContainer
              desktopClassName={css.desktopTopbar}
              mobileClassName={css.mobileTopbar}
            />
            <UserNav
              currentPage="ManageSubscriptionPage"
              showManageListingsLink={showManageListingsLink}
            />
          </>
        }
        sideNav={null}
        useAccountSettingsNav
        accountSettingsNavProps={accountSettingsNavProps}
        footer={<FooterContainer />}
        intl={intl}
      >
        <div className={css.content}>
          <H3 as="h1">
            <FormattedMessage id="ManageSubscriptionPage.heading" />
          </H3>

          {isLoaded ? (
            <StripeReturnNotice stripeReturn={stripeReturn} membership={membership} plans={plans} />
          ) : null}

          {membership ? (
            <MembershipStatus membership={membership} plans={plans} intl={intl} />
          ) : (
            <p className={css.intro}>
              <FormattedMessage id="ManageSubscriptionPage.intro" />
            </p>
          )}

          {loadError ? (
            <Notice type="error" role="alert">
              <FormattedMessage
                id={getErrorMessageId(loadError, 'ManageSubscriptionPage.loadFailed')}
              />
            </Notice>
          ) : null}
          {redirectError ? (
            <Notice type="error" role="alert">
              <FormattedMessage
                id={getErrorMessageId(redirectError, 'ManageSubscriptionPage.redirectFailed')}
              />
            </Notice>
          ) : null}

          {showLoading ? (
            <p className={css.loading} role="status">
              <IconSpinner />
              <FormattedMessage id="ManageSubscriptionPage.loading" />
            </p>
          ) : null}

          {plans.length > 0 ? (
            <ul className={css.plans}>
              {plans.map(plan => {
                const { labelId, isCurrent, ...target } = getPlanAction(plan, plans, membership);
                const isThisRedirect =
                  !!redirectTarget &&
                  redirectTarget.action === target.action &&
                  redirectTarget.planId === target.planId;
                return (
                  <li key={plan.id}>
                    <PlanCard
                      plan={plan}
                      priceLabel={formatPlanPrice(intl, plan)}
                      isCurrent={!!isCurrent}
                      ctaLabel={intl.formatMessage({ id: labelId })}
                      onSelect={() => handleSelect(target)}
                      inProgress={isThisRedirect}
                      disabled={!!redirectTarget && !isThisRedirect}
                    />
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      </LayoutSideNavigation>
    </Page>
  );
};

const mapStateToProps = state => {
  const {
    plans,
    membership,
    loadInProgress,
    loadError,
    redirectTarget,
    redirectError,
  } = state.ManageSubscriptionPage;
  return {
    currentUser: state.user.currentUser,
    scrollingDisabled: isScrollingDisabled(state),
    plans,
    membership,
    loadInProgress,
    loadError,
    redirectTarget,
    redirectError,
  };
};

const mapDispatchToProps = dispatch => ({
  onRedirectToStripe: params => dispatch(redirectToStripeThunk(params)).unwrap(),
  onClearRedirect: () => dispatch(clearRedirect()),
});

const ManageSubscriptionPage = compose(
  connect(
    mapStateToProps,
    mapDispatchToProps
  )
)(ManageSubscriptionPageComponent);

export default ManageSubscriptionPage;
