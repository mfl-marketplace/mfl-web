/**
 * Counts each member's address checks in memory, so nobody can run up the Shippo bill (e.g. a
 * script resubmitting the form). Counts are per server process: enough to stop runaway use, not a
 * billing-grade quota.
 *
 * @param {Object} options
 * @param {number} options.limit Checks allowed per window
 * @param {number} options.windowMs Window length
 * @param {Function} [options.now] Clock, for tests
 * @returns {Object} { tryCheck(userId): boolean } false when the member is over the limit
 */
const createCheckLimiter = ({ limit, windowMs, now = () => Date.now() }) => {
  const checksByUser = new Map();

  const forget = time => {
    for (const [userId, times] of checksByUser) {
      if (!times.some(t => time - t < windowMs)) {
        checksByUser.delete(userId);
      }
    }
  };

  return {
    tryCheck: userId => {
      const time = now();
      const recent = (checksByUser.get(userId) || []).filter(t => time - t < windowMs);
      const allowed = recent.length < limit;
      if (allowed) {
        recent.push(time);
      }
      checksByUser.set(userId, recent);
      if (checksByUser.size > 10000) {
        forget(time);
      }
      return allowed;
    },
  };
};

module.exports = { createCheckLimiter };
