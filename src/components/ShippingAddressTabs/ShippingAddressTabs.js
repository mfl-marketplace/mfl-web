import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import { FormattedMessage, useIntl } from '../../util/reactIntl';
import {
  SHIP_TO,
  SHIP_FROM,
  formatAddressLines,
  getShipToAddress,
  getOwnShipFromAddress,
} from '../../util/shippingAddress';
import {
  saveShippingAddressThunk,
  clearShippingAddressState,
} from '../../ducks/shippingAddress.duck';

import { SecondaryButton, SecondaryButtonInline } from '../Button/Button';
import { ButtonTabNavHorizontal } from '../TabNavHorizontal/TabNavHorizontal';
import ShippingAddressForm from '../ShippingAddressForm/ShippingAddressForm';

import css from './ShippingAddressTabs.module.css';

const SavedAddress = ({ titleId, address }) => (
  <div className={css.saved}>
    <p className={css.savedTitle}>
      <FormattedMessage id={titleId} />
    </p>
    <address className={css.address}>
      <span>{address.name}</span>
      {formatAddressLines(address).map(line => (
        <span key={line}>{line}</span>
      ))}
      {address.phone ? <span>{address.phone}</span> : null}
    </address>
    <p className={css.verifiedBy}>
      <FormattedMessage
        id={
          address.verifiedBy === 'member'
            ? 'ShippingAddressPage.confirmedByMember'
            : 'ShippingAddressPage.verifiedByShippo'
        }
      />
    </p>
  </div>
);

const SavedNotice = () => (
  <p className={css.success} role="status">
    <FormattedMessage id="ShippingAddressPage.savedNotice" />
  </p>
);

// True once a save of this address kind succeeds while the panel is open
const useSavedNow = saveCount => {
  const [initialSaveCount] = useState(saveCount);
  return saveCount > initialSaveCount;
};

const submitText = hasAddress => (
  <FormattedMessage id={hasAddress ? 'ShippingAddressPage.update' : 'ShippingAddressPage.save'} />
);

// Where parcels come to the member
const ShipToPanel = ({ currentUser, kindState, onSave, formIdPrefix }) => {
  const savedNow = useSavedNow(kindState.saveCount);
  const address = getShipToAddress(currentUser);
  return (
    <>
      <p className={css.intro}>
        <FormattedMessage id="ShippingAddressPage.shipToIntro" />
      </p>
      {savedNow ? <SavedNotice /> : null}
      {address ? (
        <SavedAddress titleId="ShippingAddressPage.savedShipToTitle" address={address} />
      ) : null}
      <ShippingAddressForm
        formId={`${formIdPrefix}ShipToAddressForm`}
        initialValues={address}
        onSubmit={values => onSave({ kind: SHIP_TO, ...values })}
        inProgress={kindState.inProgress}
        saveError={kindState.error}
        saved={savedNow}
        submitButtonText={submitText(!!address)}
      />
    </>
  );
};

// Where the member sends parcels from. Without a separate address, that's the ship-to address.
const ShipFromPanel = ({ currentUser, kindState, onSave, formIdPrefix }) => {
  const savedNow = useSavedNow(kindState.saveCount);
  const shipTo = getShipToAddress(currentUser);
  const ownShipFrom = getOwnShipFromAddress(currentUser);
  const [wantsDifferent, setWantsDifferent] = useState(false);

  const intro = (
    <p className={css.intro}>
      <FormattedMessage id="ShippingAddressPage.shipFromIntro" />
    </p>
  );

  if (shipTo && !ownShipFrom && !wantsDifferent) {
    return (
      <>
        {intro}
        {savedNow ? <SavedNotice /> : null}
        <SavedAddress titleId="ShippingAddressPage.sameAsShipToTitle" address={shipTo} />
        <SecondaryButton
          type="button"
          className={css.differentButton}
          onClick={() => setWantsDifferent(true)}
        >
          <FormattedMessage id="ShippingAddressPage.useDifferentShipFrom" />
        </SecondaryButton>
      </>
    );
  }

  const useShipToAction = shipTo ? (
    <SecondaryButtonInline
      type="button"
      className={css.useShipToButton}
      disabled={kindState.inProgress}
      onClick={() => {
        setWantsDifferent(false);
        if (ownShipFrom) {
          onSave({ kind: SHIP_FROM, sameAsShipTo: true });
        }
      }}
    >
      <FormattedMessage id="ShippingAddressPage.useShipToForShipFrom" />
    </SecondaryButtonInline>
  ) : null;

  return (
    <>
      {intro}
      {savedNow ? <SavedNotice /> : null}
      {ownShipFrom ? (
        <SavedAddress titleId="ShippingAddressPage.savedShipFromTitle" address={ownShipFrom} />
      ) : null}
      <ShippingAddressForm
        formId={`${formIdPrefix}ShipFromAddressForm`}
        initialValues={ownShipFrom}
        onSubmit={values => onSave({ kind: SHIP_FROM, ...values })}
        inProgress={kindState.inProgress}
        saveError={kindState.error}
        saved={savedNow}
        submitButtonText={submitText(!!ownShipFrom)}
        secondaryAction={useShipToAction}
      />
    </>
  );
};

/**
 * The member's ship-to and ship-from addresses on two tabs, each with its form. The server checks
 * each address with Shippo before saving it to the member's private data. Used on the Shipping
 * address page and at the trade's shipping payment.
 *
 * @component
 * @param {Object} props
 * @param {string} [props.className]
 * @param {Object} props.currentUser With private data
 * @param {string} [props.formIdPrefix] Keeps form ids unique when the tabs show twice
 * @returns {JSX.Element}
 */
const ShippingAddressTabs = props => {
  const { className, currentUser, formIdPrefix = '' } = props;
  const intl = useIntl();
  const dispatch = useDispatch();
  const shippingAddressState = useSelector(state => state.shippingAddress);
  const [selectedKind, setSelectedKind] = useState(SHIP_TO);

  useEffect(() => {
    dispatch(clearShippingAddressState());
    return () => dispatch(clearShippingAddressState());
  }, [dispatch]);

  // The result is in the store; a rejected save shows its error in the form
  const onSave = params => dispatch(saveShippingAddressThunk(params));

  const tabs = [
    { kind: SHIP_TO, textId: 'ShippingAddressPage.shipToTab' },
    { kind: SHIP_FROM, textId: 'ShippingAddressPage.shipFromTab' },
  ].map(({ kind, textId }) => ({
    text: <FormattedMessage id={textId} />,
    selected: selectedKind === kind,
    onClick: () => setSelectedKind(kind),
  }));

  const Panel = selectedKind === SHIP_FROM ? ShipFromPanel : ShipToPanel;

  return (
    <div className={className}>
      <ButtonTabNavHorizontal
        className={css.tabs}
        tabs={tabs}
        ariaLabel={intl.formatMessage({ id: 'ShippingAddressPage.tabsLabel' })}
      />
      {currentUser ? (
        <Panel
          key={selectedKind}
          currentUser={currentUser}
          kindState={shippingAddressState[selectedKind]}
          onSave={onSave}
          formIdPrefix={formIdPrefix}
        />
      ) : null}
    </div>
  );
};

export default ShippingAddressTabs;
