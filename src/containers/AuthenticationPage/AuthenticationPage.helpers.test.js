import { getHandleSubmitSignup, getHandleSubmitConfirm } from './AuthenticationPage.helpers';

const signupValues = {
  email: 'joe@example.com',
  password: 'secret-password',
  fname: 'Joe',
  lname: 'Dunphy',
  terms: ['tos-and-privacy'],
};

describe('MiniFigLand age confirmation at sign-up', () => {
  it('records when the member confirmed being 18 or older, and keeps the checkbox out of protected data', () => {
    const submitSignup = jest.fn();
    getHandleSubmitSignup({ submitSignup, userFields: [], userTypes: [] })({
      ...signupValues,
      ageConfirmed: ['adult'],
    });

    const params = submitSignup.mock.calls[0][0];
    expect(params.privateData.ageConfirmedAt).toEqual(expect.any(String));
    expect(Number.isNaN(Date.parse(params.privateData.ageConfirmedAt))).toBe(false);
    expect(params.protectedData).not.toHaveProperty('ageConfirmed');
  });

  it('records nothing without the confirmation', () => {
    const submitSignup = jest.fn();
    getHandleSubmitSignup({ submitSignup, userFields: [], userTypes: [] })(signupValues);

    expect(submitSignup.mock.calls[0][0].privateData).not.toHaveProperty('ageConfirmedAt');
  });

  it('records the confirmation for a Google sign-up too', () => {
    const submitSingupWithIdp = jest.fn();
    getHandleSubmitConfirm({
      authInfo: { email: 'joe@example.com', firstName: 'Joe', lastName: 'Dunphy' },
      submitSingupWithIdp,
      userFields: [],
      userTypes: [],
    })({
      email: 'joe@example.com',
      firstName: 'Joe',
      lastName: 'Dunphy',
      terms: ['tos-and-privacy'],
      ageConfirmed: ['adult'],
    });

    const params = submitSingupWithIdp.mock.calls[0][0];
    expect(params.privateData.ageConfirmedAt).toEqual(expect.any(String));
    expect(params.protectedData).not.toHaveProperty('ageConfirmed');
  });
});
