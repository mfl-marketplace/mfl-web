import { useMemo } from 'react';
import { useSelector } from 'react-redux';

import { denormalisedEntities } from './data';
import { types as sdkTypes } from './sdkLoader';

const { UUID } = sdkTypes;

/**
 * Entities from marketplaceData by id, e.g. listings or transactions. Unlike
 * getMarketplaceEntities in a selector, the result keeps its identity until the entities change,
 * so components don't render again on every store update.
 *
 * @param {string} type Entity type, e.g. 'listing', 'ownListing' or 'transaction'
 * @param {Array<UUID|null>} ids Missing ids are skipped
 * @returns {Array<Object>} Denormalised entities that are in the store
 */
const useMarketplaceEntities = (type, ids) => {
  const entities = useSelector(state => state.marketplaceData.entities);
  const key = ids
    .filter(Boolean)
    .map(id => id.uuid)
    .join(',');
  return useMemo(() => {
    const refs = key ? key.split(',').map(uuid => ({ id: new UUID(uuid), type })) : [];
    return denormalisedEntities(entities, refs, false);
  }, [entities, key, type]);
};

export default useMarketplaceEntities;
