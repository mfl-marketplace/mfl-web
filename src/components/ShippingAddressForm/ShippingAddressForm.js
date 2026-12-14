import React from 'react';
import { Form as FinalForm } from 'react-final-form';
import classNames from 'classnames';

import { FormattedMessage, useIntl } from '../../util/reactIntl';
import { required, composeValidators } from '../../util/validators';
import {
  ADDRESS_CHECK_LIMIT,
  ADDRESS_NOT_VERIFIED,
  formatAddressLines,
  toAddressFormValues,
} from '../../util/shippingAddress';
import getUsaStates from '../../translations/usaStates';

import Form from '../Form/Form';
import FieldTextInput from '../FieldTextInput/FieldTextInput';
import FieldSelect from '../FieldSelect/FieldSelect';
import FieldCheckbox from '../FieldCheckbox/FieldCheckbox';
import { PrimaryButton, SecondaryButtonInline } from '../Button/Button';

import css from './ShippingAddressForm.module.css';

const CONFIRM_FIELD = 'confirmAsEntered';
const CONFIRM_VALUE = 'yes';
const US_ZIP = /^\d{5}(-\d{4})?$/;

const usZip = message => value => (US_ZIP.test((value || '').trim()) ? undefined : message);

// A US phone number: 10 digits, or 11 starting with 1 (same rule as the server)
const usPhone = message => value => {
  const digits = (value || '').replace(/\D/g, '');
  const isValid = digits.length === 10 || (digits.length === 11 && digits.startsWith('1'));
  return isValid ? undefined : message;
};

/**
 * Why the address wasn't saved. When Shippo couldn't confirm it, shows Shippo's reasons, its
 * suggested address (with a button to use it) and, if allowed, a checkbox to keep the address as
 * entered.
 */
const SaveError = props => {
  const { error, formId, onUseSuggestion } = props;
  const isNotVerified = error.code === ADDRESS_NOT_VERIFIED;
  const messageId = isNotVerified
    ? 'ShippingAddressForm.notVerified'
    : error.code === ADDRESS_CHECK_LIMIT
    ? 'ShippingAddressForm.checkLimit'
    : 'ShippingAddressForm.saveFailed';

  return (
    <div className={css.error} role="alert">
      <p className={css.errorTitle}>
        <FormattedMessage id={messageId} />
      </p>
      {isNotVerified && error.reasons?.length > 0 ? (
        <ul className={css.reasons}>
          {error.reasons.map(reason => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
      {isNotVerified && error.suggestion ? (
        <div className={css.suggestion}>
          <p className={css.suggestionTitle}>
            <FormattedMessage id="ShippingAddressForm.suggestionTitle" />
          </p>
          <address className={css.address}>
            {formatAddressLines(error.suggestion).map(line => (
              <span key={line}>{line}</span>
            ))}
          </address>
          <SecondaryButtonInline type="button" onClick={() => onUseSuggestion(error.suggestion)}>
            <FormattedMessage id="ShippingAddressForm.useSuggestion" />
          </SecondaryButtonInline>
        </div>
      ) : null}
      {isNotVerified && error.canConfirm ? (
        <FieldCheckbox
          id={`${formId}.${CONFIRM_FIELD}`}
          className={css.confirm}
          name={CONFIRM_FIELD}
          value={CONFIRM_VALUE}
          label={<FormattedMessage id="ShippingAddressForm.confirmAsEntered" />}
        />
      ) : null}
    </div>
  );
};

/**
 * US shipping address form, used on the Shipping address page and when paying for a trade's
 * shipping. The server checks the address with Shippo before saving it.
 *
 * @component
 * @param {Object} props
 * @param {string} [props.className]
 * @param {string} [props.formId]
 * @param {Object} [props.initialValues] A saved address
 * @param {Function} props.onSubmit ({ address, confirmed }) => void
 * @param {boolean} [props.inProgress]
 * @param {Object} [props.saveError] { code, reasons, suggestion, canConfirm }
 * @param {boolean} [props.saved] The address was just saved
 * @param {ReactNode} [props.submitButtonText]
 * @param {ReactNode} [props.secondaryAction] E.g. a Cancel button next to the submit button
 * @returns {JSX.Element}
 */
const ShippingAddressForm = props => {
  const intl = useIntl();
  const {
    className,
    formId = 'ShippingAddressForm',
    initialValues,
    onSubmit,
    inProgress = false,
    saveError = null,
    saved = false,
    submitButtonText,
    secondaryAction = null,
  } = props;

  const usaStates = getUsaStates();
  const optionalText = intl.formatMessage({ id: 'ShippingAddressForm.optional' });
  const requiredField = messageId => required(intl.formatMessage({ id: messageId }));

  // Returns nothing: Final Form would read a returned value as submit errors and disable the
  // button. The save's outcome comes back through saveError and saved.
  const handleSubmit = values => {
    const { [CONFIRM_FIELD]: confirmAsEntered, ...address } = values;
    onSubmit({
      address: toAddressFormValues(address),
      confirmed: Array.isArray(confirmAsEntered) && confirmAsEntered.includes(CONFIRM_VALUE),
    });
  };

  return (
    <FinalForm
      initialValues={toAddressFormValues(initialValues)}
      onSubmit={handleSubmit}
      render={formRenderProps => {
        const { handleSubmit: submit, invalid, pristine, form } = formRenderProps;

        const useSuggestion = suggestion => {
          form.batch(() => {
            ['street1', 'street2', 'city', 'state', 'zip'].forEach(key =>
              form.change(key, suggestion[key] || '')
            );
            form.change(CONFIRM_FIELD, undefined);
          });
        };

        return (
          <Form className={classNames(css.root, className)} onSubmit={submit}>
            <div className={css.row}>
              <FieldTextInput
                id={`${formId}.name`}
                className={css.field}
                type="text"
                name="name"
                autoComplete="name"
                label={intl.formatMessage({ id: 'ShippingAddressForm.nameLabel' })}
                validate={requiredField('ShippingAddressForm.nameRequired')}
              />
              <FieldTextInput
                id={`${formId}.phone`}
                className={css.field}
                type="tel"
                name="phone"
                autoComplete="tel"
                label={intl.formatMessage({ id: 'ShippingAddressForm.phoneLabel' })}
                validate={composeValidators(
                  requiredField('ShippingAddressForm.phoneRequired'),
                  usPhone(intl.formatMessage({ id: 'ShippingAddressForm.phoneInvalid' }))
                )}
              />
            </div>
            <FieldTextInput
              id={`${formId}.street1`}
              className={css.field}
              type="text"
              name="street1"
              autoComplete="address-line1"
              label={intl.formatMessage({ id: 'ShippingAddressForm.street1Label' })}
              validate={requiredField('ShippingAddressForm.street1Required')}
            />
            <FieldTextInput
              id={`${formId}.street2`}
              className={css.field}
              type="text"
              name="street2"
              autoComplete="address-line2"
              label={intl.formatMessage(
                { id: 'ShippingAddressForm.street2Label' },
                { optionalText }
              )}
            />
            <div className={css.row}>
              <FieldTextInput
                id={`${formId}.city`}
                className={css.field}
                type="text"
                name="city"
                autoComplete="address-level2"
                label={intl.formatMessage({ id: 'ShippingAddressForm.cityLabel' })}
                validate={requiredField('ShippingAddressForm.cityRequired')}
              />
              <FieldSelect
                id={`${formId}.state`}
                className={css.field}
                name="state"
                autoComplete="address-level1"
                label={intl.formatMessage({ id: 'ShippingAddressForm.stateLabel' })}
                validate={requiredField('ShippingAddressForm.stateRequired')}
              >
                <option disabled value="">
                  {intl.formatMessage({ id: 'ShippingAddressForm.statePlaceholder' })}
                </option>
                {usaStates.map(state => (
                  <option key={state.code} value={state.code}>
                    {state.name}
                  </option>
                ))}
              </FieldSelect>
            </div>
            <div className={css.row}>
              <FieldTextInput
                id={`${formId}.zip`}
                className={css.field}
                type="text"
                name="zip"
                autoComplete="postal-code"
                inputMode="numeric"
                label={intl.formatMessage({ id: 'ShippingAddressForm.zipLabel' })}
                validate={composeValidators(
                  requiredField('ShippingAddressForm.zipRequired'),
                  usZip(intl.formatMessage({ id: 'ShippingAddressForm.zipInvalid' }))
                )}
              />
              <div className={css.field}>
                <span className={css.countryLabel}>
                  <FormattedMessage id="ShippingAddressForm.countryLabel" />
                </span>
                <span className={css.country}>
                  <FormattedMessage id="ShippingAddressForm.countryUnitedStates" />
                </span>
              </div>
            </div>

            {saveError ? (
              <SaveError error={saveError} formId={formId} onUseSuggestion={useSuggestion} />
            ) : null}

            <div className={css.actions}>
              <PrimaryButton
                className={css.submit}
                type="submit"
                inProgress={inProgress}
                ready={saved && pristine}
                disabled={invalid || inProgress}
              >
                {submitButtonText || <FormattedMessage id="ShippingAddressForm.submit" />}
              </PrimaryButton>
              {secondaryAction}
            </div>
          </Form>
        );
      }}
    />
  );
};

export default ShippingAddressForm;
