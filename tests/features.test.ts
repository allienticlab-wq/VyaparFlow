import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getEffectiveLimit,
  getFeatureState,
  isFeatureEnabled,
  isFeatureGloballyDisabled,
  VIEW_TO_FEATURE_KEY,
} from '../src/lib/features.ts';
import type { WorkspaceData } from '../src/types/app.ts';

function mockWorkspace(
  features?: Record<string, { enabled: boolean; limit: number; source: string }>,
  limits?: Record<string, number>,
): WorkspaceData {
  return {
    entitlements: {
      customBranding: false,
      showPlatformBranding: true,
      features,
      limits,
    },
  } as unknown as WorkspaceData;
}

test('defaults unknown or missing feature flags to enabled so legacy workspaces never break', () => {
  const ws = mockWorkspace({});
  assert.equal(isFeatureEnabled(ws, 'invoice_management'), true);
  assert.equal(isFeatureGloballyDisabled(ws, 'invoice_management'), false);
  assert.deepEqual(getFeatureState(ws, 'unknown_key'), {
    enabled: true,
    limit: -1,
    source: 'default',
  });
});

test('distinguishes global kill switch from plan-disabled feature', () => {
  const ws = mockWorkspace({
    pos_billing: { enabled: false, limit: -1, source: 'global_disabled' },
    eway_bill: { enabled: false, limit: -1, source: 'plan' },
    whatsapp_integration: { enabled: true, limit: -1, source: 'override' },
  });
  assert.equal(isFeatureEnabled(ws, 'pos_billing'), false);
  assert.equal(isFeatureGloballyDisabled(ws, 'pos_billing'), true);
  assert.equal(isFeatureEnabled(ws, 'eway_bill'), false);
  assert.equal(isFeatureGloballyDisabled(ws, 'eway_bill'), false);
  assert.equal(isFeatureEnabled(ws, 'whatsapp_integration'), true);
});

test('prefers admin-configured effective limits over static plan fallbacks', () => {
  const ws = mockWorkspace({}, { invoicesPerMonth: 250 });
  assert.equal(getEffectiveLimit(ws, 'invoicesPerMonth', 10), 250);
  assert.equal(getEffectiveLimit(ws, 'users', 3), 3);
  assert.equal(getEffectiveLimit(null, 'invoicesPerMonth', 10), 10);
});

test('maps every gated customer navigation view to a non-empty registry key', () => {
  const keys = ['invoices', 'quotes', 'recurring', 'pos', 'store', 'inventory', 'purchases', 'expenses', 'time-tracking'] as const;
  for (const view of keys) {
    assert.ok(VIEW_TO_FEATURE_KEY[view], `Expected feature key for view ${view}`);
  }
});
