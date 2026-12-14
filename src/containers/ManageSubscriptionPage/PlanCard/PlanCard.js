import React from 'react';
import classNames from 'classnames';

import { FormattedMessage } from '../../../util/reactIntl';
import { H4, PrimaryButton, SecondaryButton } from '../../../components';

import css from './PlanCard.module.css';

/**
 * A membership plan with its price, what it includes and one button.
 *
 * @component
 * @param {Object} props
 * @param {Object} props.plan Plan from the server (id, name, tradesPerMonth)
 * @param {string} props.priceLabel Formatted price, e.g. "$5.00 / month"
 * @param {boolean} props.isCurrent The member is subscribed to this plan
 * @param {string} props.ctaLabel Button text
 * @param {Function} props.onSelect Called when the button is clicked
 * @param {boolean} props.inProgress This plan's button is opening Stripe
 * @param {boolean} props.disabled Another plan's button is opening Stripe
 * @returns {JSX.Element}
 */
const PlanCard = props => {
  const { plan, priceLabel, isCurrent, ctaLabel, onSelect, inProgress, disabled } = props;
  const headingId = `plan-${plan.id}`;
  const Button = isCurrent ? SecondaryButton : PrimaryButton;

  return (
    <section
      className={classNames(css.root, { [css.current]: isCurrent })}
      aria-labelledby={headingId}
    >
      <div className={css.header}>
        <H4 as="h2" id={headingId} className={css.name}>
          {plan.name}
        </H4>
        {isCurrent ? (
          <span className={css.badge}>
            <FormattedMessage id="ManageSubscriptionPage.subscribedBadge" />
          </span>
        ) : null}
      </div>
      <p className={css.price}>{priceLabel}</p>
      <ul className={css.features}>
        {plan.tradesPerMonth != null ? (
          <li>
            <FormattedMessage
              id="ManageSubscriptionPage.tradesPerMonth"
              values={{ count: plan.tradesPerMonth }}
            />
          </li>
        ) : null}
        <li>
          <FormattedMessage id="ManageSubscriptionPage.unlimitedListings" />
        </li>
      </ul>
      <Button
        type="button"
        className={css.cta}
        onClick={onSelect}
        inProgress={inProgress}
        disabled={disabled}
        aria-describedby={headingId}
      >
        {ctaLabel}
      </Button>
    </section>
  );
};

export default PlanCard;
