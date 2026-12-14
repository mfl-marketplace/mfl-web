const { createCheckLimiter } = require('./checkLimiter');

describe('createCheckLimiter', () => {
  it('allows the limit per window and per member', () => {
    let time = 0;
    const limiter = createCheckLimiter({ limit: 2, windowMs: 1000, now: () => time });

    expect(limiter.tryCheck('a')).toBe(true);
    expect(limiter.tryCheck('a')).toBe(true);
    expect(limiter.tryCheck('a')).toBe(false);
    expect(limiter.tryCheck('b')).toBe(true);

    time = 1000;
    expect(limiter.tryCheck('a')).toBe(true);
  });
});
