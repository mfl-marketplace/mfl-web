const { toCents, pickRate, addressKey } = require('./rates');

const rate = (token, amount, extra = {}) => ({
  objectId: `rate_${token}_${amount}`,
  amount,
  currency: 'USD',
  provider: 'USPS',
  servicelevel: { token, name: token },
  ...extra,
});

describe('toCents', () => {
  it('turns Shippo dollar amounts into cents', () => {
    expect(toCents('6.29')).toBe(629);
    expect(toCents('14.33')).toBe(1433);
    expect(toCents('0.1')).toBe(10);
  });
});

describe('pickRate', () => {
  const rates = [
    rate('usps_priority', '8.41'),
    rate('usps_ground_advantage', '6.65'),
    rate('usps_priority_express', '32.51'),
  ];

  it('takes the preferred service', () => {
    expect(pickRate(rates, ['usps_priority']).objectId).toBe('rate_usps_priority_8.41');
  });

  it('takes the cheapest rate when no preferred service is offered', () => {
    expect(pickRate(rates, ['ups_ground']).objectId).toBe('rate_usps_ground_advantage_6.65');
  });

  it('skips rates in other currencies and broken rates', () => {
    const odd = [
      rate('usps_ground_advantage', '1.00', { currency: 'CAD' }),
      rate('usps_ground_advantage', 'n/a'),
      rate('usps_priority', '9.00'),
    ];
    expect(pickRate(odd, ['usps_ground_advantage']).objectId).toBe('rate_usps_priority_9.00');
  });

  it('gives null without rates', () => {
    expect(pickRate([], ['usps_ground_advantage'])).toBeNull();
    expect(pickRate(undefined)).toBeNull();
  });
});

describe('addressKey', () => {
  const home = {
    name: 'Ada Brick',
    street1: '215 Clayton St',
    city: 'San Francisco',
    state: 'CA',
    zip: '94117',
    country: 'US',
  };

  it('is the same for the same address, whatever the case and spaces', () => {
    expect(addressKey({ ...home, street1: ' 215 CLAYTON ST ' })).toBe(addressKey(home));
  });

  it('changes with the address and keeps no address text', () => {
    expect(addressKey({ ...home, zip: '94103' })).not.toBe(addressKey(home));
    expect(addressKey(home)).toMatch(/^[0-9a-f]{16}$/);
  });
});
