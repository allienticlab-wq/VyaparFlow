import type { NavView, WorkspaceData } from '../types/app.ts';

/**
 * Single source of truth mapping every customer-facing navigation view
 * to its corresponding Admin-controlled feature key in `feature_registry`.
 */
export const VIEW_TO_FEATURE_KEY: Partial<Record<NavView, string>> = {
  invoices: 'invoice_management',
  'invoice-editor': 'invoice_management',
  quotes: 'quotation_management',
  recurring: 'recurring_invoices',
  payments: 'payment_management',
  notes: 'credit_notes',
  parties: 'customer_management',
  items: 'product_management',
  inventory: 'inventory_management',
  purchases: 'purchase_orders',
  expenses: 'expense_management',
  'time-tracking': 'time_tracking',
  pos: 'pos_billing',
  store: 'online_storefront',
  reports: 'gst_invoicing',
  notifications: 'email_integration',
  'import-export': 'data_export',
};

export interface FeatureStateInfo {
  enabled: boolean;
  limit: number;
  source: string;
}

export function getFeatureState(
  workspace: WorkspaceData | null | undefined,
  featureKey: string,
): FeatureStateInfo {
  const entry = workspace?.entitlements?.features?.[featureKey];
  if (!entry) {
    return { enabled: true, limit: -1, source: 'default' };
  }
  return entry;
}

export function isFeatureEnabled(
  workspace: WorkspaceData | null | undefined,
  featureKey: string,
): boolean {
  return getFeatureState(workspace, featureKey).enabled;
}

export function isFeatureGloballyDisabled(
  workspace: WorkspaceData | null | undefined,
  featureKey: string,
): boolean {
  return getFeatureState(workspace, featureKey).source === 'global_disabled';
}

export function getEffectiveLimit(
  workspace: WorkspaceData | null | undefined,
  resourceKey: string,
  fallback: number,
): number {
  const val = workspace?.entitlements?.limits?.[resourceKey];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}
