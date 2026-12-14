jest.mock('../sharetribe');

const { assertCanTrade, assertEmailVerified } = require('./allowance');
const { REQUESTER_ID, REQUESTER_HOME, member } = require('./testFixtures');

const NOW = new Date('2026-12-09T12:00:00.000Z');

const withUsage = (user, tradeUsage) => ({
  ...user,
  attributes: {
    ...user.attributes,
    profile: {
      ...user.attributes.profile,
      metadata: { ...user.attributes.profile.metadata, tradeUsage },
    },
  },
});

describe('assertEmailVerified', () => {
  it('lets a member with a verified email address through', () => {
    expect(() => assertEmailVerified(member(REQUESTER_ID, REQUESTER_HOME))).not.toThrow();
  });

  it('stops a member whose email address is not verified', () => {
    const unverified = member(REQUESTER_ID, REQUESTER_HOME, { emailVerified: false });
    expect(() => assertEmailVerified(unverified)).toThrow(
      expect.objectContaining({ code: 'trade-email-unverified', status: 403 })
    );
  });

  it('stops a user without the attribute', () => {
    expect(() => assertEmailVerified({ attributes: {} })).toThrow(
      expect.objectContaining({ code: 'trade-email-unverified' })
    );
    expect(() => assertEmailVerified(null)).toThrow(
      expect.objectContaining({ code: 'trade-email-unverified' })
    );
  });
});

describe('assertCanTrade', () => {
  it('lets a member with a plan, trades left and a ship-to address through', () => {
    const user = withUsage(member(REQUESTER_ID, REQUESTER_HOME), { month: '2026-12', count: 3 });
    expect(() => assertCanTrade(user, NOW)).not.toThrow();
  });

  it('stops a user without a plan', () => {
    const user = member(REQUESTER_ID, REQUESTER_HOME, { tradesPerMonth: null });
    expect(() => assertCanTrade(user, NOW)).toThrow(
      expect.objectContaining({ code: 'trade-not-member', status: 403 })
    );
  });

  it("stops a member who has used this month's trades", () => {
    const user = withUsage(member(REQUESTER_ID, REQUESTER_HOME), { month: '2026-12', count: 4 });
    expect(() => assertCanTrade(user, NOW)).toThrow(
      expect.objectContaining({ code: 'trade-allowance-used', status: 403 })
    );
  });

  it("doesn't count last month's trades", () => {
    const user = withUsage(member(REQUESTER_ID, REQUESTER_HOME), { month: '2026-11', count: 4 });
    expect(() => assertCanTrade(user, NOW)).not.toThrow();
  });

  it('stops a member without a ship-to address', () => {
    expect(() => assertCanTrade(member(REQUESTER_ID, null), NOW)).toThrow(
      expect.objectContaining({ code: 'trade-address-missing', status: 409 })
    );
  });
});
