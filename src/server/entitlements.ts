import type { NextFunction, Response } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  branches,
  featureRegistry,
  invoices,
  items,
  notifications,
  orgMembers,
  organizations,
  parties,
  saasAddons,
  saasPlanFeatures,
  saasPlans,
  subscriptionAddons,
  subscriptions,
  tenantFeatureOverrides,
  usageRecords,
  users,
  warehouses,
} from '../db/schema.ts';
import type { AuthRequest } from '../middleware/auth.ts';
import { getPlanById } from '../shared/plans.ts';

export type EffectiveSubStatus =
  | 'pending'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'grace_period'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export interface EffectiveFeature {
  key: string;
  name: string;
  category: string;
  enabled: boolean;
  limit: number; // -1 = unlimited
  source: 'global_disabled' | 'subscription_blocked' | 'tenant_override' | 'plan' | 'default';
  addonBonus: number;
  expiresAt?: string | null;
}

export interface SubscriptionCheckResult {
  orgId: number;
  orgStatus: string;
  status: EffectiveSubStatus;
  planSlug: string;
  planName: string;
  isAllowedWrite: boolean;
  isAllowedRead: boolean;
  isInGrace: boolean;
  isExpired: boolean;
  isSuspended: boolean;
  trialDaysRemaining: number;
  periodEnd: string | null;
  graceEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  reason?: string;
}

export interface QuotaCheckResult {
  allowed: boolean;
  resource: string;
  planId: string;
  planName: string;
  limit: number; // -1 = unlimited
  used: number;
  remaining: number; // -1 = unlimited
  percentUsed: number;
  message?: string;
}

const RESOURCE_TO_FEATURE_KEY: Record<string, string> = {
  invoicesPerMonth: 'invoice_management',
  teamUsers: 'team_management',
  branches: 'multi_branch',
  warehouses: 'inventory_management',
  customers: 'customer_management',
  products: 'product_management',
  emailsPerMonth: 'email_integration',
  businesses: 'businesses',
};

const RESOURCE_LABELS: Record<string, string> = {
  invoicesPerMonth: 'monthly GST invoices',
  teamUsers: 'team user logins',
  businesses: 'businesses',
  branches: 'branch GSTINs',
  warehouses: 'warehouses',
  customers: 'customers & vendors',
  products: 'catalog items',
  emailsPerMonth: 'monthly emails',
};

export function computeCouponDiscount(params: {
  subtotalInr: number;
  discountType: string;
  discountValue: number;
  minPurchaseInr?: number;
}): number {
  const subtotal = Math.max(0, Number(params.subtotalInr) || 0);
  if (params.minPurchaseInr && subtotal < params.minPurchaseInr) return 0;
  if (params.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, Number(params.discountValue) || 0));
    return Math.round(subtotal * (pct / 100) * 100) / 100;
  }
  if (params.discountType === 'fixed') {
    return Math.min(subtotal, Math.max(0, Math.round((Number(params.discountValue) || 0) * 100) / 100));
  }
  return 0;
}

export function evaluateSubscriptionAccess(params: {
  orgStatus?: string;
  subStatus?: string;
  trialEndsAt?: Date | null;
  currentPeriodEnd?: Date | null;
  graceEndsAt?: Date | null;
  isFree?: boolean;
  graceDays?: number;
}): {
  status: EffectiveSubStatus;
  isAllowedWrite: boolean;
  isAllowedRead: boolean;
  isInGrace: boolean;
  isExpired: boolean;
  isSuspended: boolean;
  trialDaysRemaining: number;
  reason?: string;
} {
  const now = Date.now();
  const orgStatus = (params.orgStatus || 'active').toLowerCase();
  if (orgStatus === 'suspended' || orgStatus === 'blocked') {
    return {
      status: 'suspended',
      isAllowedWrite: false,
      isAllowedRead: false,
      isInGrace: false,
      isExpired: false,
      isSuspended: true,
      trialDaysRemaining: 0,
      reason: 'Workspace is suspended by platform administration.',
    };
  }
  if (orgStatus === 'archived') {
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Workspace is archived (read-only access).',
    };
  }

  const rawStatus = (params.subStatus || 'active').toLowerCase();
  if (rawStatus === 'suspended') {
    return {
      status: 'suspended',
      isAllowedWrite: false,
      isAllowedRead: false,
      isInGrace: false,
      isExpired: false,
      isSuspended: true,
      trialDaysRemaining: 0,
      reason: 'Subscription is suspended.',
    };
  }

  if (params.isFree) {
    return {
      status: 'active',
      isAllowedWrite: true,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: false,
      isSuspended: false,
      trialDaysRemaining: 0,
    };
  }

  const trialEndMs = params.trialEndsAt ? params.trialEndsAt.getTime() : 0;
  const trialDaysRemaining = trialEndMs > now ? Math.ceil((trialEndMs - now) / 86400_000) : 0;
  const periodEndMs = params.currentPeriodEnd ? params.currentPeriodEnd.getTime() : 0;
  const graceMs = params.graceEndsAt
    ? params.graceEndsAt.getTime()
    : periodEndMs
      ? periodEndMs + (params.graceDays ?? 7) * 86400_000
      : 0;

  if (rawStatus === 'cancelled') {
    if (periodEndMs && periodEndMs > now) {
      return {
        status: 'cancelled',
        isAllowedWrite: true,
        isAllowedRead: true,
        isInGrace: false,
        isExpired: false,
        isSuspended: false,
        trialDaysRemaining,
        reason: 'Subscription cancelled; access remains until period end.',
      };
    }
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Subscription has ended. Read-only access enabled.',
    };
  }

  if (rawStatus === 'trialing') {
    if (!trialEndMs || trialEndMs > now) {
      return {
        status: 'trialing',
        isAllowedWrite: true,
        isAllowedRead: true,
        isInGrace: false,
        isExpired: false,
        isSuspended: false,
        trialDaysRemaining,
      };
    }
    if (graceMs && graceMs > now) {
      return {
        status: 'grace_period',
        isAllowedWrite: true,
        isAllowedRead: true,
        isInGrace: true,
        isExpired: false,
        isSuspended: false,
        trialDaysRemaining: 0,
        reason: 'Trial ended. Workspace is in grace period — upgrade to avoid read-only mode.',
      };
    }
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Trial expired. Upgrade your plan to create new transactions.',
    };
  }

  if (rawStatus === 'past_due' || rawStatus === 'grace_period') {
    if (!graceMs || graceMs > now) {
      return {
        status: 'grace_period',
        isAllowedWrite: true,
        isAllowedRead: true,
        isInGrace: true,
        isExpired: false,
        isSuspended: false,
        trialDaysRemaining: 0,
        reason: 'Payment past due — settle invoice before grace period ends.',
      };
    }
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Grace period ended. Workspace is read-only until renewed.',
    };
  }

  if (rawStatus === 'expired') {
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Subscription expired. Renew to create new invoices.',
    };
  }

  if (periodEndMs && periodEndMs < now) {
    if (graceMs && graceMs > now) {
      return {
        status: 'grace_period',
        isAllowedWrite: true,
        isAllowedRead: true,
        isInGrace: true,
        isExpired: false,
        isSuspended: false,
        trialDaysRemaining: 0,
        reason: 'Renewal overdue — workspace is currently in grace period.',
      };
    }
    return {
      status: 'expired',
      isAllowedWrite: false,
      isAllowedRead: true,
      isInGrace: false,
      isExpired: true,
      isSuspended: false,
      trialDaysRemaining: 0,
      reason: 'Subscription period ended. Please renew to continue creating transactions.',
    };
  }

  return {
    status: 'active',
    isAllowedWrite: true,
    isAllowedRead: true,
    isInGrace: false,
    isExpired: false,
    isSuspended: false,
    trialDaysRemaining,
  };
}

export async function checkSubscription(orgId: number): Promise<SubscriptionCheckResult> {
  const [[org], [sub]] = await Promise.all([
    db.select().from(organizations).where(eq(organizations.id, orgId)),
    db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId)),
  ]);

  const planSlug = sub?.planId || 'free';
  const [dbPlan] = await db.select().from(saasPlans).where(eq(saasPlans.slug, planSlug));
  const fallbackPlan = getPlanById(planSlug);
  const planName = dbPlan?.name ?? fallbackPlan.name;
  const isFree = dbPlan ? dbPlan.isFree : fallbackPlan.id === 'free';
  const graceDays = dbPlan?.graceDays ?? 7;

  const evaluated = evaluateSubscriptionAccess({
    orgStatus: org?.status ?? 'active',
    subStatus: sub?.status ?? 'active',
    trialEndsAt: sub?.trialEndsAt ?? null,
    currentPeriodEnd: sub?.currentPeriodEnd ?? null,
    graceEndsAt: sub?.graceEndsAt ?? null,
    isFree,
    graceDays,
  });

  return {
    orgId,
    orgStatus: org?.status ?? 'active',
    status: evaluated.status,
    planSlug,
    planName,
    isAllowedWrite: evaluated.isAllowedWrite,
    isAllowedRead: evaluated.isAllowedRead,
    isInGrace: evaluated.isInGrace,
    isExpired: evaluated.isExpired,
    isSuspended: evaluated.isSuspended,
    trialDaysRemaining: evaluated.trialDaysRemaining,
    periodEnd: sub?.currentPeriodEnd ? sub.currentPeriodEnd.toISOString() : null,
    graceEndsAt: sub?.graceEndsAt ? sub.graceEndsAt.toISOString() : null,
    cancelAtPeriodEnd: Boolean(sub?.cancelAtPeriodEnd),
    reason: evaluated.reason,
  };
}

export async function getEffectiveEntitlements(orgId: number): Promise<{
  subscription: SubscriptionCheckResult;
  features: Record<string, EffectiveFeature>;
  limits: Record<string, number>;
}> {
  const [subCheck, allFeatures, overrides, activeAddons] = await Promise.all([
    checkSubscription(orgId),
    db.select().from(featureRegistry),
    db.select().from(tenantFeatureOverrides).where(eq(tenantFeatureOverrides.orgId, orgId)),
    db
      .select({
        resourceKey: saasAddons.resourceKey,
        quotaDelta: saasAddons.quotaDelta,
        quantity: subscriptionAddons.quantity,
        expiresAt: subscriptionAddons.expiresAt,
      })
      .from(subscriptionAddons)
      .innerJoin(saasAddons, eq(subscriptionAddons.addonId, saasAddons.id))
      .where(and(eq(subscriptionAddons.orgId, orgId), eq(subscriptionAddons.status, 'active'))),
  ]);

  const [dbPlan] = await db.select().from(saasPlans).where(eq(saasPlans.slug, subCheck.planSlug));
  const planFeatures = dbPlan
    ? await db.select().from(saasPlanFeatures).where(eq(saasPlanFeatures.planId, dbPlan.id))
    : [];
  const [orgRow] = await db.select({ customLimits: organizations.customLimits }).from(organizations).where(eq(organizations.id, orgId));

  const now = Date.now();
  const planFeatureMap = new Map(planFeatures.map((pf) => [pf.featureKey, pf]));
  const overrideMap = new Map(
    overrides
      .filter((o) => !o.expiresAt || o.expiresAt.getTime() > now)
      .map((o) => [o.featureKey, o]),
  );

  // Sum active non-expired add-on bonuses per resource/feature key
  const addonBonusMap = new Map<string, number>();
  for (const a of activeAddons) {
    if (a.expiresAt && a.expiresAt.getTime() <= now) continue;
    const prev = addonBonusMap.get(a.resourceKey) ?? 0;
    addonBonusMap.set(a.resourceKey, prev + a.quotaDelta * a.quantity);
  }

  const features: Record<string, EffectiveFeature> = {};
  for (const feat of allFeatures) {
    const bonus = addonBonusMap.get(feat.key) ?? 0;
    if (!feat.globalEnabled) {
      features[feat.key] = {
        key: feat.key,
        name: feat.name,
        category: feat.category,
        enabled: false,
        limit: 0,
        source: 'global_disabled',
        addonBonus: bonus,
      };
      continue;
    }

    const override = overrideMap.get(feat.key);
    const planFeat = planFeatureMap.get(feat.key);

    let enabled = planFeat ? planFeat.enabled : true;
    let limit = planFeat ? planFeat.limitValue : feat.defaultLimit;
    let source: EffectiveFeature['source'] = planFeat ? 'plan' : 'default';

    if (override) {
      enabled = override.enabled;
      if (override.limitValue !== null && override.limitValue !== undefined) {
        limit = override.limitValue;
      }
      source = 'tenant_override';
    } else if (bonus > 0 && feat.valueType === 'boolean') {
      enabled = true;
      source = 'plan';
    }

    if (limit >= 0 && bonus > 0) {
      limit += bonus;
    }

    // Read-only allowed features remain visible on expired subscriptions; block writes separately
    if (subCheck.isSuspended) {
      enabled = false;
      source = 'subscription_blocked';
    }

    features[feat.key] = {
      key: feat.key,
      name: feat.name,
      category: feat.category,
      enabled,
      limit,
      source,
      addonBonus: bonus,
      expiresAt: override?.expiresAt ? override.expiresAt.toISOString() : null,
    };
  }

  // Build normalized resource limits combining plan JSON + custom limits + add-ons
  const fallbackLimits = getPlanById(subCheck.planSlug).limits;
  const planLimitsJson = (dbPlan?.limitsJson ?? fallbackLimits) as Record<string, number>;
  const customLimits = (orgRow?.customLimits ?? {}) as Record<string, number>;
  const limits: Record<string, number> = {};
  const allLimitKeys = new Set([
    'invoicesPerMonth',
    'teamUsers',
    'businesses',
    'branches',
    'warehouses',
    'customers',
    'products',
    'emailsPerMonth',
    ...Object.keys(planLimitsJson),
    ...Object.keys(customLimits),
  ]);

  for (const key of allLimitKeys) {
    let base = customLimits[key] ?? planLimitsJson[key] ?? (fallbackLimits as Record<string, number>)[key] ?? -1;
    // Also honor feature registry limit overrides when mapped
    const featKey = RESOURCE_TO_FEATURE_KEY[key];
    if (featKey && features[featKey] && features[featKey]!.source === 'tenant_override' && features[featKey]!.limit !== undefined) {
      base = features[featKey]!.limit;
    }
    const addonBonus = addonBonusMap.get(key) ?? 0;
    limits[key] = base < 0 ? -1 : base + addonBonus;
  }

  return { subscription: subCheck, features, limits };
}

export async function hasFeature(orgId: number, featureKey: string): Promise<boolean> {
  const { features } = await getEffectiveEntitlements(orgId);
  const feat = features[featureKey];
  if (!feat) return true;
  return feat.enabled;
}

export async function hasPermission(userId: number, orgId: number, permissionKey: string): Promise<boolean> {
  const [userRow] = await db.select({ isPlatformAdmin: users.isPlatformAdmin, isActive: users.isActive }).from(users).where(eq(users.id, userId));
  if (!userRow || !userRow.isActive) return false;
  if (userRow.isPlatformAdmin) return true;

  const [member] = await db
    .select()
    .from(orgMembers)
    .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.userId, userId), eq(orgMembers.status, 'active')));
  if (!member) return false;
  if (member.role === 'Admin') return true;
  const perms = Array.isArray(member.permissions) ? member.permissions : [];
  if (perms.includes('all') || perms.includes('*')) return true;
  return perms.includes(permissionKey.toLowerCase()) || perms.includes(member.role.toLowerCase());
}

export async function getResourceUsage(orgId: number, resource: string, ownerUserId?: number): Promise<number> {
  if (resource === 'invoicesPerMonth') {
    const monthPrefix = `${new Date().toISOString().slice(0, 7)}%`;
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(invoices)
      .where(and(eq(invoices.orgId, orgId), sql`${invoices.issueDate} LIKE ${monthPrefix}`));
    return Number(row?.count ?? 0);
  }
  if (resource === 'teamUsers') {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(orgMembers)
      .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.status, 'active')));
    return Number(row?.count ?? 0);
  }
  if (resource === 'branches') {
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(branches).where(eq(branches.orgId, orgId));
    return Number(row?.count ?? 0);
  }
  if (resource === 'warehouses') {
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(warehouses).where(eq(warehouses.orgId, orgId));
    return Number(row?.count ?? 0);
  }
  if (resource === 'customers') {
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(parties).where(eq(parties.orgId, orgId));
    return Number(row?.count ?? 0);
  }
  if (resource === 'products') {
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(items).where(eq(items.orgId, orgId));
    return Number(row?.count ?? 0);
  }
  if (resource === 'businesses' && ownerUserId) {
    const [row] = await db.select({ count: sql<number>`count(*)::int` }).from(organizations).where(eq(organizations.ownerUserId, ownerUserId));
    return Number(row?.count ?? 0);
  }
  const periodKey = resource.toLowerCase().includes('month') ? new Date().toISOString().slice(0, 7) : 'lifetime';
  const [rec] = await db
    .select({ usedCount: usageRecords.usedCount })
    .from(usageRecords)
    .where(and(eq(usageRecords.orgId, orgId), eq(usageRecords.resourceKey, resource), eq(usageRecords.periodKey, periodKey)));
  return Number(rec?.usedCount ?? 0);
}

export async function checkUsageLimit(params: {
  orgId: number;
  ownerUserId?: number;
  resource: string;
}): Promise<QuotaCheckResult> {
  const { subscription, limits } = await getEffectiveEntitlements(params.orgId);
  const limit = limits[params.resource] ?? -1;
  const used = await getResourceUsage(params.orgId, params.resource, params.ownerUserId);

  if (limit < 0) {
    return {
      allowed: true,
      resource: params.resource,
      planId: subscription.planSlug,
      planName: subscription.planName,
      limit: -1,
      used,
      remaining: -1,
      percentUsed: 0,
    };
  }

  const remaining = Math.max(0, limit - used);
  const percentUsed = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  const allowed = used < limit;

  // Trigger threshold notifications (80%, 90%, 100%) idempotently once per period
  if (percentUsed >= 80) {
    void maybeNotifyUsageThreshold(params.orgId, params.resource, used, limit, percentUsed).catch(() => {});
  }

  return {
    allowed,
    resource: params.resource,
    planId: subscription.planSlug,
    planName: subscription.planName,
    limit,
    used,
    remaining,
    percentUsed,
    message: allowed
      ? undefined
      : `You have reached your ${subscription.planName} plan limit of ${limit} ${RESOURCE_LABELS[params.resource] ?? params.resource} (${used}/${limit}). Upgrade your plan or add an add-on to continue.`,
  };
}

export async function getRemainingQuota(orgId: number, resourceKey: string): Promise<number> {
  const res = await checkUsageLimit({ orgId, resource: resourceKey });
  return res.remaining;
}

export async function consumeUsage(orgId: number, resourceKey: string, delta = 1): Promise<{ usedCount: number }> {
  const periodKey = resourceKey.toLowerCase().includes('month') ? new Date().toISOString().slice(0, 7) : 'lifetime';
  const result = await db.execute(sql`
    INSERT INTO usage_records (org_id, resource_key, period_key, used_count, updated_at)
    VALUES (${orgId}, ${resourceKey}, ${periodKey}, ${delta}, now())
    ON CONFLICT (org_id, resource_key, period_key)
    DO UPDATE SET used_count = usage_records.used_count + ${delta}, updated_at = now()
    RETURNING used_count;
  `);
  const row = (result as unknown as { rows?: Array<{ used_count: number }> }).rows?.[0];
  return { usedCount: Number(row?.used_count ?? delta) };
}

async function maybeNotifyUsageThreshold(orgId: number, resourceKey: string, used: number, limit: number, pct: number) {
  const periodKey = new Date().toISOString().slice(0, 7);
  await db.execute(sql`
    INSERT INTO usage_records (org_id, resource_key, period_key, used_count, updated_at)
    VALUES (${orgId}, ${resourceKey}, ${periodKey}, ${used}, now())
    ON CONFLICT (org_id, resource_key, period_key)
    DO UPDATE SET used_count = ${used}, updated_at = now();
  `);

  const [rec] = await db
    .select()
    .from(usageRecords)
    .where(and(eq(usageRecords.orgId, orgId), eq(usageRecords.resourceKey, resourceKey), eq(usageRecords.periodKey, periodKey)));
  if (!rec) return;

  const label = RESOURCE_LABELS[resourceKey] ?? resourceKey;
  if (pct >= 100 && !rec.warned100) {
    await db.update(usageRecords).set({ warned100: true, warned90: true, warned80: true }).where(eq(usageRecords.id, rec.id));
    await db.insert(notifications).values({
      orgId,
      title: `Quota Reached (100%): ${label}`,
      message: `You have used ${used}/${limit} ${label}. Upgrade your plan or purchase an add-on to avoid interruption.`,
      category: 'error',
      linkView: 'billing',
    });
  } else if (pct >= 90 && !rec.warned90) {
    await db.update(usageRecords).set({ warned90: true, warned80: true }).where(eq(usageRecords.id, rec.id));
    await db.insert(notifications).values({
      orgId,
      title: `Usage Alert (90%): ${label}`,
      message: `You have used ${used}/${limit} ${label} (${pct}%). Consider upgrading soon.`,
      category: 'warning',
      linkView: 'billing',
    });
  } else if (pct >= 80 && !rec.warned80) {
    await db.update(usageRecords).set({ warned80: true }).where(eq(usageRecords.id, rec.id));
    await db.insert(notifications).values({
      orgId,
      title: `Usage Alert (80%): ${label}`,
      message: `You have used ${used}/${limit} ${label} (${pct}%).`,
      category: 'warning',
      linkView: 'billing',
    });
  }
}

export function requireFeature(featureKey: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (req.isPlatformAdmin) {
        next();
        return;
      }
      if (!req.orgId) {
        res.status(400).json({ error: 'Missing organization context' });
        return;
      }
      const allowed = await hasFeature(req.orgId, featureKey);
      if (!allowed) {
        res.status(403).json({
          error: `This feature (${featureKey.replace(/_/g, ' ')}) is not available on your current plan. Upgrade to unlock it.`,
          code: 'FEATURE_LOCKED',
          featureKey,
        });
        return;
      }
      next();
    } catch (err) {
      console.error('Feature check error:', err);
      res.status(500).json({ error: 'Failed to verify feature entitlement' });
    }
  };
}
