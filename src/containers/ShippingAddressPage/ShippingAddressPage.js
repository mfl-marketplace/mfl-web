import React from 'react';
import { compose } from 'redux';
import { connect } from 'react-redux';

import { useConfiguration } from '../../context/configurationContext';
import { FormattedMessage, useIntl } from '../../util/reactIntl';
import { isScrollingDisabled } from '../../ducks/ui.duck';
import { showCreateListingLinkForUser, showPaymentDetailsForUser } from '../../util/userHelpers';

import { Page, UserNav, H3, LayoutSideNavigation, ShippingAddressTabs } from '../../components';

import TopbarContainer from '../../containers/TopbarContainer/TopbarContainer';
import FooterContainer from '../../containers/FooterContainer/FooterContainer';

import css from './ShippingAddressPage.module.css';

/**
 * Account settings tab where members save their ship-to and ship-from addresses. The server
 * checks each with Shippo before saving it to the member's private data.
 */
export const ShippingAddressPageComponent = props => {
  const config = useConfiguration();
  const intl = useIntl();
  const { currentUser, scrollingDisabled } = props;

  const title = intl.formatMessage({ id: 'ShippingAddressPage.title' });
  const showManageListingsLink = showCreateListingLinkForUser(config, currentUser);
  const { showPayoutDetails, showPaymentMethods } = showPaymentDetailsForUser(config, currentUser);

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
              currentPage="ShippingAddressPage"
              showManageListingsLink={showManageListingsLink}
            />
          </>
        }
        sideNav={null}
        useAccountSettingsNav
        accountSettingsNavProps={{
          currentPage: 'ShippingAddressPage',
          showPaymentMethods,
          showPayoutDetails,
        }}
        footer={<FooterContainer />}
        intl={intl}
      >
        <div className={css.content}>
          <H3 as="h1">
            <FormattedMessage id="ShippingAddressPage.heading" />
          </H3>
          <p className={css.intro}>
            <FormattedMessage id="ShippingAddressPage.intro" />
          </p>
          <ShippingAddressTabs currentUser={currentUser} />
        </div>
      </LayoutSideNavigation>
    </Page>
  );
};

const mapStateToProps = state => ({
  currentUser: state.user.currentUser,
  scrollingDisabled: isScrollingDisabled(state),
});

const ShippingAddressPage = compose(connect(mapStateToProps))(ShippingAddressPageComponent);

export default ShippingAddressPage;
