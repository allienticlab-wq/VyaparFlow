import assert from 'node:assert/strict';
import test from 'node:test';
import { computeCouponDiscount, evaluateSubscriptionAccess } from '../src/server/entitlements.ts';
import { shouldShowPlatformBranding } from '../src/shared/plans.ts';

test('computeCouponDiscount handles percent, fixed, caps, minPurchase, and trial_days', () => {
  assert.equal(computeCouponDiscount({ subtotalInr: 1000, discountType: 'percent', discountValue: 20 }), 200);
  assert.equal(computeCouponDiscount({ subtotalInr: 1000, discountType: 'percent', discountValue: 150 }), 1000);
  assert.equal(computeCouponDiscount({ subtotalInr: 1000, discountType: 'fixed', discountValue: 250 }), 250);
  assert.equal(computeCouponDiscount({ subtotalInr: 200, discountType: 'fixed', discountValue: 500 }), 200);
  assert.equal(computeCouponDiscount({ subtotalInr: 400, discountType: 'percent', discountValue: 20, minPurchaseInr: 500 }), 0);
  assert.equal(computeCouponDiscount({ subtotalInr: 1000, discountType: 'trial_days', discountValue: 14 }), 0);
});

test('evaluateSubscriptionAccess enforces all lifecycle states accurately', () => {
  const now = Date.now();
  const future = new Date(now + 10 * 86400_000);
  const past = new Date(now - 2 * 86400_000);
  const farPast = new Date(now - 20 * 86400_000);

  // Suspended org blocks read & write access
  const suspended = evaluateSubscriptionAccess({ orgStatus: 'suspended', subStatus: 'active', currentPeriodEnd: future });
  assert.equal(suspended.isSuspended, true);
  assert.equal(suspended.isAllowedWrite, false);
  assert.equal(suspended.isAllowedRead, false);
  assert.equal(suspended.status, 'suspended');

  // Free forever stays active
  const free = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'active', isFree: true, currentPeriodEnd: past });
  assert.equal(free.isAllowedWrite, true);
  assert.equal(free.isExpired, false);

  // Active paid subscription in period
  const active = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'active', currentPeriodEnd: future });
  assert.equal(active.isAllowedWrite, true);
  assert.equal(active.status, 'active');

  // Trialing within trial period
  const trialing = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'trialing', trialEndsAt: future });
  assert.equal(trialing.isAllowedWrite, true);
  assert.equal(trialing.status, 'trialing');

  // Grace period after period end (still allows access during grace)
  const grace = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'active', currentPeriodEnd: past, graceDays: 7 });
  assert.equal(grace.status, 'grace_period');
  assert.equal(grace.isInGrace, true);

  // Expired after grace window ends
  const expired = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'active', currentPeriodEnd: farPast, graceDays: 7 });
  assert.equal(expired.status, 'expired');
  assert.equal(expired.isExpired, true);
  assert.equal(expired.isAllowedWrite, false);

  // Cancelled after period end transitions to expired (read-only)
  const cancelledAfter = evaluateSubscriptionAccess({ orgStatus: 'active', subStatus: 'cancelled', currentPeriodEnd: farPast });
  assert.equal(cancelledAfter.status, 'expired');
  assert.equal(cancelledAfter.isExpired, true);
  assert.equal(cancelledAfter.isAllowedWrite, false);
});

test('shouldShowPlatformBranding enforces VyaparFlow footer on low tiers and honors entitlement overrides', () => {
  // Default plan fallback without server entitlement flag
  assert.equal(shouldShowPlatformBranding('free'), true);
  assert.equal(shouldShowPlatformBranding('starter'), true);
  assert.equal(shouldShowPlatformBranding(undefined), true);
  assert.equal(shouldShowPlatformBranding('growth'), false);
  assert.equal(shouldShowPlatformBranding('enterprise'), false);

  // Authoritative server entitlement flag overrides plan name (e.g. add-on or admin toggle)
  assert.equal(shouldShowPlatformBranding('free', true), false);
  assert.equal(shouldShowPlatformBranding('starter', true), false);
  assert.equal(shouldShowPlatformBranding('growth', false), true);
  assert.equal(shouldShowPlatformBranding('enterprise', false), true);
});
