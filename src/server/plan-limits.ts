import { checkUsageLimit, type QuotaCheckResult } from './entitlements.ts';

export type PlanLimitResource = 'invoicesPerMonth' | 'teamUsers' | 'businesses' | 'branches' | 'warehouses' | 'customers' | 'products' | 'emailsPerMonth';

export type PlanLimitCheckResult = QuotaCheckResult;

export async function checkOrgPlanLimit(params: {
  orgId: number;
  ownerUserId?: number;
  resource: PlanLimitResource;
}): Promise<PlanLimitCheckResult> {
  return checkUsageLimit(params);
}
