import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { branches, invoices, orgMembers, organizations, subscriptions, warehouses } from '../db/schema.ts';
import { getPlanById, type PlanId } from '../shared/plans.ts';

export type PlanLimitResource = 'invoicesPerMonth' | 'teamUsers' | 'businesses' | 'branches' | 'warehouses';

export interface PlanLimitCheckResult {
  allowed: boolean;
  resource: PlanLimitResource;
  planId: PlanId;
  planName: string;
  limit: number;
  used: number;
  message?: string;
}

const RESOURCE_LABELS: Record<PlanLimitResource, string> = {
  invoicesPerMonth: 'monthly GST invoices',
  teamUsers: 'team user logins',
  businesses: 'businesses',
  branches: 'branch GSTINs',
  warehouses: 'warehouses',
};

export async function checkOrgPlanLimit(params: {
  orgId: number;
  ownerUserId?: number;
  resource: PlanLimitResource;
}): Promise<PlanLimitCheckResult> {
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, params.orgId));
  const plan = getPlanById(sub?.planId ?? 'free');
  const limit = plan.limits[params.resource];

  if (limit < 0) {
    return {
      allowed: true,
      resource: params.resource,
      planId: plan.id,
      planName: plan.name,
      limit,
      used: 0,
    };
  }

  let used = 0;
  if (params.resource === 'invoicesPerMonth') {
    const monthPrefix = `${new Date().toISOString().slice(0, 7)}%`;
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(eq(invoices.orgId, params.orgId), sql`${invoices.issueDate} LIKE ${monthPrefix}`));
    used = Number(row?.count ?? 0);
  } else if (params.resource === 'teamUsers') {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(orgMembers)
      .where(and(eq(orgMembers.orgId, params.orgId), eq(orgMembers.status, 'active')));
    used = Number(row?.count ?? 0);
  } else if (params.resource === 'branches') {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(branches)
      .where(eq(branches.orgId, params.orgId));
    used = Number(row?.count ?? 0);
  } else if (params.resource === 'warehouses') {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(warehouses)
      .where(eq(warehouses.orgId, params.orgId));
    used = Number(row?.count ?? 0);
  } else if (params.resource === 'businesses' && params.ownerUserId) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(organizations)
      .where(eq(organizations.ownerUserId, params.ownerUserId));
    used = Number(row?.count ?? 0);
  }

  const allowed = used < limit;
  return {
    allowed,
    resource: params.resource,
    planId: plan.id,
    planName: plan.name,
    limit,
    used,
    message: allowed
      ? undefined
      : `You have reached your ${plan.name} plan limit of ${limit} ${RESOURCE_LABELS[params.resource]} (${used}/${limit}). Upgrade your plan to continue adding more.`,
  };
}
