import React from 'react';
import classNames from 'classnames';

import { FormattedMessage } from '../../util/reactIntl';
import AspectRatioWrapper from '../AspectRatioWrapper/AspectRatioWrapper';
import ResponsiveImage from '../ResponsiveImage/ResponsiveImage';

import css from './TradeFigurePicker.module.css';

/**
 * A list of figures to choose one from, e.g. the member's own figures to offer in a trade.
 *
 * @component
 * @param {Object} props
 * @param {string} [props.className]
 * @param {string} props.name Radio group name
 * @param {Array<Object>} props.figures Listing entities with images
 * @param {string} [props.selectedId] Selected listing id (uuid string)
 * @param {Function} props.onSelect listingId => void
 * @param {string} [props.highlightId] A figure to mark as asked for (uuid string)
 * @param {boolean} [props.disabled]
 * @returns {JSX.Element}
 */
const TradeFigurePicker = props => {
  const { className, name, figures, selectedId, onSelect, highlightId, disabled = false } = props;
  return (
    <ul className={classNames(css.root, className)}>
      {figures.map(figure => {
        const id = figure.id.uuid;
        const title = figure.attributes.title;
        const image = figure.images?.[0];
        const isSelected = id === selectedId;
        return (
          <li key={id}>
            <label className={classNames(css.figure, { [css.selected]: isSelected })}>
              <input
                className={css.radio}
                type="radio"
                name={name}
                value={id}
                checked={isSelected}
                disabled={disabled}
                onChange={() => onSelect(id)}
              />
              <AspectRatioWrapper className={css.imageWrapper} width={1} height={1}>
                {image ? (
                  <ResponsiveImage
                    rootClassName={css.image}
                    alt={title}
                    image={image}
                    variants={['listing-card', 'listing-card-2x']}
                    sizes="72px"
                  />
                ) : (
                  <div className={css.noImage} />
                )}
              </AspectRatioWrapper>
              <span className={css.title}>{title}</span>
              {id === highlightId ? (
                <span className={css.highlight}>
                  <FormattedMessage id="TradeFigurePicker.askedFor" />
                </span>
              ) : null}
            </label>
          </li>
        );
      })}
    </ul>
  );
};

export default TradeFigurePicker;
