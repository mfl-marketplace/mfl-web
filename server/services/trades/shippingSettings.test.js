const { markupCents, paymentMethodConfiguration } = require('./shippingSettings');

describe('markupCents', () => {
  it('defaults to $1', () => {
    expect(markupCents({})).toBe(100);
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: '' })).toBe(100);
  });

  it('reads whole cents, zero included', () => {
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: '150' })).toBe(150);
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: '0' })).toBe(0);
  });

  it('falls back to the default for anything else', () => {
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: '1.5' })).toBe(100);
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: '-1' })).toBe(100);
    expect(markupCents({ TRADE_SHIPPING_MARKUP_CENTS: 'abc' })).toBe(100);
  });
});

describe('paymentMethodConfiguration', () => {
  it('reads a configuration id', () => {
    const env = { STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION: ' pmc_1Abc ' };
    expect(paymentMethodConfiguration(env)).toBe('pmc_1Abc');
  });

  it('is null when missing or not an id', () => {
    expect(paymentMethodConfiguration({})).toBeNull();
    expect(
      paymentMethodConfiguration({ STRIPE_TRADE_PAYMENT_METHOD_CONFIGURATION: 'card' })
    ).toBeNull();
  });
});
