import crypto from 'crypto';
import { Router, type Response } from 'express';
import { and, desc, eq, gte, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  adminNotes,
  announcements,
  auditLogs,
  branches,
  couponRedemptions,
  coupons,
  errorLogs,
  featureRegistry,
  invoices,
  items,
  notifications,
  orgMembers,
  organizations,
  parties,
  payments,
  platformAuditLogs,
  platformSettings,
  saasAddons,
  saasPlanFeatures,
  saasPlans,
  saasPlanVersions,
  subscriptionAddons,
  subscriptionHistory,
  subscriptionInvoices,
  subscriptions,
  supportMessages,
  supportTickets,
  tenantFeatureOverrides,
  usageRecords,
  userSessions,
  users,
  warehouses,
} from '../db/schema.ts';
import {
  type AuthRequest,
  requireAuth,
  requireOrgAccess,
  requirePlatformAdmin,
  setSessionCookie,
} from '../middleware/auth.ts';
import {
  encryptSecret,
  maskSecret,
  signSessionToken,
} from './crypto-utils.ts';
import {
  checkSubscription,
  checkUsageLimit,
  computeCouponDiscount,
  getEffectiveEntitlements,
} from './entitlements.ts';
import { ensureUserSeeded } from './seed.ts';
import { sendPlatformEmail } from './saas-mailer.ts';

async function logPlatformAudit(
  req: AuthRequest,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
  orgId?: number | null,
) {
  try {
    await db.insert(platformAuditLogs).values({
      orgId: orgId ?? null,
      actorUserId: req.dbUserId ?? null,
      actorEmail: req.user?.email || 'system',
      actorRole: req.isPlatformAdmin ? 'Platform Admin' : req.orgRole || 'User',
      action,
      entityType,
      entityId: String(entityId),
      ipAddress: String(req.ip || req.socket.remoteAddress || '').slice(0, 64),
      details,
    });
  } catch (err) {
    console.error('Platform audit log error:', err);
  }
}

async function runLifecycleAutomation(): Promise<{
  trialsExpired: number;
  graceEntered: number;
  subscriptionsExpired: number;
  scheduledChangesApplied: number;
}> {
  const now = new Date();
  let trialsExpired = 0;
  let graceEntered = 0;
  let subscriptionsExpired = 0;
  let scheduledChangesApplied = 0;

  const allSubs = await db.select().from(subscriptions);
  const allPlans = await db.select().from(saasPlans);
  const planMap = new Map(allPlans.map((p) => [p.slug, p]));

  for (const sub of allSubs) {
    const plan = planMap.get(sub.planId);
    if (plan?.isFree) continue;

    // Scheduled downgrade/change effective at period end
    if (sub.scheduledPlanId && sub.currentPeriodEnd <= now) {
      const nextPlan = planMap.get(sub.scheduledPlanId);
      const nextCycle = sub.scheduledCycle || sub.billingCycle;
      const nextPrice = nextPlan
        ? nextCycle === 'annual'
          ? nextPlan.annualPriceInr
          : nextPlan.monthlyPriceInr
        : 0;
      const nextPeriodEnd = new Date(now.getTime() + (nextCycle === 'annual' ? 365 : 30) * 86400_000);
      await db
        .update(subscriptions)
        .set({
          planId: sub.scheduledPlanId,
          billingCycle: nextCycle,
          priceInr: nextPrice,
          status: 'active',
          currentPeriodStart: now,
          currentPeriodEnd: nextPeriodEnd,
          scheduledPlanId: null,
          scheduledCycle: null,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, sub.id));
      await db.insert(subscriptionHistory).values({
        orgId: sub.orgId,
        subscriptionId: sub.id,
        eventType: 'scheduled_change',
        fromPlanId: sub.planId,
        toPlanId: sub.scheduledPlanId,
        fromStatus: sub.status,
        toStatus: 'active',
        actorEmail: 'scheduler',
        notes: 'Scheduled plan change applied automatically at period end.',
      });
      scheduledChangesApplied++;
      continue;
    }

    // Expired trial -> grace_period or expired
    if (sub.status === 'trialing' && sub.trialEndsAt <= now) {
      const graceDays = plan?.graceDays ?? 7;
      const graceEnds = new Date(sub.trialEndsAt.getTime() + graceDays * 86400_000);
      const nextStatus = graceEnds > now ? 'grace_period' : 'expired';
      await db
        .update(subscriptions)
        .set({ status: nextStatus, graceEndsAt: graceEnds, updatedAt: now })
        .where(eq(subscriptions.id, sub.id));
      await db.insert(subscriptionHistory).values({
        orgId: sub.orgId,
        subscriptionId: sub.id,
        eventType: nextStatus === 'grace_period' ? 'grace_entered' : 'trial_expired',
        fromPlanId: sub.planId,
        toPlanId: sub.planId,
        fromStatus: 'trialing',
        toStatus: nextStatus,
        actorEmail: 'scheduler',
        notes: nextStatus === 'grace_period' ? 'Trial ended; moved to grace period.' : 'Trial and grace period expired.',
      });
      if (nextStatus === 'grace_period') graceEntered++;
      else trialsExpired++;
      continue;
    }

    // Active paid period passed -> grace_period
    if (sub.status === 'active' && !sub.isComplimentary && sub.currentPeriodEnd <= now) {
      if (sub.cancelAtPeriodEnd) {
        await db.update(subscriptions).set({ status: 'expired', updatedAt: now }).where(eq(subscriptions.id, sub.id));
        subscriptionsExpired++;
      } else {
        const graceDays = plan?.graceDays ?? 7;
        const graceEnds = new Date(sub.currentPeriodEnd.getTime() + graceDays * 86400_000);
        await db
          .update(subscriptions)
          .set({ status: 'grace_period', graceEndsAt: graceEnds, updatedAt: now })
          .where(eq(subscriptions.id, sub.id));
        graceEntered++;
      }
      continue;
    }

    // Past due / grace period ended -> expired
    if ((sub.status === 'grace_period' || sub.status === 'past_due') && sub.graceEndsAt && sub.graceEndsAt <= now) {
      await db.update(subscriptions).set({ status: 'expired', updatedAt: now }).where(eq(subscriptions.id, sub.id));
      await db.insert(subscriptionHistory).values({
        orgId: sub.orgId,
        subscriptionId: sub.id,
        eventType: 'expired',
        fromPlanId: sub.planId,
        toPlanId: sub.planId,
        fromStatus: sub.status,
        toStatus: 'expired',
        actorEmail: 'scheduler',
        notes: 'Grace period ended; workspace switched to read-only mode.',
      });
      subscriptionsExpired++;
    }
  }

  return { trialsExpired, graceEntered, subscriptionsExpired, scheduledChangesApplied };
}

let lifecycleTimer: NodeJS.Timeout | null = null;
export function startSaasLifecycleScheduler() {
  if (lifecycleTimer) return;
  lifecycleTimer = setInterval(() => {
    void runLifecycleAutomation().catch((err) => console.error('Lifecycle automation error:', err));
  }, 60 * 60_000); // Hourly idempotent sweep
  lifecycleTimer.unref();
}
export function stopSaasLifecycleScheduler() {
  if (lifecycleTimer) {
    clearInterval(lifecycleTimer);
    lifecycleTimer = null;
  }
}

export function createSaasRouter(): Router {
  const router = Router();

  // ================= PUBLIC SAAS CATALOG & BRANDING =================
  router.get('/saas/branding', async (_req, res: Response) => {
    const [settings] = await db.select().from(platformSettings).limit(1);
    res.json({
      platformName: settings?.platformName || 'VyaparFlow GST',
      tagline: settings?.tagline || 'GST Billing, Inventory & Compliance SaaS',
      logoUrl: settings?.logoUrl || '',
      faviconUrl: settings?.faviconUrl || '',
      primaryColor: settings?.primaryColor || '#4f46e5',
      defaultCurrency: settings?.defaultCurrency || 'INR',
      supportEmail: settings?.supportEmail || 'support@vyaparflow.in',
      supportPhone: settings?.supportPhone || '',
      registrationEnabled: settings?.registrationEnabled ?? true,
      defaultPlanId: settings?.defaultPlanId || 'free',
      defaultTrialDays: settings?.defaultTrialDays ?? 14,
      maintenanceMode: settings?.maintenanceMode ?? false,
      maintenanceMessage: settings?.maintenanceMessage || '',
      termsUrl: settings?.termsUrl || '',
      privacyUrl: settings?.privacyUrl || '',
      legalEntityName: settings?.legalEntityName || 'Allientic Lab Technologies',
    });
  });

  router.get('/saas/plans', async (_req, res: Response) => {
    const plans = await db
      .select()
      .from(saasPlans)
      .where(and(eq(saasPlans.status, 'active'), eq(saasPlans.isPublic, true)))
      .orderBy(saasPlans.displayOrder, saasPlans.id);
    const planFeatures = await db.select().from(saasPlanFeatures);
    const featuresByPlan = new Map<number, typeof planFeatures>();
    for (const pf of planFeatures) {
      const list = featuresByPlan.get(pf.planId) ?? [];
      list.push(pf);
      featuresByPlan.set(pf.planId, list);
    }
    const addons = await db.select().from(saasAddons).where(eq(saasAddons.isActive, true)).orderBy(saasAddons.priceInr);
    res.json({
      plans: plans.map((p) => ({
        ...p,
        features: featuresByPlan.get(p.id) ?? [],
      })),
      addons,
    });
  });

  // ================= CUSTOMER-FACING SAAS PORTAL =================
  router.get('/saas/entitlements', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const ent = await getEffectiveEntitlements(orgId);
    const quotaKeys = ['invoicesPerMonth', 'teamUsers', 'branches', 'warehouses', 'customers', 'products'];
    const quotas = await Promise.all(
      quotaKeys.map((resource) => checkUsageLimit({ orgId, ownerUserId: req.dbUserId, resource })),
    );
    const activeAddons = await db
      .select({
        id: subscriptionAddons.id,
        addonId: subscriptionAddons.addonId,
        name: saasAddons.name,
        resourceKey: saasAddons.resourceKey,
        quotaDelta: saasAddons.quotaDelta,
        quantity: subscriptionAddons.quantity,
        status: subscriptionAddons.status,
        amountInr: subscriptionAddons.amountInr,
        purchasedAt: subscriptionAddons.purchasedAt,
      })
      .from(subscriptionAddons)
      .innerJoin(saasAddons, eq(subscriptionAddons.addonId, saasAddons.id))
      .where(and(eq(subscriptionAddons.orgId, orgId), eq(subscriptionAddons.status, 'active')));
    res.json({ ...ent, quotas, activeAddons });
  });

  router.get('/saas/announcements', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const subCheck = await checkSubscription(orgId);
    const now = new Date();
    const all = await db
      .select()
      .from(announcements)
      .where(and(eq(announcements.isActive, true), or(sql`${announcements.endsAt} IS NULL`, gte(announcements.endsAt, now))))
      .orderBy(desc(announcements.createdAt));

    const visible = all.filter((a) => {
      if (a.startsAt > now) return false;
      if (a.targetAudience === 'all') return true;
      if (a.targetAudience === 'plan') return (a.targetPlanIds ?? []).includes(subCheck.planSlug);
      if (a.targetAudience === 'org') return (a.targetOrgIds ?? []).includes(orgId);
      return false;
    });
    res.json({ announcements: visible });
  });

  router.post('/saas/coupons/validate', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      code: z.string().trim().min(2).max(40),
      planId: z.string().min(1),
      subtotalInr: z.number().min(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid coupon code' });
      return;
    }
    const normalized = parsed.data.code.toUpperCase();
    const [coupon] = await db.select().from(coupons).where(eq(coupons.code, normalized));
    if (!coupon || !coupon.isActive) {
      res.status(404).json({ error: 'Coupon code is invalid or inactive.' });
      return;
    }
    const now = new Date();
    if (coupon.validFrom && coupon.validFrom > now) {
      res.status(400).json({ error: 'Coupon is not active yet.' });
      return;
    }
    if (coupon.validUntil && coupon.validUntil < now) {
      res.status(400).json({ error: 'Coupon has expired.' });
      return;
    }
    if (coupon.maxRedemptions > 0 && coupon.redeemedCount >= coupon.maxRedemptions) {
      res.status(400).json({ error: 'Coupon redemption limit reached.' });
      return;
    }
    if (coupon.applicablePlanIds.length > 0 && !coupon.applicablePlanIds.includes(parsed.data.planId)) {
      res.status(400).json({ error: 'Coupon does not apply to the selected plan.' });
      return;
    }
    if (parsed.data.subtotalInr < coupon.minPurchaseInr) {
      res.status(400).json({ error: `Minimum purchase of ₹${coupon.minPurchaseInr} required.` });
      return;
    }
    const discountInr = computeCouponDiscount({
      subtotalInr: parsed.data.subtotalInr,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minPurchaseInr: coupon.minPurchaseInr,
    });
    res.json({
      valid: true,
      coupon: {
        id: coupon.id,
        code: coupon.code,
        description: coupon.description,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        discountInr,
      },
    });
  });

  router.post('/saas/addons/:addonId/purchase', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const addonId = Number(req.params['addonId']);
    const quantity = Math.min(20, Math.max(1, Number(req.body?.quantity ?? 1)));
    const [addon] = await db.select().from(saasAddons).where(and(eq(saasAddons.id, addonId), eq(saasAddons.isActive, true)));
    if (!addon) {
      res.status(404).json({ error: 'Add-on not found or inactive' });
      return;
    }
    const orgId = req.orgId!;
    const amountInr = addon.priceInr * quantity;
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    const [created] = await db
      .insert(subscriptionAddons)
      .values({
        orgId,
        addonId: addon.id,
        quantity,
        status: 'active',
        amountInr,
        expiresAt: addon.billingType === 'recurring' ? new Date(Date.now() + 30 * 86400_000) : null,
      })
      .returning();
    if (sub) {
      const gstInr = Math.round(amountInr * 0.18 * 100) / 100;
      await db.insert(subscriptionInvoices).values({
        orgId,
        subscriptionId: sub.id,
        receiptNumber: `VF-ADD-${String(Date.now()).slice(-6)}`,
        planId: sub.planId,
        billingCycle: addon.billingType,
        subtotalInr: amountInr,
        gstInr,
        totalInr: Math.round((amountInr + gstInr) * 100) / 100,
        paymentProvider: 'manual_checkout',
        gatewayRef: `ADD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        status: 'paid',
        notes: `Add-on: ${addon.name} (x${quantity})`,
        paidAt: new Date(),
      });
    }
    await logPlatformAudit(req, 'ADDON_PURCHASED', 'subscription_addon', created.id, { addon: addon.slug, quantity, amountInr }, orgId);
    res.status(201).json({ addon: created });
  });

  router.post('/saas/subscription/cancel', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const immediate = Boolean(req.body?.immediate);
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const now = new Date();
    const [updated] = await db
      .update(subscriptions)
      .set({
        status: immediate ? 'cancelled' : sub.status,
        autoRenew: false,
        cancelAtPeriodEnd: !immediate,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(subscriptions.id, sub.id))
      .returning();
    await db.insert(subscriptionHistory).values({
      orgId,
      subscriptionId: sub.id,
      eventType: 'cancelled',
      fromPlanId: sub.planId,
      toPlanId: sub.planId,
      fromStatus: sub.status,
      toStatus: updated.status,
      actorEmail: req.user?.email || 'owner',
      notes: immediate ? 'Cancelled immediately by workspace admin.' : 'Scheduled cancellation at end of current billing period.',
    });
    res.json({ subscription: updated });
  });

  router.post('/saas/subscription/reactivate', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    if (!sub) {
      res.status(404).json({ error: 'Subscription not found' });
      return;
    }
    const [updated] = await db
      .update(subscriptions)
      .set({
        status: 'active',
        autoRenew: true,
        cancelAtPeriodEnd: false,
        cancelledAt: null,
        updatedAt: new Date(),
      })
      .where(eq(subscriptions.id, sub.id))
      .returning();
    await db.insert(subscriptionHistory).values({
      orgId,
      subscriptionId: sub.id,
      eventType: 'reactivated',
      fromPlanId: sub.planId,
      toPlanId: sub.planId,
      fromStatus: sub.status,
      toStatus: 'active',
      actorEmail: req.user?.email || 'owner',
      notes: 'Subscription reactivated by workspace admin.',
    });
    res.json({ subscription: updated });
  });

  // Customer Support Tickets
  router.get('/saas/tickets', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const tickets = await db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.orgId, req.orgId!))
      .orderBy(desc(supportTickets.updatedAt));
    res.json({ tickets });
  });

  router.post('/saas/tickets', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      subject: z.string().min(3).max(200),
      category: z.enum(['billing', 'technical', 'gst', 'feature_request', 'account']).default('billing'),
      priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
      message: z.string().min(5).max(5000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid support ticket' });
      return;
    }
    const ticketNumber = `TK-${String(Date.now()).slice(-6)}`;
    const [ticket] = await db
      .insert(supportTickets)
      .values({
        ticketNumber,
        orgId: req.orgId!,
        createdByUserId: req.dbUserId!,
        subject: parsed.data.subject,
        category: parsed.data.category,
        priority: parsed.data.priority,
        status: 'open',
      })
      .returning();
    await db.insert(supportMessages).values({
      ticketId: ticket.id,
      senderUserId: req.dbUserId!,
      senderEmail: req.user?.email || 'customer',
      senderRole: 'customer',
      body: parsed.data.message,
      isInternalNote: false,
    });
    res.status(201).json({ ticket });
  });

  router.get('/saas/tickets/:id/messages', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, id), eq(supportTickets.orgId, req.orgId!)));
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const messages = await db
      .select()
      .from(supportMessages)
      .where(and(eq(supportMessages.ticketId, id), eq(supportMessages.isInternalNote, false)))
      .orderBy(supportMessages.createdAt);
    res.json({ ticket, messages });
  });

  router.post('/saas/tickets/:id/messages', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const body = String(req.body?.body || '').trim();
    if (body.length < 2) {
      res.status(400).json({ error: 'Message cannot be empty' });
      return;
    }
    const [ticket] = await db
      .select()
      .from(supportTickets)
      .where(and(eq(supportTickets.id, id), eq(supportTickets.orgId, req.orgId!)));
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const [msg] = await db
      .insert(supportMessages)
      .values({
        ticketId: id,
        senderUserId: req.dbUserId!,
        senderEmail: req.user?.email || 'customer',
        senderRole: 'customer',
        body,
        isInternalNote: false,
      })
      .returning();
    await db.update(supportTickets).set({ updatedAt: new Date(), status: 'open' }).where(eq(supportTickets.id, id));
    res.status(201).json({ message: msg });
  });

  // ================= PERSONAL SETTINGS & ACTIVE SESSIONS =================
  router.get('/me/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    const [userRow] = await db.select().from(users).where(eq(users.id, req.dbUserId!));
    if (!userRow) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({
      id: userRow.id,
      email: userRow.email,
      name: userRow.name,
      avatarUrl: userRow.avatarUrl,
      alertPrefs: userRow.alertPrefs,
      isPlatformAdmin: userRow.isPlatformAdmin,
      lastLoginAt: userRow.lastLoginAt,
      createdAt: userRow.createdAt,
    });
  });

  router.put('/me/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      avatarUrl: z.string().max(300_000).optional(),
      alertPrefs: z
        .object({
          emailEvents: z.boolean(),
          overdueAlerts: z.boolean(),
          dailyDigest: z.boolean(),
          lowStock: z.boolean(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile data' });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch['name'] = parsed.data.name.trim();
    if (parsed.data.alertPrefs !== undefined) patch['alertPrefs'] = parsed.data.alertPrefs;
    if (parsed.data.avatarUrl !== undefined) {
      const av = parsed.data.avatarUrl.trim();
      if (!av || /^https?:\/\//i.test(av) || /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(av)) {
        patch['avatarUrl'] = av;
      } else {
        res.status(400).json({ error: 'Avatar must be a valid image URL or raster data URL.' });
        return;
      }
    }
    const [updated] = await db.update(users).set(patch).where(eq(users.id, req.dbUserId!)).returning();
    res.json({
      id: updated.id,
      email: updated.email,
      name: updated.name,
      avatarUrl: updated.avatarUrl,
      alertPrefs: updated.alertPrefs,
      isPlatformAdmin: updated.isPlatformAdmin,
    });
  });

  router.get('/me/sessions', requireAuth, async (req: AuthRequest, res: Response) => {
    const sessions = await db
      .select()
      .from(userSessions)
      .where(and(eq(userSessions.userId, req.dbUserId!), sql`${userSessions.revokedAt} IS NULL`))
      .orderBy(desc(userSessions.lastSeenAt));
    res.json({ sessions });
  });

  router.delete('/me/sessions/:sessionId', requireAuth, async (req: AuthRequest, res: Response) => {
    const sid = String(req.params['sessionId']);
    const [updated] = await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.sessionId, sid), eq(userSessions.userId, req.dbUserId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json({ ok: true });
  });

  // ================= SUPER ADMIN CONSOLE APIs =================
  router.get('/super-admin/analytics', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allOrgs, allUsers, allSubs, allSubInvoices, allInvoices, allPlans, allTickets, recentAudit] = await Promise.all([
      db.select().from(organizations).orderBy(desc(organizations.createdAt)),
      db.select({ id: users.id, email: users.email, name: users.name, isActive: users.isActive, isPlatformAdmin: users.isPlatformAdmin, lastLoginAt: users.lastLoginAt, createdAt: users.createdAt }).from(users),
      db.select().from(subscriptions),
      db.select().from(subscriptionInvoices).orderBy(desc(subscriptionInvoices.createdAt)),
      db.select({ orgId: invoices.orgId, grandTotal: invoices.grandTotal, issueDate: invoices.issueDate }).from(invoices),
      db.select().from(saasPlans).orderBy(saasPlans.displayOrder),
      db.select().from(supportTickets),
      db.select().from(platformAuditLogs).orderBy(desc(platformAuditLogs.createdAt)).limit(25),
    ]);

    const orgStatusCount = (st: string) => allOrgs.filter((o) => (o.status || 'active') === st).length;
    const activeSubs = allSubs.filter((s) => s.status === 'active');
    const paidActiveSubs = activeSubs.filter((s) => s.priceInr > 0);
    const trialingSubs = allSubs.filter((s) => s.status === 'trialing');
    const freeSubs = allSubs.filter((s) => s.planId === 'free' || s.priceInr === 0);
    const expiredSubs = allSubs.filter((s) => s.status === 'expired' || s.status === 'past_due' || s.status === 'grace_period');
    const cancelledSubs = allSubs.filter((s) => s.status === 'cancelled');

    const mrrInr = paidActiveSubs.reduce((sum, s) => {
      if (s.billingCycle === 'annual') return sum + s.priceInr / 12;
      if (s.billingCycle === 'half_yearly') return sum + s.priceInr / 6;
      if (s.billingCycle === 'quarterly') return sum + s.priceInr / 3;
      return sum + s.priceInr;
    }, 0);
    const arrInr = mrrInr * 12;

    const totalCollectedInr = allSubInvoices.filter((i) => i.status === 'paid').reduce((s, i) => s + i.totalInr - (i.refundedInr || 0), 0);
    const outstandingInr = allSubInvoices.filter((i) => i.status === 'pending' || i.status === 'overdue').reduce((s, i) => s + i.totalInr, 0);
    const failedCount = allSubInvoices.filter((i) => i.status === 'failed').length;
    const refundedInr = allSubInvoices.reduce((s, i) => s + (i.refundedInr || 0), 0);

    const churnRate = allSubs.length > 0 ? Math.round((cancelledSubs.length / allSubs.length) * 1000) / 10 : 0;
    const trialConversionRate =
      paidActiveSubs.length + trialingSubs.length > 0
        ? Math.round((paidActiveSubs.length / (paidActiveSubs.length + trialingSubs.length)) * 1000) / 10
        : 0;

    // Monthly revenue trend (last 6 months)
    const monthlyTrend: Array<{ month: string; revenue: number; signups: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date();
      d.setMonth(d.getMonth() - i);
      const ym = d.toISOString().slice(0, 7);
      const revenue = allSubInvoices
        .filter((inv) => inv.status === 'paid' && inv.createdAt && new Date(inv.createdAt).toISOString().startsWith(ym))
        .reduce((s, inv) => s + inv.totalInr, 0);
      const signups = allOrgs.filter((o) => o.createdAt && new Date(o.createdAt).toISOString().startsWith(ym)).length;
      monthlyTrend.push({ month: ym, revenue: Math.round(revenue), signups });
    }

    const planDistribution = allPlans.map((p) => ({
      planId: p.slug,
      name: p.name,
      count: allSubs.filter((s) => s.planId === p.slug).length,
      revenue: Math.round(
        allSubs
          .filter((s) => s.planId === p.slug && s.status === 'active')
          .reduce((sum, s) => sum + (s.billingCycle === 'annual' ? s.priceInr / 12 : s.priceInr), 0),
      ),
    }));

    const upcomingRenewals = allSubs
      .filter((s) => s.status === 'active' && s.priceInr > 0)
      .sort((a, b) => new Date(a.currentPeriodEnd).getTime() - new Date(b.currentPeriodEnd).getTime())
      .slice(0, 8)
      .map((s) => {
        const org = allOrgs.find((o) => o.id === s.orgId);
        return {
          orgId: s.orgId,
          orgName: org?.name ?? `Org #${s.orgId}`,
          planId: s.planId,
          billingCycle: s.billingCycle,
          priceInr: s.priceInr,
          renewsAt: s.currentPeriodEnd,
        };
      });

    res.json({
      kpis: {
        totalBusinesses: allOrgs.length,
        activeBusinesses: orgStatusCount('active'),
        suspendedAccounts: orgStatusCount('suspended') + orgStatusCount('blocked'),
        totalUsers: allUsers.length,
        activeSubscriptions: activeSubs.length,
        paidActiveCount: paidActiveSubs.length,
        freeCount: freeSubs.length,
        trialingCount: trialingSubs.length,
        expiredCount: expiredSubs.length,
        cancelledCount: cancelledSubs.length,
        mrrInr: Math.round(mrrInr),
        arrInr: Math.round(arrInr),
        totalCollectedInr: Math.round(totalCollectedInr),
        outstandingInr: Math.round(outstandingInr),
        failedPaymentsCount: failedCount,
        refundedInr: Math.round(refundedInr),
        churnRate,
        trialConversionRate,
        openTicketsCount: allTickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length,
        totalPlatformInvoicesIssued: allInvoices.length,
      },
      monthlyTrend,
      planDistribution,
      recentRegistrations: allOrgs.slice(0, 6).map((o) => ({ id: o.id, name: o.name, city: o.city, status: o.status, createdAt: o.createdAt })),
      recentTransactions: allSubInvoices.slice(0, 8),
      upcomingRenewals,
      recentActivity: recentAudit,
    });
  });

  // Tenant / Business CRUD & Lifecycle
  router.get('/super-admin/tenants', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allOrgs, allUsers, allSubs, allMembers, allInvoices, allSubInvoices, allNotes, allOverrides] = await Promise.all([
      db.select().from(organizations).orderBy(desc(organizations.createdAt)),
      db.select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive, lastLoginAt: users.lastLoginAt, isPlatformAdmin: users.isPlatformAdmin }).from(users),
      db.select().from(subscriptions),
      db.select({ orgId: orgMembers.orgId }).from(orgMembers),
      db.select({ orgId: invoices.orgId }).from(invoices),
      db.select().from(subscriptionInvoices),
      db.select().from(adminNotes).orderBy(desc(adminNotes.createdAt)),
      db.select().from(tenantFeatureOverrides),
    ]);

    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const subMap = new Map(allSubs.map((s) => [s.orgId, s]));

    const tenants = allOrgs.map((org) => {
      const owner = userMap.get(org.ownerUserId);
      const sub = subMap.get(org.id);
      const orgSubInvs = allSubInvoices.filter((i) => i.orgId === org.id);
      return {
        ...org,
        owner: owner ?? null,
        subscription: sub ?? null,
        memberCount: allMembers.filter((m) => m.orgId === org.id).length,
        invoiceCount: allInvoices.filter((i) => i.orgId === org.id).length,
        totalPaidInr: orgSubInvs.filter((i) => i.status === 'paid').reduce((s, i) => s + i.totalInr, 0),
        pendingDueInr: orgSubInvs.filter((i) => i.status === 'pending' || i.status === 'overdue').reduce((s, i) => s + i.totalInr, 0),
        notesCount: allNotes.filter((n) => n.orgId === org.id).length,
        overrideCount: allOverrides.filter((o) => o.orgId === org.id).length,
      };
    });
    res.json({ tenants });
  });

  router.post('/super-admin/tenants', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      ownerName: z.string().min(2),
      ownerEmail: z.string().email(),
      businessName: z.string().min(2),
      gstin: z.string().optional(),
      city: z.string().optional(),
      planId: z.string().default('free'),
      trialDays: z.number().int().min(0).max(365).default(14),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid business details' });
      return;
    }
    const emailLower = parsed.data.ownerEmail.trim().toLowerCase();
    let [owner] = await db.select().from(users).where(eq(users.email, emailLower));
    if (!owner) {
      const [created] = await db
        .insert(users)
        .values({
          uid: `adm_${crypto.randomBytes(10).toString('hex')}`,
          email: emailLower,
          name: parsed.data.ownerName.trim(),
          passwordHash: '',
          isPlatformAdmin: false,
          isActive: true,
        })
        .returning();
      owner = created;
    }
    await ensureUserSeeded(owner.id, owner.email, owner.name, {
      businessName: parsed.data.businessName.trim(),
      gstin: parsed.data.gstin || '',
      city: parsed.data.city || 'Bengaluru',
      planId: parsed.data.planId as 'free' | 'starter' | 'growth' | 'enterprise',
    });
    const [seededOrg] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.ownerUserId, owner.id))
      .orderBy(desc(organizations.id))
      .limit(1);
    await logPlatformAudit(req, 'TENANT_CREATED', 'organization', seededOrg?.id ?? 0, {
      businessName: parsed.data.businessName,
      ownerEmail: emailLower,
      planId: parsed.data.planId,
    }, seededOrg?.id ?? null);
    res.status(201).json({ ok: true, orgId: seededOrg?.id ?? null });
  });

  router.patch('/super-admin/tenants/:orgId/status', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const schema = z.object({
      status: z.enum(['active', 'suspended', 'blocked', 'archived', 'deletion_requested']),
      reason: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tenant status' });
      return;
    }
    const [updated] = await db
      .update(organizations)
      .set({
        status: parsed.data.status,
        suspendedReason: parsed.data.status === 'active' ? '' : (parsed.data.reason || ''),
        archivedAt: parsed.data.status === 'archived' ? new Date() : null,
        deletionRequestedAt: parsed.data.status === 'deletion_requested' ? new Date() : null,
      })
      .where(eq(organizations.id, orgId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    await logPlatformAudit(req, `TENANT_${parsed.data.status.toUpperCase()}`, 'organization', orgId, { reason: parsed.data.reason || '' }, orgId);
    res.json({ organization: updated });
  });

  router.patch('/super-admin/tenants/:orgId/limits', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const schema = z.object({ customLimits: z.record(z.string(), z.number().int().min(-1)) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid custom limits' });
      return;
    }
    const [updated] = await db
      .update(organizations)
      .set({ customLimits: parsed.data.customLimits })
      .where(eq(organizations.id, orgId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    await logPlatformAudit(req, 'TENANT_LIMITS_UPDATED', 'organization', orgId, parsed.data.customLimits, orgId);
    res.json({ organization: updated });
  });

  router.get('/super-admin/tenants/:orgId/details', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const [[org], [sub], members, history, notes, overrides, subInvs, ent] = await Promise.all([
      db.select().from(organizations).where(eq(organizations.id, orgId)),
      db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId)),
      db.select().from(orgMembers).where(eq(orgMembers.orgId, orgId)),
      db.select().from(subscriptionHistory).where(eq(subscriptionHistory.orgId, orgId)).orderBy(desc(subscriptionHistory.createdAt)),
      db.select().from(adminNotes).where(eq(adminNotes.orgId, orgId)).orderBy(desc(adminNotes.createdAt)),
      db.select().from(tenantFeatureOverrides).where(eq(tenantFeatureOverrides.orgId, orgId)),
      db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.orgId, orgId)).orderBy(desc(subscriptionInvoices.createdAt)),
      getEffectiveEntitlements(orgId),
    ]);
    if (!org) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    res.json({ org, subscription: sub, members, history, notes, overrides, invoices: subInvs, entitlements: ent });
  });

  router.post('/super-admin/tenants/:orgId/notes', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const note = String(req.body?.note || '').trim();
    if (note.length < 2) {
      res.status(400).json({ error: 'Note text is required' });
      return;
    }
    const [created] = await db.insert(adminNotes).values({ orgId, authorEmail: req.user?.email || 'admin', note }).returning();
    res.status(201).json({ note: created });
  });

  router.post('/super-admin/tenants/:orgId/complimentary', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const schema = z.object({ planId: z.string().min(1), days: z.number().int().min(1).max(3650).default(30), reason: z.string().max(300).optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid complimentary grant payload' });
      return;
    }
    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    const endDate = new Date(Date.now() + parsed.data.days * 86400_000);
    if (sub) {
      await db
        .update(subscriptions)
        .set({
          planId: parsed.data.planId,
          status: 'active',
          isComplimentary: true,
          priceInr: 0,
          currentPeriodEnd: endDate,
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, sub.id));
    } else {
      await db.insert(subscriptions).values({
        orgId,
        planId: parsed.data.planId,
        billingCycle: 'monthly',
        status: 'active',
        isComplimentary: true,
        priceInr: 0,
        trialEndsAt: endDate,
        currentPeriodEnd: endDate,
        paymentProvider: 'complimentary',
      });
    }
    await db.insert(subscriptionHistory).values({
      orgId,
      subscriptionId: sub?.id ?? null,
      eventType: 'complimentary',
      fromPlanId: sub?.planId || '',
      toPlanId: parsed.data.planId,
      fromStatus: sub?.status || '',
      toStatus: 'active',
      actorEmail: req.user?.email || 'admin',
      notes: parsed.data.reason || `Complimentary ${parsed.data.days}-day grant`,
    });
    await logPlatformAudit(req, 'TENANT_COMPLIMENTARY_GRANT', 'subscription', orgId, parsed.data, orgId);
    res.json({ ok: true, periodEnd: endDate });
  });

  // Audited, time-limited support access token (30 minutes, never exposes password)
  router.post('/super-admin/tenants/:orgId/support-access', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) {
      res.status(404).json({ error: 'Tenant not found' });
      return;
    }
    const [owner] = await db.select().from(users).where(eq(users.id, org.ownerUserId));
    if (!owner) {
      res.status(404).json({ error: 'Workspace owner not found' });
      return;
    }
    const sid = `sup_${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    await db.insert(userSessions).values({
      sessionId: sid,
      userId: owner.id,
      ipAddress: String(req.ip || '').slice(0, 64),
      userAgent: 'Super Admin Support Access',
      impersonatedByUserId: req.dbUserId!,
      impersonatedOrgId: orgId,
      expiresAt,
    });
    await logPlatformAudit(req, 'SUPPORT_ACCESS_STARTED', 'organization', orgId, {
      targetOwnerEmail: owner.email,
      expiresAt: expiresAt.toISOString(),
      reason: String(req.body?.reason || 'Customer support troubleshooting'),
    }, orgId);
    res.json({
      ok: true,
      sessionId: sid,
      orgId,
      orgName: org.name,
      expiresAt: expiresAt.toISOString(),
      token: signSessionToken({ uid: owner.uid, userId: owner.id, email: owner.email, name: owner.name, sid, impersonatedBy: req.dbUserId! }, 30 * 60),
    });
  });

  // Users directory, flagging, activation & session revocation
  router.get('/super-admin/users', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allUsers, allMembers, allOrgs, activeSessions] = await Promise.all([
      db.select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        name: users.name,
        isPlatformAdmin: users.isPlatformAdmin,
        isActive: users.isActive,
        isFlagged: users.isFlagged,
        flagReason: users.flagReason,
        flaggedAt: users.flaggedAt,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      }).from(users).orderBy(desc(users.createdAt)),
      db.select().from(orgMembers),
      db.select({ id: organizations.id, name: organizations.name }).from(organizations),
      db.select().from(userSessions).where(sql`${userSessions.revokedAt} IS NULL`),
    ]);
    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    res.json({
      users: allUsers.map((u) => ({
        ...u,
        workspaces: allMembers
          .filter((m) => m.userId === u.id)
          .map((m) => ({ orgId: m.orgId, orgName: orgMap.get(m.orgId) ?? `Org #${m.orgId}`, role: m.role, status: m.status })),
        activeSessionCount: activeSessions.filter((s) => s.userId === u.id).length,
      })),
    });
  });

  router.patch('/super-admin/users/:userId/flag', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const userId = Number(req.params['userId']);
    const schema = z.object({
      isFlagged: z.boolean(),
      flagReason: z.string().max(400).default(''),
      deactivate: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid flag payload' });
      return;
    }
    if (userId === req.dbUserId && parsed.data.deactivate) {
      res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      return;
    }
    const patch: Partial<typeof users.$inferInsert> = {
      isFlagged: parsed.data.isFlagged,
      flagReason: parsed.data.isFlagged ? parsed.data.flagReason.trim() : '',
      flaggedAt: parsed.data.isFlagged ? new Date() : null,
    };
    if (parsed.data.deactivate !== undefined) {
      patch.isActive = !parsed.data.deactivate;
    }
    const [updated] = await db.update(users).set(patch).where(eq(users.id, userId)).returning({
      id: users.id,
      email: users.email,
      isActive: users.isActive,
      isFlagged: users.isFlagged,
      flagReason: users.flagReason,
      flaggedAt: users.flaggedAt,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!updated.isActive) {
      await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
    }
    await logPlatformAudit(req, parsed.data.isFlagged ? 'USER_FLAGGED' : 'USER_UNFLAGGED', 'user', userId, {
      reason: parsed.data.flagReason,
      isActive: updated.isActive,
    });
    res.json({ user: updated });
  });

  router.patch('/super-admin/users/:userId/status', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const userId = Number(req.params['userId']);
    const isActive = Boolean(req.body?.isActive);
    if (userId === req.dbUserId && !isActive) {
      res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
      return;
    }
    const [updated] = await db.update(users).set({ isActive }).where(eq(users.id, userId)).returning({
      id: users.id,
      email: users.email,
      isActive: users.isActive,
    });
    if (!updated) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!isActive) {
      await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
    }
    await logPlatformAudit(req, isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED', 'user', userId, { email: updated.email });
    res.json({ user: updated });
  });

  router.post('/super-admin/users/:userId/revoke-sessions', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const userId = Number(req.params['userId']);
    await db.update(userSessions).set({ revokedAt: new Date() }).where(eq(userSessions.userId, userId));
    await logPlatformAudit(req, 'USER_SESSIONS_REVOKED', 'user', userId, {});
    res.json({ ok: true });
  });

  // Direct Customer Plan Edit by Super Admin
  router.patch('/super-admin/tenants/:orgId/plan', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const schema = z.object({
      planId: z.string().min(2).max(60),
      billingCycle: z.enum(['monthly', 'quarterly', 'half_yearly', 'annual', 'lifetime']).default('monthly'),
      status: z.enum(['trialing', 'active', 'grace_period', 'past_due', 'expired', 'cancelled', 'suspended']).default('active'),
      priceInr: z.number().min(0).optional(),
      extendDays: z.number().int().min(1).max(3650).optional(),
      periodEnd: z.string().optional(),
      isComplimentary: z.boolean().optional(),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid plan update payload' });
      return;
    }
    const [existingSub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    const [planRow] = await db.select().from(saasPlans).where(eq(saasPlans.slug, parsed.data.planId.toLowerCase()));
    const now = new Date();
    const defaultEnd = parsed.data.periodEnd
      ? new Date(parsed.data.periodEnd)
      : parsed.data.extendDays
        ? new Date(Math.max(now.getTime(), existingSub?.currentPeriodEnd ? new Date(existingSub.currentPeriodEnd).getTime() : now.getTime()) + parsed.data.extendDays * 86400_000)
        : existingSub?.currentPeriodEnd ?? new Date(now.getTime() + 30 * 86400_000);
    const nextPrice =
      parsed.data.priceInr !== undefined
        ? parsed.data.priceInr
        : planRow
          ? parsed.data.billingCycle === 'annual'
            ? planRow.annualPriceInr
            : planRow.monthlyPriceInr
          : existingSub?.priceInr ?? 0;

    let updatedSub;
    if (existingSub) {
      const [u] = await db
        .update(subscriptions)
        .set({
          planId: parsed.data.planId.toLowerCase(),
          planVersion: planRow?.version ?? existingSub.planVersion ?? 1,
          billingCycle: parsed.data.billingCycle,
          status: parsed.data.status,
          priceInr: nextPrice,
          currentPeriodEnd: defaultEnd,
          isComplimentary: parsed.data.isComplimentary ?? existingSub.isComplimentary,
          graceEndsAt: parsed.data.status === 'active' ? null : existingSub.graceEndsAt,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, existingSub.id))
        .returning();
      updatedSub = u;
    } else {
      const [c] = await db
        .insert(subscriptions)
        .values({
          orgId,
          planId: parsed.data.planId.toLowerCase(),
          planVersion: planRow?.version ?? 1,
          billingCycle: parsed.data.billingCycle,
          status: parsed.data.status,
          priceInr: nextPrice,
          trialEndsAt: now,
          currentPeriodStart: now,
          currentPeriodEnd: defaultEnd,
          isComplimentary: Boolean(parsed.data.isComplimentary),
          paymentProvider: 'admin_override',
          autoRenew: false,
        })
        .returning();
      updatedSub = c;
    }

    await db.insert(subscriptionHistory).values({
      orgId,
      subscriptionId: updatedSub.id,
      eventType: 'admin_plan_edited',
      fromPlanId: existingSub?.planId ?? '',
      toPlanId: updatedSub.planId,
      fromStatus: existingSub?.status ?? '',
      toStatus: updatedSub.status,
      actorEmail: req.user?.email || 'admin',
      notes: parsed.data.notes || 'Plan edited manually by Super Admin',
      metadata: { billingCycle: updatedSub.billingCycle, priceInr: updatedSub.priceInr, periodEnd: updatedSub.currentPeriodEnd },
    });
    await logPlatformAudit(req, 'TENANT_PLAN_EDITED', 'subscription', updatedSub.id, {
      orgId,
      fromPlan: existingSub?.planId ?? '',
      toPlan: updatedSub.planId,
      status: updatedSub.status,
      priceInr: updatedSub.priceInr,
    }, orgId);
    res.json({ subscription: updatedSub });
  });

  // Mark pending/overdue subscription invoice paid & activate subscription
  router.post('/super-admin/invoices/:invoiceId/mark-paid', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const invoiceId = Number(req.params['invoiceId']);
    const [inv] = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId));
    if (!inv) {
      res.status(404).json({ error: 'Subscription invoice not found' });
      return;
    }
    const now = new Date();
    const [updatedInv] = await db
      .update(subscriptionInvoices)
      .set({
        status: 'paid',
        paidAt: now,
        gatewayRef: String(req.body?.gatewayRef || inv.gatewayRef || `ADMIN-PAID-${Date.now()}`).slice(0, 120),
      })
      .where(eq(subscriptionInvoices.id, invoiceId))
      .returning();
    const periodDays = inv.billingCycle === 'annual' ? 365 : inv.billingCycle === 'quarterly' ? 90 : inv.billingCycle === 'half_yearly' ? 182 : 30;
    await db
      .update(subscriptions)
      .set({ status: 'active', currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + periodDays * 86400_000), graceEndsAt: null, updatedAt: now })
      .where(eq(subscriptions.orgId, inv.orgId));
    await logPlatformAudit(req, 'SUBSCRIPTION_INVOICE_MARKED_PAID', 'subscription_invoice', invoiceId, { orgId: inv.orgId, totalInr: inv.totalInr }, inv.orgId);
    res.json({ invoice: updatedInv });
  });

  // Unified Request Management Queue
  router.get('/super-admin/requests', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allOrgs, allTickets, allFlaggedUsers, pendingInvoices] = await Promise.all([
      db.select({ id: organizations.id, name: organizations.name, city: organizations.city, status: organizations.status, deletionRequestedAt: organizations.deletionRequestedAt }).from(organizations),
      db.select().from(supportTickets).orderBy(desc(supportTickets.updatedAt)),
      db.select({ id: users.id, name: users.name, email: users.email, isActive: users.isActive, isFlagged: users.isFlagged, flagReason: users.flagReason, flaggedAt: users.flaggedAt }).from(users).where(eq(users.isFlagged, true)),
      db.select().from(subscriptionInvoices).where(inArray(subscriptionInvoices.status, ['pending', 'overdue'])).orderBy(desc(subscriptionInvoices.createdAt)),
    ]);
    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    res.json({
      deletionRequests: allOrgs.filter((o) => o.status === 'deletion_requested'),
      pendingInvoices: pendingInvoices.map((i) => ({ ...i, orgName: orgMap.get(i.orgId) ?? `Org #${i.orgId}` })),
      openTickets: allTickets.filter((t) => ['open', 'in_progress', 'waiting'].includes(t.status)).map((t) => ({ ...t, orgName: orgMap.get(t.orgId) ?? `Org #${t.orgId}` })),
      flaggedUsers: allFlaggedUsers,
    });
  });

  router.post('/super-admin/requests/deletion/:orgId', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const decision = req.body?.decision === 'approve' ? 'approve' : 'reject';
    const nextStatus = decision === 'approve' ? 'archived' : 'active';
    const [updated] = await db
      .update(organizations)
      .set({
        status: nextStatus,
        archivedAt: decision === 'approve' ? new Date() : null,
        deletionRequestedAt: null,
      })
      .where(eq(organizations.id, orgId))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Business not found' });
      return;
    }
    await logPlatformAudit(req, decision === 'approve' ? 'DELETION_REQUEST_APPROVED' : 'DELETION_REQUEST_REJECTED', 'organization', orgId, { name: updated.name }, orgId);
    res.json({ organization: updated });
  });

  // Platform Reports Summary (for printable/CSV admin reports)
  router.get('/super-admin/reports/summary', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allOrgs, allUsers, allSubs, allSubInvs, allTickets, allPlans] = await Promise.all([
      db.select().from(organizations),
      db.select({ id: users.id, isActive: users.isActive, isFlagged: users.isFlagged, createdAt: users.createdAt }).from(users),
      db.select().from(subscriptions),
      db.select().from(subscriptionInvoices),
      db.select({ status: supportTickets.status, category: supportTickets.category, priority: supportTickets.priority }).from(supportTickets),
      db.select().from(saasPlans).orderBy(saasPlans.displayOrder),
    ]);
    const paidInvoices = allSubInvs.filter((i) => i.status === 'paid');
    const byPlan = allPlans.map((p) => ({
      planSlug: p.slug,
      planName: p.name,
      subscribers: allSubs.filter((s) => s.planId === p.slug).length,
      activeSubscribers: allSubs.filter((s) => s.planId === p.slug && s.status === 'active').length,
      collectedInr: Math.round(paidInvoices.filter((i) => i.planId === p.slug).reduce((s, i) => s + i.totalInr, 0)),
      refundedInr: Math.round(allSubInvs.filter((i) => i.planId === p.slug).reduce((s, i) => s + (i.refundedInr || 0), 0)),
    }));
    const orgStatusBreakdown = ['active', 'suspended', 'blocked', 'archived', 'deletion_requested'].map((st) => ({
      status: st,
      count: allOrgs.filter((o) => o.status === st).length,
    }));
    res.json({
      generatedAt: new Date().toISOString(),
      totals: {
        businesses: allOrgs.length,
        users: allUsers.length,
        activeUsers: allUsers.filter((u) => u.isActive).length,
        flaggedUsers: allUsers.filter((u) => u.isFlagged).length,
        collectedRevenueInr: Math.round(paidInvoices.reduce((s, i) => s + i.totalInr, 0)),
        outstandingInr: Math.round(allSubInvs.filter((i) => i.status === 'pending' || i.status === 'overdue').reduce((s, i) => s + i.totalInr, 0)),
        refundedInr: Math.round(allSubInvs.reduce((s, i) => s + (i.refundedInr || 0), 0)),
        openTickets: allTickets.filter((t) => ['open', 'in_progress', 'waiting'].includes(t.status)).length,
        resolvedTickets: allTickets.filter((t) => ['resolved', 'closed'].includes(t.status)).length,
      },
      byPlan,
      orgStatusBreakdown,
    });
  });

  // Dynamic Subscription Plan Builder (DB-driven + Versioned)
  router.get('/super-admin/plans', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [plans, features, planFeatures, versions] = await Promise.all([
      db.select().from(saasPlans).orderBy(saasPlans.displayOrder, saasPlans.id),
      db.select().from(featureRegistry).orderBy(featureRegistry.sortOrder),
      db.select().from(saasPlanFeatures),
      db.select().from(saasPlanVersions).orderBy(desc(saasPlanVersions.version)),
    ]);
    res.json({
      plans: plans.map((p) => ({
        ...p,
        features: planFeatures.filter((pf) => pf.planId === p.id),
        versions: versions.filter((v) => v.planId === p.id).slice(0, 5),
      })),
      featureRegistry: features,
    });
  });

  router.post('/super-admin/plans', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      slug: z.string().regex(/^[a-z0-9-]+$/).min(2).max(40),
      name: z.string().min(2).max(80),
      targetAudience: z.string().max(160).default(''),
      tagline: z.string().max(240).default(''),
      monthlyPriceInr: z.number().min(0),
      quarterlyPriceInr: z.number().min(0).default(0),
      halfYearlyPriceInr: z.number().min(0).default(0),
      annualPriceInr: z.number().min(0),
      lifetimePriceInr: z.number().min(0).default(0),
      setupFeeInr: z.number().min(0).default(0),
      taxRatePercent: z.number().min(0).max(50).default(18),
      trialDays: z.number().int().min(0).max(365).default(14),
      graceDays: z.number().int().min(0).max(90).default(7),
      supportLevel: z.enum(['community', 'email', 'priority', 'dedicated']).default('email'),
      isFree: z.boolean().default(false),
      isRecommended: z.boolean().default(false),
      isPublic: z.boolean().default(true),
      status: z.enum(['active', 'draft', 'archived']).default('active'),
      displayOrder: z.number().int().default(10),
      capabilities: z.array(z.string()).default([]),
      limitsJson: z.record(z.string(), z.number().int().min(-1)).default({}),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid plan configuration' });
      return;
    }
    const [created] = await db.insert(saasPlans).values({ ...parsed.data, version: 1 }).returning();
    await db.insert(saasPlanVersions).values({
      planId: created.id,
      version: 1,
      snapshot: parsed.data,
      createdBy: req.user?.email || 'admin',
    });
    const allFeatures = await db.select().from(featureRegistry);
    for (const f of allFeatures) {
      await db.insert(saasPlanFeatures).values({ planId: created.id, featureKey: f.key, enabled: true, limitValue: f.defaultLimit, limitPeriod: f.limitPeriod }).onConflictDoNothing();
    }
    await logPlatformAudit(req, 'PLAN_CREATED', 'saas_plan', created.id, { slug: created.slug, monthlyPriceInr: created.monthlyPriceInr });
    res.status(201).json({ plan: created });
  });

  router.put('/super-admin/plans/:id', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [existing] = await db.select().from(saasPlans).where(eq(saasPlans.id, id));
    if (!existing) {
      res.status(404).json({ error: 'Plan not found' });
      return;
    }
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      targetAudience: z.string().max(160).optional(),
      tagline: z.string().max(240).optional(),
      monthlyPriceInr: z.number().min(0).optional(),
      quarterlyPriceInr: z.number().min(0).optional(),
      halfYearlyPriceInr: z.number().min(0).optional(),
      annualPriceInr: z.number().min(0).optional(),
      lifetimePriceInr: z.number().min(0).optional(),
      setupFeeInr: z.number().min(0).optional(),
      taxRatePercent: z.number().min(0).max(50).optional(),
      trialDays: z.number().int().min(0).max(365).optional(),
      graceDays: z.number().int().min(0).max(90).optional(),
      supportLevel: z.enum(['community', 'email', 'priority', 'dedicated']).optional(),
      isFree: z.boolean().optional(),
      isRecommended: z.boolean().optional(),
      isPublic: z.boolean().optional(),
      status: z.enum(['active', 'draft', 'archived']).optional(),
      displayOrder: z.number().int().optional(),
      capabilities: z.array(z.string()).optional(),
      limitsJson: z.record(z.string(), z.number().int().min(-1)).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid plan update' });
      return;
    }
    const nextVersion = existing.version + 1;
    const [updated] = await db
      .update(saasPlans)
      .set({ ...parsed.data, version: nextVersion, updatedAt: new Date() })
      .where(eq(saasPlans.id, id))
      .returning();
    await db.insert(saasPlanVersions).values({
      planId: id,
      version: nextVersion,
      snapshot: updated as unknown as Record<string, unknown>,
      createdBy: req.user?.email || 'admin',
    });
    await logPlatformAudit(req, 'PLAN_UPDATED', 'saas_plan', id, { slug: existing.slug, version: nextVersion });
    res.json({ plan: updated });
  });

  // Feature Registry & Matrix Toggles
  router.get('/super-admin/features', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [features, plans, planFeatures, overrides] = await Promise.all([
      db.select().from(featureRegistry).orderBy(featureRegistry.sortOrder),
      db.select().from(saasPlans).orderBy(saasPlans.displayOrder),
      db.select().from(saasPlanFeatures),
      db.select().from(tenantFeatureOverrides).orderBy(desc(tenantFeatureOverrides.updatedAt)),
    ]);
    res.json({ features, plans, planFeatures, overrides });
  });

  router.patch('/super-admin/features/:key/global', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const key = String(req.params['key']);
    const enabled = Boolean(req.body?.globalEnabled);
    const [updated] = await db
      .update(featureRegistry)
      .set({ globalEnabled: enabled })
      .where(eq(featureRegistry.key, key))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }
    await logPlatformAudit(req, 'FEATURE_GLOBAL_TOGGLED', 'feature', key, { globalEnabled: enabled });
    res.json({ feature: updated });
  });

  router.put('/super-admin/features/:key', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const key = String(req.params['key']);
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      description: z.string().max(400).optional(),
      category: z.string().trim().min(2).max(40).optional(),
      valueType: z.enum(['boolean', 'limit']).optional(),
      defaultLimit: z.number().int().min(-1).optional(),
      sortOrder: z.number().int().min(0).max(9999).optional(),
      globalEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid feature payload' });
      return;
    }
    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch['name'] = parsed.data.name;
    if (parsed.data.description !== undefined) patch['description'] = parsed.data.description;
    if (parsed.data.category !== undefined) patch['category'] = parsed.data.category;
    if (parsed.data.valueType !== undefined) patch['valueType'] = parsed.data.valueType;
    if (parsed.data.defaultLimit !== undefined) patch['defaultLimit'] = parsed.data.defaultLimit;
    if (parsed.data.sortOrder !== undefined) patch['sortOrder'] = parsed.data.sortOrder;
    if (parsed.data.globalEnabled !== undefined) patch['globalEnabled'] = parsed.data.globalEnabled;
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: 'No fields to update' });
      return;
    }
    const [updated] = await db
      .update(featureRegistry)
      .set(patch)
      .where(eq(featureRegistry.key, key))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }
    await logPlatformAudit(req, 'FEATURE_UPDATED', 'feature', key, patch);
    res.json({ feature: updated });
  });

  router.post('/super-admin/features/bulk-global', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      category: z.string().trim().min(1).optional(),
      keys: z.array(z.string().min(1)).optional(),
      globalEnabled: z.boolean(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid bulk payload' });
      return;
    }
    const { category, keys, globalEnabled } = parsed.data;
    if (!category && (!keys || keys.length === 0)) {
      res.status(400).json({ error: 'Provide a category or keys array' });
      return;
    }
    const whereClause = keys && keys.length > 0 ? inArray(featureRegistry.key, keys) : eq(featureRegistry.category, category!);
    const updated = await db
      .update(featureRegistry)
      .set({ globalEnabled })
      .where(whereClause)
      .returning();
    await logPlatformAudit(req, 'FEATURE_BULK_GLOBAL_TOGGLED', 'feature', category ?? 'custom', {
      count: updated.length,
      globalEnabled,
    });
    res.json({ updatedCount: updated.length, features: updated });
  });

  router.put('/super-admin/plans/:planId/features', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const planId = Number(req.params['planId']);
    const schema = z.object({
      featureKey: z.string().min(1),
      enabled: z.boolean(),
      limitValue: z.number().int().min(-1).default(-1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid plan feature payload' });
      return;
    }
    await db.execute(sql`
      INSERT INTO saas_plan_features (plan_id, feature_key, enabled, limit_value, limit_period)
      VALUES (${planId}, ${parsed.data.featureKey}, ${parsed.data.enabled}, ${parsed.data.limitValue}, 'monthly')
      ON CONFLICT (plan_id, feature_key)
      DO UPDATE SET enabled = ${parsed.data.enabled}, limit_value = ${parsed.data.limitValue};
    `);
    await logPlatformAudit(req, 'PLAN_FEATURE_UPDATED', 'saas_plan', planId, parsed.data);
    res.json({ ok: true });
  });

  router.put('/super-admin/tenants/:orgId/feature-override', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    const schema = z.object({
      featureKey: z.string().min(1),
      enabled: z.boolean(),
      limitValue: z.number().int().min(-1).nullable().optional(),
      expiresAt: z.string().nullable().optional(),
      reason: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid override payload' });
      return;
    }
    const expDate = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
    await db.execute(sql`
      INSERT INTO tenant_feature_overrides (org_id, feature_key, enabled, limit_value, expires_at, reason, updated_by, updated_at)
      VALUES (${orgId}, ${parsed.data.featureKey}, ${parsed.data.enabled}, ${parsed.data.limitValue ?? null}, ${expDate}, ${parsed.data.reason || ''}, ${req.user?.email || 'admin'}, now())
      ON CONFLICT (org_id, feature_key)
      DO UPDATE SET enabled = ${parsed.data.enabled}, limit_value = ${parsed.data.limitValue ?? null}, expires_at = ${expDate}, reason = ${parsed.data.reason || ''}, updated_by = ${req.user?.email || 'admin'}, updated_at = now();
    `);
    await logPlatformAudit(req, 'TENANT_FEATURE_OVERRIDE', 'organization', orgId, parsed.data, orgId);
    res.json({ ok: true });
  });

  // Add-ons CRUD
  router.get('/super-admin/addons', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [addons, purchases] = await Promise.all([
      db.select().from(saasAddons).orderBy(saasAddons.priceInr),
      db.select().from(subscriptionAddons).orderBy(desc(subscriptionAddons.purchasedAt)).limit(50),
    ]);
    res.json({ addons, purchases });
  });

  router.post('/super-admin/addons', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      slug: z.string().regex(/^[a-z0-9-]+$/),
      name: z.string().min(2),
      description: z.string().default(''),
      resourceKey: z.string().min(1),
      quotaDelta: z.number().int().min(1),
      billingType: z.enum(['recurring', 'one_time']).default('recurring'),
      priceInr: z.number().min(0),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid add-on' });
      return;
    }
    const [created] = await db.insert(saasAddons).values(parsed.data).returning();
    await logPlatformAudit(req, 'ADDON_CREATED', 'saas_addon', created.id, parsed.data);
    res.status(201).json({ addon: created });
  });

  // Coupons CRUD
  router.get('/super-admin/coupons', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [list, redemptions] = await Promise.all([
      db.select().from(coupons).orderBy(desc(coupons.createdAt)),
      db.select().from(couponRedemptions).orderBy(desc(couponRedemptions.redeemedAt)).limit(50),
    ]);
    res.json({ coupons: list, redemptions });
  });

  router.post('/super-admin/coupons', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      code: z.string().trim().min(3).max(40),
      description: z.string().max(240).default(''),
      discountType: z.enum(['percent', 'fixed', 'trial_days']),
      discountValue: z.number().positive(),
      duration: z.enum(['once', 'recurring']).default('once'),
      applicablePlanIds: z.array(z.string()).default([]),
      minPurchaseInr: z.number().min(0).default(0),
      maxRedemptions: z.number().int().min(0).default(0),
      validUntil: z.string().nullable().optional(),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid coupon' });
      return;
    }
    const [created] = await db
      .insert(coupons)
      .values({
        ...parsed.data,
        code: parsed.data.code.toUpperCase(),
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
      })
      .returning();
    await logPlatformAudit(req, 'COUPON_CREATED', 'coupon', created.id, { code: created.code });
    res.status(201).json({ coupon: created });
  });

  router.patch('/super-admin/coupons/:id', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const isActive = Boolean(req.body?.isActive);
    const [updated] = await db.update(coupons).set({ isActive }).where(eq(coupons.id, id)).returning();
    if (!updated) {
      res.status(404).json({ error: 'Coupon not found' });
      return;
    }
    res.json({ coupon: updated });
  });

  // Finance: Transactions, Failed Payments, Refunds
  router.get('/super-admin/finance', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [allInvoices, allOrgs, allRedemptions] = await Promise.all([
      db.select().from(subscriptionInvoices).orderBy(desc(subscriptionInvoices.createdAt)),
      db.select({ id: organizations.id, name: organizations.name }).from(organizations),
      db.select().from(couponRedemptions).orderBy(desc(couponRedemptions.redeemedAt)).limit(50),
    ]);
    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    res.json({
      invoices: allInvoices.map((i) => ({ ...i, orgName: orgMap.get(i.orgId) ?? `Org #${i.orgId}` })),
      redemptions: allRedemptions,
    });
  });

  router.post('/super-admin/invoices/:invoiceId/refund', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const invoiceId = Number(req.params['invoiceId']);
    const [inv] = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const amount = Number(req.body?.amount ?? inv.totalInr);
    if (!Number.isFinite(amount) || amount <= 0 || amount > inv.totalInr - (inv.refundedInr || 0)) {
      res.status(400).json({ error: 'Invalid refund amount' });
      return;
    }
    const nextRefunded = Math.round(((inv.refundedInr || 0) + amount) * 100) / 100;
    const nextStatus = nextRefunded >= inv.totalInr ? 'refunded' : inv.status;
    const [updated] = await db
      .update(subscriptionInvoices)
      .set({ refundedInr: nextRefunded, status: nextStatus, notes: `${inv.notes ? inv.notes + ' | ' : ''}Refunded ₹${amount}` })
      .where(eq(subscriptionInvoices.id, invoiceId))
      .returning();
    await logPlatformAudit(req, 'BILLING_INVOICE_REFUNDED', 'subscription_invoice', invoiceId, { amount, nextStatus }, inv.orgId);
    res.json({ invoice: updated });
  });

  // Announcements CRUD
  router.get('/super-admin/announcements', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const list = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
    res.json({ announcements: list });
  });

  router.post('/super-admin/announcements', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      title: z.string().min(2).max(160),
      message: z.string().min(2).max(2000),
      severity: z.enum(['info', 'warning', 'critical', 'promo']).default('info'),
      targetAudience: z.enum(['all', 'plan', 'org']).default('all'),
      targetPlanIds: z.array(z.string()).default([]),
      targetOrgIds: z.array(z.number().int()).default([]),
      ctaLabel: z.string().max(60).default(''),
      ctaUrl: z.string().max(300).default(''),
      endsAt: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid announcement' });
      return;
    }
    const [created] = await db
      .insert(announcements)
      .values({
        ...parsed.data,
        endsAt: parsed.data.endsAt ? new Date(parsed.data.endsAt) : null,
        createdBy: req.user?.email || 'admin',
      })
      .returning();
    await logPlatformAudit(req, 'ANNOUNCEMENT_CREATED', 'announcement', created.id, { title: created.title });
    res.status(201).json({ announcement: created });
  });

  router.patch('/super-admin/announcements/:id', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const isActive = Boolean(req.body?.isActive);
    const [updated] = await db.update(announcements).set({ isActive }).where(eq(announcements.id, id)).returning();
    res.json({ announcement: updated });
  });

  // Support Tickets (Super Admin)
  router.get('/super-admin/tickets', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [tickets, allOrgs] = await Promise.all([
      db.select().from(supportTickets).orderBy(desc(supportTickets.updatedAt)),
      db.select({ id: organizations.id, name: organizations.name }).from(organizations),
    ]);
    const orgMap = new Map(allOrgs.map((o) => [o.id, o.name]));
    res.json({ tickets: tickets.map((t) => ({ ...t, orgName: orgMap.get(t.orgId) ?? `Org #${t.orgId}` })) });
  });

  router.get('/super-admin/tickets/:id/messages', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const messages = await db.select().from(supportMessages).where(eq(supportMessages.ticketId, id)).orderBy(supportMessages.createdAt);
    res.json({ messages });
  });

  router.post('/super-admin/tickets/:id/reply', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      body: z.string().min(2).max(5000),
      isInternalNote: z.boolean().default(false),
      status: z.enum(['open', 'in_progress', 'waiting', 'resolved', 'closed']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid reply' });
      return;
    }
    const [msg] = await db
      .insert(supportMessages)
      .values({
        ticketId: id,
        senderUserId: req.dbUserId!,
        senderEmail: req.user?.email || 'support',
        senderRole: 'admin',
        body: parsed.data.body,
        isInternalNote: parsed.data.isInternalNote,
      })
      .returning();
    await db
      .update(supportTickets)
      .set({ updatedAt: new Date(), ...(parsed.data.status ? { status: parsed.data.status } : {}) })
      .where(eq(supportTickets.id, id));
    res.status(201).json({ message: msg });
  });

  // Audit Logs, Error Logs & Lifecycle Trigger
  router.get('/super-admin/audit-logs', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [platformLogs, tenantLogs] = await Promise.all([
      db.select().from(platformAuditLogs).orderBy(desc(platformAuditLogs.createdAt)).limit(200),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100),
    ]);
    res.json({ platformLogs, tenantLogs });
  });

  router.get('/super-admin/error-logs', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const logs = await db.select().from(errorLogs).orderBy(desc(errorLogs.createdAt)).limit(200);
    res.json({ logs });
  });

  router.post('/super-admin/lifecycle/run', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const result = await runLifecycleAutomation();
    await logPlatformAudit(req, 'LIFECYCLE_AUTOMATION_RUN', 'system', 'scheduler', result);
    res.json(result);
  });

  // Global Platform Settings (Masked Secrets)
  router.get('/super-admin/settings', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    const [s] = await db.select().from(platformSettings).limit(1);
    if (!s) {
      res.status(404).json({ error: 'Platform settings not initialized' });
      return;
    }
    res.json({
      platformName: s.platformName,
      tagline: s.tagline,
      logoUrl: s.logoUrl,
      faviconUrl: s.faviconUrl,
      primaryColor: s.primaryColor,
      defaultCurrency: s.defaultCurrency,
      defaultTimezone: s.defaultTimezone,
      gstRatePercent: s.gstRatePercent,
      platformGstin: s.platformGstin,
      legalEntityName: s.legalEntityName,
      supportEmail: s.supportEmail,
      supportPhone: s.supportPhone,
      registrationEnabled: s.registrationEnabled,
      requireEmailVerification: s.requireEmailVerification,
      defaultPlanId: s.defaultPlanId,
      defaultTrialDays: s.defaultTrialDays,
      defaultGraceDays: s.defaultGraceDays,
      maintenanceMode: s.maintenanceMode,
      maintenanceMessage: s.maintenanceMessage,
      termsUrl: s.termsUrl,
      privacyUrl: s.privacyUrl,
      dataRetentionDays: s.dataRetentionDays,
      emailProvider: s.emailProvider,
      smtpHost: s.smtpHost,
      smtpPort: s.smtpPort,
      smtpUser: s.smtpUser,
      hasSmtpPass: Boolean(s.smtpPassEnc),
      smtpPassMasked: s.smtpPassEnc ? maskSecret('configured-secret') : '',
      smtpFrom: s.smtpFrom,
      hasResendApiKey: Boolean(s.resendApiKeyEnc),
      zohoCpaasRegion: s.zohoCpaasRegion || 'in',
      hasZohoCpaasApiKey: Boolean(s.zohoCpaasApiKeyEnc),
      zohoCpaasApiKeyMasked: s.zohoCpaasApiKeyEnc ? maskSecret('configured-secret') : '',
      zohoCpaasFromEmail: s.zohoCpaasFromEmail || '',
      zohoCpaasFromName: s.zohoCpaasFromName || '',
      payuEnabled: s.payuEnabled,
      payuMode: s.payuMode,
      payuMerchantKey: s.payuMerchantKey,
      hasPayuSalt: Boolean(s.payuMerchantSaltEnc),
      zohoEnabled: s.zohoEnabled,
      zohoMode: s.zohoMode,
      zohoAccountId: s.zohoAccountId,
      hasZohoApiKey: Boolean(s.zohoApiKeyEnc),
      hasZohoWebhookSecret: Boolean(s.zohoWebhookSecretEnc),
      payglocalEnabled: s.payglocalEnabled,
      payglocalMode: s.payglocalMode,
      payglocalMerchantId: s.payglocalMerchantId,
      hasPayglocalApiKey: Boolean(s.payglocalApiKeyEnc),
      hasPayglocalWebhookSecret: Boolean(s.payglocalWebhookSecretEnc),
      whatsappProvider: s.whatsappProvider,
      hasWhatsappKey: Boolean(s.whatsappApiKeyEnc),
      smsProvider: s.smsProvider,
      hasSmsKey: Boolean(s.smsApiKeyEnc),
    });
  });

  router.put('/super-admin/settings', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      platformName: z.string().min(2).max(120).optional(),
      tagline: z.string().max(240).optional(),
      primaryColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/).optional(),
      defaultCurrency: z.string().min(3).max(5).optional(),
      defaultTimezone: z.string().max(64).optional(),
      gstRatePercent: z.number().min(0).max(50).optional(),
      platformGstin: z.string().max(20).optional(),
      legalEntityName: z.string().max(180).optional(),
      supportEmail: z.string().email().or(z.literal('')).optional(),
      supportPhone: z.string().max(30).optional(),
      registrationEnabled: z.boolean().optional(),
      requireEmailVerification: z.boolean().optional(),
      defaultPlanId: z.string().max(40).optional(),
      defaultTrialDays: z.number().int().min(0).max(365).optional(),
      defaultGraceDays: z.number().int().min(0).max(90).optional(),
      maintenanceMode: z.boolean().optional(),
      maintenanceMessage: z.string().max(500).optional(),
      termsUrl: z.string().max(300).optional(),
      privacyUrl: z.string().max(300).optional(),
      dataRetentionDays: z.number().int().min(30).max(36500).optional(),
      emailProvider: z.enum(['sandbox', 'smtp', 'resend', 'zoho_cpaas']).optional(),
      smtpHost: z.string().max(200).optional(),
      smtpPort: z.number().int().min(1).max(65535).optional(),
      smtpUser: z.string().max(200).optional(),
      smtpPass: z.string().max(500).optional(),
      smtpFrom: z.string().max(200).optional(),
      resendApiKey: z.string().max(500).optional(),
      zohoCpaasRegion: z.enum(['in', 'com', 'zeptomail_com', 'eu', 'au', 'ca', 'jp']).optional(),
      zohoCpaasApiKey: z.string().max(500).optional(),
      zohoCpaasFromEmail: z.string().max(200).optional(),
      zohoCpaasFromName: z.string().max(120).optional(),
      payuEnabled: z.boolean().optional(),
      payuMode: z.enum(['sandbox', 'live']).optional(),
      payuMerchantKey: z.string().max(200).optional(),
      payuMerchantSalt: z.string().max(500).optional(),
      zohoEnabled: z.boolean().optional(),
      zohoMode: z.enum(['sandbox', 'live']).optional(),
      zohoAccountId: z.string().max(200).optional(),
      zohoApiKey: z.string().max(500).optional(),
      zohoWebhookSecret: z.string().max(500).optional(),
      payglocalEnabled: z.boolean().optional(),
      payglocalMode: z.enum(['sandbox', 'live']).optional(),
      payglocalMerchantId: z.string().max(200).optional(),
      payglocalApiKey: z.string().max(500).optional(),
      payglocalWebhookSecret: z.string().max(500).optional(),
      whatsappProvider: z.string().max(40).optional(),
      whatsappApiKey: z.string().max(500).optional(),
      smsProvider: z.string().max(40).optional(),
      smsApiKey: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings payload' });
      return;
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    const plainFields = [
      'platformName', 'tagline', 'primaryColor', 'defaultCurrency', 'defaultTimezone',
      'gstRatePercent', 'platformGstin', 'legalEntityName', 'supportEmail', 'supportPhone',
      'registrationEnabled', 'requireEmailVerification', 'defaultPlanId', 'defaultTrialDays',
      'defaultGraceDays', 'maintenanceMode', 'maintenanceMessage', 'termsUrl', 'privacyUrl',
      'dataRetentionDays', 'emailProvider', 'smtpHost', 'smtpPort', 'smtpUser', 'smtpFrom',
      'zohoCpaasRegion', 'zohoCpaasFromEmail', 'zohoCpaasFromName',
      'payuEnabled', 'payuMode', 'payuMerchantKey', 'zohoEnabled', 'zohoMode', 'zohoAccountId',
      'payglocalEnabled', 'payglocalMode', 'payglocalMerchantId',
      'whatsappProvider', 'smsProvider',
    ] as const;
    for (const k of plainFields) {
      if (d[k] !== undefined) patch[k] = typeof d[k] === 'string' ? (d[k] as string).trim() : d[k];
    }
    const encMap: Array<[string | undefined, string]> = [
      [d.smtpPass, 'smtpPassEnc'],
      [d.resendApiKey, 'resendApiKeyEnc'],
      [d.zohoCpaasApiKey, 'zohoCpaasApiKeyEnc'],
      [d.payuMerchantSalt, 'payuMerchantSaltEnc'],
      [d.zohoApiKey, 'zohoApiKeyEnc'],
      [d.zohoWebhookSecret, 'zohoWebhookSecretEnc'],
      [d.payglocalApiKey, 'payglocalApiKeyEnc'],
      [d.payglocalWebhookSecret, 'payglocalWebhookSecretEnc'],
      [d.whatsappApiKey, 'whatsappApiKeyEnc'],
      [d.smsApiKey, 'smsApiKeyEnc'],
    ];
    for (const [val, col] of encMap) {
      if (val && !val.includes('••')) {
        patch[col] = encryptSecret(val.trim());
      }
    }
    await db.update(platformSettings).set(patch).where(eq(platformSettings.singletonKey, 'default'));
    await logPlatformAudit(req, 'PLATFORM_SETTINGS_UPDATED', 'platform_settings', 'default', { keys: Object.keys(patch) });
    res.json({ ok: true });
  });

  router.post('/super-admin/settings/test-email', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({ recipientEmail: z.string().trim().email().optional() });
    const parsed = schema.safeParse(req.body ?? {});
    const to = (parsed.success && parsed.data.recipientEmail) || req.user?.email || '';
    if (!to) {
      res.status(400).json({ error: 'Enter a valid recipient email address for the test.' });
      return;
    }
    const log = await sendPlatformEmail({
      recipientEmail: to,
      subject: 'VyaparFlow — Email Provider Test',
      bodyHtml: `<p>Your global email configuration is connected and working.</p><p>Dispatched to <strong>${to.replace(/[<>&"']/g, '')}</strong> at ${new Date().toISOString()}.</p>`,
      templateEvent: 'super_admin_email_test',
    });
    if (!log) {
      res.status(500).json({ ok: false, error: 'Platform admin workspace not found.' });
      return;
    }
    res.json({
      ok: log.status !== 'failed',
      provider: log.provider,
      message:
        log.status === 'failed'
          ? `Email test failed (${log.provider.toUpperCase()}): ${log.errorMessage}`
          : `Test email dispatched via ${log.provider.toUpperCase()} to ${to}.`,
    });
  });

  // Safe platform JSON backup export (no secret hashes or keys)
  router.get('/super-admin/backup/export', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const [orgs, subs, subInvs, plans, featReg, planFeats, cpn, addn, ann] = await Promise.all([
      db.select().from(organizations),
      db.select().from(subscriptions),
      db.select().from(subscriptionInvoices),
      db.select().from(saasPlans),
      db.select().from(featureRegistry),
      db.select().from(saasPlanFeatures),
      db.select().from(coupons),
      db.select().from(saasAddons),
      db.select().from(announcements),
    ]);
    await logPlatformAudit(req, 'PLATFORM_BACKUP_EXPORTED', 'system', 'backup', { orgCount: orgs.length });
    res.setHeader('Content-Disposition', `attachment; filename="vyaparflow-platform-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json({
      exportedAt: new Date().toISOString(),
      organizations: orgs,
      subscriptions: subs,
      subscriptionInvoices: subInvs,
      saasPlans: plans,
      featureRegistry: featReg,
      saasPlanFeatures: planFeats,
      coupons: cpn,
      saasAddons: addn,
      announcements: ann,
    });
  });

  return router;
}
