/**
 * MiniFigLand memberships: three monthly plans (Explorer, Collector, Master Collector) sold with
 * Stripe Billing. A membership gives the rights to post listings and to start transactions (trade
 * requests). Stripe is the source of truth; the Sharetribe user gets a copy (see sync.js).
 *
 *   account.js         - plans and the user's membership; syncing on return from Stripe
 *   checkout.js        - Stripe Checkout for a new membership
 *   portal.js          - Stripe customer portal for members (change or cancel the plan, card,
 *                        invoices)
 *   webhooks.js        - Stripe events
 *   deleted-account.js - ends the membership when a member deletes their account
 */
const { isStripeConfigured } = require('../stripe');
const { isIntegrationApiConfigured } = require('../sharetribe');
const { getMembership, syncCurrentUser } = require('./account');
const { ensureCustomer, createCheckoutSession } = require('./checkout');
const { createBillingPortalSession } = require('./portal');
const { handleWebhookEvent } = require('./webhooks');
const { cancelMembershipOfDeletedAccount } = require('./deleted-account');
const errors = require('./errors');

const isConfigured = () => isStripeConfigured() && isIntegrationApiConfigured();

const whenConfigured = fn => async (...args) => {
  if (!isConfigured()) {
    throw new errors.MembershipError(errors.NOT_CONFIGURED, 503);
  }
  return fn(...args);
};

module.exports = {
  getMembership: whenConfigured(getMembership),
  syncCurrentUser: whenConfigured(syncCurrentUser),
  createCheckoutSession: whenConfigured(createCheckoutSession),
  // The member's Stripe customer, made if they have none yet (trade shipping payments use it too)
  ensureStripeCustomer: whenConfigured(ensureCustomer),
  createBillingPortalSession: whenConfigured(createBillingPortalSession),
  handleWebhookEvent: whenConfigured(handleWebhookEvent),
  // Without Stripe there are no memberships to end.
  cancelMembershipOfDeletedAccount: customerId =>
    isStripeConfigured() ? cancelMembershipOfDeletedAccount(customerId) : Promise.resolve([]),
  ...errors,
};
