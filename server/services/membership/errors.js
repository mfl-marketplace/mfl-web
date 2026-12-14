/**
 * Errors the membership endpoints send to the browser as { code } with the given HTTP status.
 * Anything else is logged and answered with a generic 500.
 */
class MembershipError extends Error {
  /**
   * @param {string} code One of the codes below
   * @param {number} status HTTP status
   */
  constructor(code, status) {
    super(code);
    this.name = 'MembershipError';
    this.code = code;
    this.status = status;
  }
}

// Stripe or the Integration API credentials are not set on the server.
const NOT_CONFIGURED = 'membership-not-configured';
// The requested plan is not one of the membership plans.
const UNKNOWN_PLAN = 'membership-unknown-plan';
// The user already has a membership, so a new checkout would create a second subscription.
const MEMBERSHIP_EXISTS = 'membership-exists';
// The user has never subscribed, so there is no billing account to manage.
const NO_BILLING_ACCOUNT = 'membership-no-billing-account';
// The checkout session doesn't exist, isn't a subscription, or belongs to another user.
const INVALID_CHECKOUT_SESSION = 'membership-invalid-checkout-session';

module.exports = {
  MembershipError,
  NOT_CONFIGURED,
  UNKNOWN_PLAN,
  MEMBERSHIP_EXISTS,
  NO_BILLING_ACCOUNT,
  INVALID_CHECKOUT_SESSION,
};
