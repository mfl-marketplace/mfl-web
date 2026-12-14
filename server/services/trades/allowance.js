const sharetribe = require('../sharetribe');
const { getShipToAddress } = require('../shipping');
const errors = require('./errors');

const { TradeError } = errors;

/**
 * Monthly trade allowance. Provisional rules, until the client decides:
 * - the allowance is the plan's tradesPerMonth (profile metadata, written by the membership sync);
 * - a trade counts for both members once both have paid for its shipping (the labels are bought),
 *   in that calendar month (UTC), so trades that never happen don't use it up;
 * - members are checked when they request, accept and pay.
 * The count lives in profile metadata (tradeUsage: { month, count }), which only the marketplace
 * can write.
 */

const monthOf = date => date.toISOString().slice(0, 7);

/**
 * @param {Object} user User entity with profile metadata
 * @param {Date} [now]
 * @returns {number} Trades counted this month
 */
const usedThisMonth = (user, now = new Date()) => {
  const usage = user?.attributes?.profile?.metadata?.tradeUsage;
  return usage?.month === monthOf(now) && Number.isInteger(usage.count) ? usage.count : 0;
};

/**
 * Throws unless the member may start or continue a trade: they have a plan with trades left this
 * month and a ship-to address.
 *
 * @param {Object} user Current user (Marketplace API) with profile metadata and private data
 * @param {Date} [now]
 * @throws {TradeError} NOT_MEMBER, ALLOWANCE_USED or ADDRESS_MISSING
 */
const assertCanTrade = (user, now = new Date()) => {
  const tradesPerMonth = user?.attributes?.profile?.metadata?.tradesPerMonth;
  if (!Number.isInteger(tradesPerMonth) || tradesPerMonth < 1) {
    throw new TradeError(errors.NOT_MEMBER, 403);
  }
  if (usedThisMonth(user, now) >= tradesPerMonth) {
    throw new TradeError(errors.ALLOWANCE_USED, 403, { tradesPerMonth });
  }
  if (!getShipToAddress(user)) {
    throw new TradeError(errors.ADDRESS_MISSING, 409);
  }
};

/**
 * Throws unless the member's email address is verified. Sharetribe sends no email to an
 * unverified address, so a member who requests or accepts a trade without one would miss its
 * notifications (a new request, payments due, labels ready).
 *
 * @param {Object} user Current user (Marketplace API)
 * @throws {TradeError} EMAIL_UNVERIFIED
 */
const assertEmailVerified = user => {
  if (user?.attributes?.emailVerified !== true) {
    throw new TradeError(errors.EMAIL_UNVERIFIED, 403);
  }
};

/**
 * Counts a trade for a member, now that both members have paid for its shipping.
 *
 * @param {string} userId
 * @param {Date} [now]
 * @returns {Promise<void>}
 */
const countTrade = async (userId, now = new Date()) => {
  const user = await sharetribe.showUser(userId);
  if (!user || user.attributes.deleted) {
    return;
  }
  await sharetribe.updateUserMetadata(userId, {
    tradeUsage: { month: monthOf(now), count: usedThisMonth(user, now) + 1 },
  });
};

module.exports = { usedThisMonth, assertCanTrade, assertEmailVerified, countTrade };
