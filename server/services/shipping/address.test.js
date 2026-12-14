const {
  pickAddressInput,
  isCompleteAddress,
  hasPhone,
  readAddressCheck,
  toSavedAddress,
  getShipToAddress,
  getShipFromAddress,
  toShippoAddress,
} = require('./address');

const entered = {
  name: 'Test Member',
  phone: '',
  street1: '215 clayton st',
  street2: '',
  city: 'san francisco',
  state: 'CA',
  zip: '94117',
  country: 'US',
};

describe('pickAddressInput', () => {
  it('trims fields, uppercases the state and forces the US', () => {
    const input = { name: '  Test  Member ', state: 'ca', country: 'FI', extra: 'x', zip: 94117 };
    expect(pickAddressInput(input)).toEqual({
      name: 'Test Member',
      phone: '',
      street1: '',
      street2: '',
      city: '',
      state: 'CA',
      zip: '',
      country: 'US',
    });
  });
});

describe('isCompleteAddress', () => {
  it('needs name, street, city, a 2-letter state and a US ZIP code', () => {
    expect(isCompleteAddress(entered)).toBe(true);
    expect(isCompleteAddress({ ...entered, zip: '94117-1234' })).toBe(true);
    expect(isCompleteAddress({ ...entered, zip: '9411' })).toBe(false);
    expect(isCompleteAddress({ ...entered, state: 'California' })).toBe(false);
    expect(isCompleteAddress({ ...entered, name: '' })).toBe(false);
    expect(isCompleteAddress(null)).toBe(false);
  });
});

describe('hasPhone', () => {
  it('needs a US phone number', () => {
    expect(hasPhone({ phone: '(415) 555-0100' })).toBe(true);
    expect(hasPhone({ phone: '+1 415 555 0100' })).toBe(true);
    expect(hasPhone({ phone: '555-0100' })).toBe(false);
    expect(hasPhone({ phone: '' })).toBe(false);
    expect(hasPhone(null)).toBe(false);
  });
});

describe('readAddressCheck', () => {
  const recommended = {
    address_line_1: '215 Clayton St',
    city_locality: 'San Francisco',
    state_province: 'CA',
    postal_code: '94117-1913',
  };

  it('accepts a valid address with the corrected version as the suggestion', () => {
    const check = readAddressCheck(
      {
        recommended_address: recommended,
        analysis: {
          validation_result: { value: 'valid', reasons: [] },
          address_type: 'residential',
        },
      },
      entered
    );
    expect(check.isValid).toBe(true);
    expect(check.addressType).toBe('residential');
    expect(check.suggestion).toEqual({
      ...entered,
      street1: '215 Clayton St',
      city: 'San Francisco',
      zip: '94117-1913',
    });
  });

  it('lets the member confirm an address that only misses its apartment number', () => {
    const check = readAddressCheck(
      {
        analysis: {
          validation_result: {
            value: 'invalid',
            reasons: [
              {
                code: 'address_confirmed_missing_secondary',
                type: 'error',
                description: 'Missing apartment',
              },
            ],
          },
          address_type: 'commercial',
        },
      },
      entered
    );
    expect(check).toEqual({
      isValid: false,
      canConfirm: true,
      reasons: ['Missing apartment'],
      suggestion: null,
      addressType: 'commercial',
    });
  });

  it("doesn't let the member confirm an address Shippo can't find", () => {
    const check = readAddressCheck(
      {
        analysis: {
          validation_result: {
            value: 'invalid',
            reasons: [{ code: 'zip_post_code_not_found', type: 'error', description: 'No ZIP' }],
          },
        },
      },
      entered
    );
    expect(check.canConfirm).toBe(false);
    expect(check.addressType).toBe('unknown');
  });

  it("accepts Shippo's confident corrections without asking the member", () => {
    const check = readAddressCheck(
      {
        recommended_address: { ...recommended, confidence_result: { score: 'high' } },
        analysis: {
          validation_result: {
            value: 'partially_valid',
            reasons: [{ code: 'city_state_corrected', type: 'correction', description: 'Fixed' }],
          },
        },
      },
      entered
    );
    expect(check.isValid).toBe(true);
    expect(check.suggestion.zip).toBe('94117-1913');
  });

  it('lets the member confirm a partially valid address, and drops a same-as-entered suggestion', () => {
    const check = readAddressCheck(
      {
        recommended_address: {
          address_line_1: '215 CLAYTON ST',
          city_locality: 'SAN FRANCISCO',
          state_province: 'CA',
          postal_code: '94117',
        },
        analysis: { validation_result: { value: 'partially_valid', reasons: [] } },
      },
      entered
    );
    expect(check.canConfirm).toBe(true);
    expect(check.suggestion).toBe(null);
  });
});

describe('saved address', () => {
  const now = new Date('2026-12-09T12:00:00.000Z');

  it('records how it was verified and whether it is residential', () => {
    const saved = toSavedAddress(
      entered,
      { addressType: 'residential', verifiedBy: 'shippo' },
      now
    );
    expect(saved).toEqual({
      ...entered,
      isResidential: true,
      verifiedBy: 'shippo',
      verifiedAt: '2026-12-09T12:00:00.000Z',
    });
    expect(
      toSavedAddress(entered, { addressType: 'po_box', verifiedBy: 'member' }, now).isResidential
    ).toBe(null);
  });

  it('reads both addresses from the profile, ignoring incomplete ones', () => {
    const shipFrom = { ...entered, street1: '1 Main St' };
    const withBoth = {
      attributes: {
        profile: { privateData: { shipToAddress: entered, shipFromAddress: shipFrom } },
      },
    };
    expect(getShipToAddress(withBoth)).toEqual(entered);
    expect(getShipFromAddress(withBoth)).toEqual(shipFrom);

    const shipToOnly = { attributes: { profile: { privateData: { shipToAddress: entered } } } };
    expect(getShipFromAddress(shipToOnly)).toEqual(entered);

    const incomplete = {
      attributes: { profile: { privateData: { shipToAddress: { name: 'A' } } } },
    };
    expect(getShipToAddress(incomplete)).toBe(null);
    expect(getShipFromAddress(incomplete)).toBe(null);
  });

  it('maps to a Shippo address without empty optional fields', () => {
    expect(toShippoAddress({ ...entered, isResidential: true })).toEqual({
      name: 'Test Member',
      street1: '215 clayton st',
      city: 'san francisco',
      state: 'CA',
      zip: '94117',
      country: 'US',
      isResidential: true,
    });
  });
});
