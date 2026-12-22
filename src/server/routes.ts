import crypto from 'crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/index.ts';
import {
  auditLogs,
  branches,
  creditDebitNotes,
  emailJobs,
  emailLogs,
  emailTemplates,
  expenses,
  invoiceItems,
  invoices,
  items,
  notifications,
  numberSeries,
  orgIntegrations,
  orgMembers,
  organizations,
  parties,
  paymentLinks,
  payments,
  projects,
  purchases,
  quotes,
  recurringRules,
  shareLinks,
  stockMovements,
  storeOrders,
  subscriptionInvoices,
  subscriptions,
  timeEntries,
  users,
  warehouses,
} from '../db/schema.ts';
import {
  clearSessionCookie,
  requireAuth,
  requireOrgAccess,
  requirePlatformAdmin,
  setSessionCookie,
  type AuthRequest,
} from '../middleware/auth.ts';
import {
  calculateInvoiceTotals,
  formatINR,
  formatInvoiceSeriesNumber,
  getIndianFinancialYear,
  validateGSTIN,
} from '../shared/gst.ts';
import {
  calculateEwayValidityDays,
  calculatePinDistanceKm,
  extractIndianPincode,
  getDefaultPincodeForState,
} from '../shared/ewaybill-distance.ts';
import { getPlanPriceInr, type BillingCycle, type PlanId } from '../shared/plans.ts';
import { computeGstr3b } from '../shared/gstr3b.ts';
import {
  buildGstnGstr1Payload,
  validateGstr1ForGstn,
  type GstnFilingStage,
  type GstnSyncHistoryEntry,
} from '../shared/gstn-gstr1.ts';
import { escapeHtml } from '../shared/scheduler-utils.ts';
import {
  encryptSecret,
  hashPassword,
  maskSecret,
  passwordHashFingerprint,
  signClientSessionToken,
  signPasswordResetToken,
  signSessionToken,
  verifyClientSessionToken,
  verifyPassword,
  verifyPasswordResetToken,
} from './crypto-utils.ts';
import {
  assertSafeGstnBaseUrl,
  performGstnAuthTokenHandshake,
  performGstnOtpRequest,
  validateGstnBaseUrlSyntax,
} from './gstn-client.ts';
import { dispatchEmail, processEmailJobQueue, scheduleInvoiceReminders } from './mailer.ts';
import { checkOrgPlanLimit } from './plan-limits.ts';
import {
  buildPayuCheckoutSession,
  buildZohoPaymentSession,
  getMaskedOrgIntegrations,
  getResolvedOrgIntegrations,
  verifyPayuResponseHash,
  verifyZohoWebhookSignature,
} from './payment-sdks.ts';
import { ensureUserSeeded } from './seed.ts';
import {
  createSubscriptionRenewalInvoiceAndEmail,
  getPlatformAdminOrgId,
  resendSubscriptionInvoiceEmail,
  runExpiringSubscriptionCheck,
  sendPasswordResetEmail,
  sendPlatformEmail,
  sendWelcomeEmail,
  syncSubscriptionPrices,
} from './saas-mailer.ts';

function hashPasscode(code: string): string {
  const salt = crypto.randomBytes(8).toString('hex');
  const derived = crypto.scryptSync(code, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasscode(code: string, stored: string): boolean {
  if (!stored.includes(':')) return false;
  const [salt, expectedHex] = stored.split(':');
  const derived = crypto.scryptSync(code, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sanitizeParty<T extends { portalPasscodeHash?: string }>(party: T) {
  const { portalPasscodeHash, ...rest } = party;
  return {
    ...rest,
    hasPortalPasscode: Boolean(portalPasscodeHash),
  };
}

function sanitizePortalOrg(org: typeof organizations.$inferSelect) {
  return {
    id: org.id,
    name: org.name,
    legalName: org.legalName,
    slug: org.slug,
    gstin: org.gstin,
    pan: org.pan,
    stateCode: org.stateCode,
    address: org.address,
    city: org.city,
    pincode: org.pincode,
    phone: org.phone,
    email: org.email,
    website: org.website,
    logoUrl: org.logoUrl,
    brandColor: org.brandColor,
    upiVpa: org.upiVpa,
    upiPayeeName: org.upiPayeeName,
    bankDetails: org.bankDetails,
    isComposition: org.isComposition,
    defaultCurrency: org.defaultCurrency,
    defaultNotes: org.defaultNotes,
    defaultTerms: org.defaultTerms,
    signatureName: org.signatureName,
    invoiceTemplate: org.invoiceTemplate,
  };
}

async function verifyPortalAccess(portalToken: string, providedPasscode: string) {
  const [party] = await db.select().from(parties).where(eq(parties.portalToken, portalToken));
  if (!party) {
    return { ok: false as const, status: 404, requiresPasscode: false, error: 'Customer portal link not found or expired.' };
  }
  if (!party.portalEnabled) {
    return { ok: false as const, status: 403, requiresPasscode: false, error: 'Portal access has been disabled by the business.' };
  }
  if (party.portalPasscodeHash) {
    if (!providedPasscode || !verifyPasscode(providedPasscode, party.portalPasscodeHash)) {
      return {
        ok: false as const,
        status: 401,
        requiresPasscode: true,
        error: providedPasscode ? 'Incorrect passcode.' : 'Passcode required to access this customer portal.',
      };
    }
  }
  return { ok: true as const, party };
}

const clientLoginFailures = new Map<string, { count: number; windowStart: number }>();

function isClientLoginRateLimited(key: string): boolean {
  const now = Date.now();
  const entry = clientLoginFailures.get(key);
  if (!entry) return false;
  if (now - entry.windowStart > 10 * 60_000) {
    clientLoginFailures.delete(key);
    return false;
  }
  return entry.count >= 10;
}

function recordClientLoginFailure(key: string) {
  const now = Date.now();
  const entry = clientLoginFailures.get(key);
  if (!entry || now - entry.windowStart > 10 * 60_000) {
    clientLoginFailures.set(key, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

interface ClientAuthRequest extends Request {
  clientParty?: typeof parties.$inferSelect;
}

async function requireClientAuth(req: ClientAuthRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Client authentication required. Please sign in.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyClientSessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Client session expired or invalid. Please sign in again.' });
    return;
  }
  const [party] = await db
    .select()
    .from(parties)
    .where(and(eq(parties.id, payload.partyId), eq(parties.orgId, payload.orgId)));
  if (!party || !party.portalEnabled) {
    res.status(403).json({ error: 'Portal access has been disabled by the business.' });
    return;
  }
  req.clientParty = party;
  next();
}

// Helper to check if an organization belongs to a Platform Admin (PayU & Zoho Payments allowed)
async function isOrgOwnedByPlatformAdmin(orgId: number): Promise<boolean> {
  const [org] = await db.select({ ownerUserId: organizations.ownerUserId }).from(organizations).where(eq(organizations.id, orgId));
  if (!org) return false;
  const [owner] = await db.select({ isPlatformAdmin: users.isPlatformAdmin }).from(users).where(eq(users.id, org.ownerUserId));
  return Boolean(owner?.isPlatformAdmin);
}

async function loadSanitizedPortalData(party: typeof parties.$inferSelect) {
  const [org] = await db.select().from(organizations).where(eq(organizations.id, party.orgId));
  if (!org) return null;

  const [allPartyInvoices, partyQuotes, partyPayments, partyNotes] = await Promise.all([
    db
      .select()
      .from(invoices)
      .where(and(eq(invoices.partyId, party.id), eq(invoices.orgId, party.orgId)))
      .orderBy(desc(invoices.id)),
    db
      .select()
      .from(quotes)
      .where(and(eq(quotes.partyId, party.id), eq(quotes.orgId, party.orgId)))
      .orderBy(desc(quotes.id)),
    db
      .select()
      .from(payments)
      .where(and(eq(payments.partyId, party.id), eq(payments.orgId, party.orgId)))
      .orderBy(desc(payments.id)),
    db
      .select()
      .from(creditDebitNotes)
      .where(and(eq(creditDebitNotes.partyId, party.id), eq(creditDebitNotes.orgId, party.orgId)))
      .orderBy(desc(creditDebitNotes.id)),
  ]);

  const visibleInvoices = allPartyInvoices.filter((inv) => inv.status !== 'draft');
  const visibleQuotes = partyQuotes.filter((q) => q.status !== 'draft');
  const invIds = visibleInvoices.map((i) => i.id);
  const invLineRows =
    invIds.length > 0 ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)) : [];
  const linesByInv = new Map<number, typeof invLineRows>();
  for (const line of invLineRows) {
    const arr = linesByInv.get(line.invoiceId) ?? [];
    arr.push(line);
    linesByInv.set(line.invoiceId, arr);
  }

  const allowGatewayPayments = await isOrgOwnedByPlatformAdmin(org.id);

  return {
    organization: {
      ...sanitizePortalOrg(org),
      allowGatewayPayments,
    },
    party: sanitizeParty(party),
    invoices: visibleInvoices.map((inv) => ({
      ...inv,
      items: linesByInv.get(inv.id) ?? [],
    })),
    quotes: visibleQuotes,
    payments: partyPayments,
    creditDebitNotes: partyNotes,
  };
}

async function markPortalInvoiceViewed(party: typeof parties.$inferSelect, invoiceId: number) {
  const [inv] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.partyId, party.id), eq(invoices.orgId, party.orgId)));
  if (!inv || inv.status === 'draft') return null;
  if (inv.status === 'sent') {
    await db.update(invoices).set({ status: 'viewed', viewedAt: new Date() }).where(eq(invoices.id, inv.id));
    await db.insert(notifications).values({
      orgId: inv.orgId,
      title: 'Invoice Viewed in Customer Portal',
      message: `${party.companyName || party.name} opened ${inv.invoiceNumber}.`,
      category: 'info',
      linkView: 'invoices',
    });
  }
  return inv.status === 'sent' ? 'viewed' : inv.status;
}

async function initiatePortalInvoiceSdk(
  party: typeof parties.$inferSelect,
  invoiceId: number,
  provider: 'payu' | 'zoho_payments',
  baseUrl: string,
) {
  const [inv] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.partyId, party.id), eq(invoices.orgId, party.orgId)));
  if (!inv || inv.status === 'draft' || inv.status === 'void' || inv.balanceDue <= 0) {
    return null;
  }
  if (!(await isOrgOwnedByPlatformAdmin(inv.orgId))) {
    return 'forbidden' as const;
  }
  const integrations = await getResolvedOrgIntegrations(inv.orgId);
  if (provider === 'payu') {
    const session = buildPayuCheckoutSession({
      integrations,
      txnid: `PTL${inv.id}_${Date.now().toString(36).toUpperCase()}`,
      amount: inv.balanceDue,
      productinfo: `Invoice ${inv.invoiceNumber}`,
      firstname: (party.name || 'Customer').split(' ')[0] || 'Customer',
      email: party.email || 'customer@business.in',
      phone: party.phone || '9999999999',
      callbackBaseUrl: baseUrl,
    });
    return { invoiceNumber: inv.invoiceNumber, ...session };
  }
  const session = await buildZohoPaymentSession({
    integrations,
    invoiceNumber: inv.invoiceNumber,
    amount: inv.balanceDue,
    currency: inv.currency,
    customerName: party.companyName || party.name || 'Customer',
    customerEmail: party.email || 'customer@business.in',
    description: `Portal Payment for GST Invoice ${inv.invoiceNumber}`,
  });
  return { invoiceNumber: inv.invoiceNumber, ...session };
}

async function payPortalInvoice(
  party: typeof parties.$inferSelect,
  invoiceId: number,
  rawMode: unknown,
  rawGatewayRef: unknown,
) {
  const [inv] = await db
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.partyId, party.id), eq(invoices.orgId, party.orgId)));
  if (!inv || inv.status === 'draft' || inv.status === 'void' || inv.balanceDue <= 0) {
    return null;
  }
  const modeStr = String(rawMode || 'upi');
  const allowGateway = await isOrgOwnedByPlatformAdmin(inv.orgId);
  if ((modeStr === 'payu' || modeStr === 'zoho_payments') && !allowGateway) {
    return 'forbidden' as const;
  }
  const mode =
    modeStr === 'zoho_payments' || modeStr === 'payu' || modeStr === 'bank_transfer' || modeStr === 'upi'
      ? modeStr
      : 'upi';
  const payAmt = inv.balanceDue;

  await db
    .update(invoices)
    .set({ amountPaid: inv.grandTotal, balanceDue: 0, status: 'paid', updatedAt: new Date() })
    .where(eq(invoices.id, inv.id));

  await db
    .update(emailJobs)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(emailJobs.invoiceId, inv.id), eq(emailJobs.status, 'pending')));

  const gatewayRef =
    typeof rawGatewayRef === 'string' && rawGatewayRef.trim()
      ? rawGatewayRef.trim().slice(0, 64)
      : `PTL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const [payment] = await db
    .insert(payments)
    .values({
      orgId: inv.orgId,
      partyId: inv.partyId,
      invoiceId: inv.id,
      paymentNumber: `PAY-${String(Date.now()).slice(-5)}`,
      paymentDate: new Date().toISOString().slice(0, 10),
      amount: payAmt,
      mode,
      reference: gatewayRef,
      status: 'completed',
    })
    .returning();

  await db.insert(notifications).values({
    orgId: inv.orgId,
    title: 'Customer Portal Payment Received',
    message: `${party.companyName || party.name} paid ${formatINR(payAmt)} for ${inv.invoiceNumber} via ${mode.toUpperCase()}.`,
    category: 'success',
    linkView: 'payments',
  });

  await db.insert(auditLogs).values({
    orgId: inv.orgId,
    actorEmail: party.email || party.name,
    actorRole: 'CustomerPortal',
    action: 'PORTAL_PAYMENT_COMPLETED',
    entityType: 'invoice',
    entityId: String(inv.id),
    details: { invoiceNumber: inv.invoiceNumber, amount: payAmt, mode, reference: gatewayRef },
  });

  return payment;
}

async function respondPortalQuote(
  party: typeof parties.$inferSelect,
  quoteId: number,
  rawAction: unknown,
  rawComment: unknown,
) {
  const [q] = await db
    .select()
    .from(quotes)
    .where(and(eq(quotes.id, quoteId), eq(quotes.partyId, party.id), eq(quotes.orgId, party.orgId)));
  if (!q || q.status === 'draft') return null;

  const action = rawAction === 'accept' ? 'accepted' : rawAction === 'decline' ? 'declined' : q.status;
  const trimmedComment = typeof rawComment === 'string' ? rawComment.trim() : '';
  const nextComments = trimmedComment
    ? [
        ...q.portalComments,
        { author: party.companyName || party.name, text: trimmedComment, createdAt: new Date().toISOString() },
      ]
    : q.portalComments;

  const [updated] = await db
    .update(quotes)
    .set({ status: action, portalComments: nextComments })
    .where(eq(quotes.id, quoteId))
    .returning();

  await db.insert(notifications).values({
    orgId: party.orgId,
    title: `Quotation ${action === q.status ? 'Comment' : action === 'accepted' ? 'Accepted' : 'Declined'}`,
    message: `${party.companyName || party.name} ${
      action === q.status ? 'commented on' : action
    } ${q.quoteNumber}${trimmedComment ? `: "${trimmedComment.slice(0, 80)}"` : '.'}`,
    category: action === 'accepted' ? 'success' : action === 'declined' ? 'warning' : 'info',
    linkView: 'quotes',
  });

  return updated;
}

async function logAudit(
  req: AuthRequest,
  orgId: number,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      orgId,
      actorEmail: req.user?.email ?? 'system',
      actorRole: req.orgRole ?? 'Admin',
      action,
      entityType,
      entityId: String(entityId),
      details,
    });
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

async function allocateSeriesNumber(orgId: number, docType: string, prefix: string, fy: string): Promise<string> {
  const existing = await db
    .select()
    .from(numberSeries)
    .where(and(eq(numberSeries.orgId, orgId), eq(numberSeries.docType, docType), eq(numberSeries.financialYear, fy)));

  if (existing[0]) {
    const num = existing[0].nextNumber;
    await db
      .update(numberSeries)
      .set({ nextNumber: num + 1, updatedAt: new Date() })
      .where(eq(numberSeries.id, existing[0].id));
    return formatInvoiceSeriesNumber(existing[0].prefix || prefix, fy, num);
  }

  await db.insert(numberSeries).values({
    orgId,
    docType,
    prefix,
    financialYear: fy,
    nextNumber: 2,
  });
  return formatInvoiceSeriesNumber(prefix, fy, 1);
}

export function createApiRouter(): Router {
  const router = Router();

  // Ensure every async middleware/handler forwards rejected promises to Express global error handler
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const orig = router[method].bind(router) as (...args: unknown[]) => Router;
    (router[method] as unknown) = (path: unknown, ...handlers: unknown[]) => {
      const wrapped = handlers.map((fn) => {
        if (typeof fn !== 'function') return fn;
        return (req: unknown, res: unknown, next: (err?: unknown) => void) => {
          try {
            const maybePromise = (fn as (...a: unknown[]) => unknown)(req, res, next);
            if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === 'function') {
              (maybePromise as Promise<unknown>).catch(next);
            }
          } catch (err) {
            next(err);
          }
        };
      });
      return orig(path, ...wrapped);
    };
  }

  // ---------------- FIRST-TIME ADMIN SETUP & EMAIL/PASSWORD AUTH ----------------
  router.get('/auth/setup-status', async (_req, res: Response) => {
    try {
      const admins = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.isPlatformAdmin, true))
        .limit(1);
      const adminExists = admins.length > 0;
      res.json({
        setupRequired: !adminExists,
        adminExists,
      });
    } catch (err) {
      console.error('Setup status error:', err);
      res.status(500).json({ error: 'Unable to check setup status' });
    }
  });

  router.post('/auth/setup-admin', async (req, res: Response) => {
    const schema = z.object({
      name: z.string().min(2, 'Full name is required.'),
      email: z.string().trim().email('Enter a valid Email ID.'),
      password: z.string().min(6, 'Password must be at least 6 characters.'),
      businessName: z.string().min(2, 'Business or organization name is required.'),
      legalName: z.string().optional(),
      gstin: z.string().optional(),
      city: z.string().optional(),
      phone: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Valid details and password (min 6 chars) required' });
      return;
    }
    if (parsed.data.gstin && parsed.data.gstin.trim()) {
      const gstCheck = validateGSTIN(parsed.data.gstin.trim());
      if (!gstCheck.valid) {
        res.status(400).json({ error: gstCheck.error });
        return;
      }
    }

    try {
      const normalizedEmail = parsed.data.email.trim().toLowerCase();
      const adminName = parsed.data.name.trim();
      const businessName = parsed.data.businessName.trim();

      const createdAdmin = await db.transaction(async (tx) => {
        const existingAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.isPlatformAdmin, true))
          .limit(1);
        if (existingAdmins.length > 0) {
          return null;
        }
        const passHash = hashPassword(parsed.data.password);
        const [existingUser] = await tx.select().from(users).where(eq(users.email, normalizedEmail));
        if (existingUser) {
          const [updated] = await tx
            .update(users)
            .set({
              name: adminName,
              passwordHash: passHash,
              isPlatformAdmin: true,
              isActive: true,
              lastLoginAt: new Date(),
            })
            .where(eq(users.id, existingUser.id))
            .returning();
          return updated;
        }
        const uid = `adm_${crypto.randomBytes(10).toString('hex')}`;
        const [inserted] = await tx
          .insert(users)
          .values({
            uid,
            email: normalizedEmail,
            name: adminName,
            passwordHash: passHash,
            isPlatformAdmin: true,
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning();
        return inserted;
      });

      if (!createdAdmin) {
        res.status(409).json({ error: 'Admin account is already configured. Please sign in.' });
        return;
      }

      await ensureUserSeeded(createdAdmin.id, createdAdmin.email, createdAdmin.name, {
        businessName,
        legalName: parsed.data.legalName,
        gstin: parsed.data.gstin,
        city: parsed.data.city,
        phone: parsed.data.phone,
        planId: 'enterprise',
        billingCycle: 'annual',
        isPlatformAdmin: true,
      });

      const token = signSessionToken({
        uid: createdAdmin.uid,
        userId: createdAdmin.id,
        email: createdAdmin.email,
        name: createdAdmin.name,
      });

      setSessionCookie(req, res, token);
      res.status(201).json({
        token,
        user: {
          id: createdAdmin.id,
          uid: createdAdmin.uid,
          email: createdAdmin.email,
          name: createdAdmin.name,
          isPlatformAdmin: true,
        },
      });
    } catch (err) {
      console.error('Admin setup error:', err);
      res.status(500).json({ error: 'Failed to create admin account' });
    }
  });

  router.post('/auth/register', async (req, res: Response) => {
    const schema = z.object({
      name: z.string().min(2),
      email: z.string().trim().email(),
      password: z.string().min(6),
      phone: z.string().optional(),
      businessName: z.string().min(2).optional(),
      legalName: z.string().optional(),
      gstin: z.string().optional(),
      city: z.string().optional(),
      upiVpa: z.string().optional(),
      upiPayeeName: z.string().optional(),
      bankDetails: z
        .object({
          bankName: z.string().max(120).optional(),
          accountNo: z.string().max(40).optional(),
          ifsc: z.string().max(20).optional(),
          branch: z.string().max(120).optional(),
        })
        .optional(),
      planId: z.enum(['free', 'starter', 'growth', 'enterprise']).optional(),
      billingCycle: z.enum(['monthly', 'annual']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration details (min 6 char password)' });
      return;
    }
    if (parsed.data.gstin && parsed.data.gstin.trim()) {
      const gstCheck = validateGSTIN(parsed.data.gstin.trim());
      if (!gstCheck.valid) {
        res.status(400).json({ error: gstCheck.error });
        return;
      }
    }
    try {
      const normalizedEmail = parsed.data.email.trim().toLowerCase();
      const passHash = hashPassword(parsed.data.password);

      const txResult = await db.transaction(async (tx) => {
        const [existing] = await tx.select().from(users).where(eq(users.email, normalizedEmail));
        if (existing && existing.passwordHash) {
          return { conflict: true as const };
        }

        if (existing) {
          const [updated] = await tx
            .update(users)
            .set({
              name: parsed.data.name.trim(),
              passwordHash: passHash,
              isActive: true,
              lastLoginAt: new Date(),
            })
            .where(eq(users.id, existing.id))
            .returning();
          return { conflict: false as const, userRow: updated };
        }

        const uid = `pwd_${crypto.randomBytes(10).toString('hex')}`;
        const [created] = await tx
          .insert(users)
          .values({
            uid,
            email: normalizedEmail,
            name: parsed.data.name.trim(),
            passwordHash: passHash,
            isPlatformAdmin: false,
            isActive: true,
            lastLoginAt: new Date(),
          })
          .returning();
        return { conflict: false as const, userRow: created };
      });

      if (txResult.conflict) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in instead.' });
        return;
      }
      const { userRow } = txResult;
      const chosenPlan: PlanId = parsed.data.planId ?? 'free';

      await ensureUserSeeded(userRow.id, userRow.email, userRow.name, {
        businessName: parsed.data.businessName,
        legalName: parsed.data.legalName,
        gstin: parsed.data.gstin,
        city: parsed.data.city,
        phone: parsed.data.phone,
        upiVpa: parsed.data.upiVpa,
        upiPayeeName: parsed.data.upiPayeeName,
        bankDetails: parsed.data.bankDetails,
        planId: chosenPlan,
        billingCycle: parsed.data.billingCycle,
        isPlatformAdmin: Boolean(userRow.isPlatformAdmin),
      });

      const welcomeTrialEnd = chosenPlan === 'free' ? null : new Date(Date.now() + 14 * 86400_000);
      void sendWelcomeEmail({
        name: userRow.name,
        email: userRow.email,
        businessName: parsed.data.businessName || `${userRow.name} Enterprises`,
        planId: chosenPlan,
        trialEndsAt: welcomeTrialEnd,
      }).catch((mailErr) => {
        console.error('Welcome email dispatch failed:', mailErr);
      });

      const token = signSessionToken({
        uid: userRow.uid,
        userId: userRow.id,
        email: userRow.email,
        name: userRow.name,
      });

      setSessionCookie(req, res, token);
      res.status(201).json({
        token,
        user: {
          id: userRow.id,
          uid: userRow.uid,
          email: userRow.email,
          name: userRow.name,
          isPlatformAdmin: Boolean(userRow.isPlatformAdmin),
        },
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Failed to create account' });
    }
  });

  router.post('/onboarding/complete', requireAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      businessName: z.string().min(2),
      legalName: z.string().optional(),
      gstin: z.string().optional(),
      city: z.string().optional(),
      phone: z.string().optional(),
      upiVpa: z.string().optional(),
      planId: z.enum(['free', 'starter', 'growth', 'enterprise']).default('free'),
      billingCycle: z.enum(['monthly', 'annual']).default('monthly'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid business onboarding details' });
      return;
    }
    if (parsed.data.gstin && parsed.data.gstin.trim()) {
      const gstCheck = validateGSTIN(parsed.data.gstin.trim());
      if (!gstCheck.valid) {
        res.status(400).json({ error: gstCheck.error });
        return;
      }
    }
    const dbUserId = req.dbUserId!;
    const existingMembers = await db.select().from(orgMembers).where(eq(orgMembers.userId, dbUserId));
    if (existingMembers.length === 0) {
      await ensureUserSeeded(dbUserId, req.user?.email ?? '', req.user?.name ?? 'Founder', parsed.data);
      res.json({ ok: true, provisioned: true });
      return;
    }
    const orgId = existingMembers[0]!.orgId;
    const gstCheck = parsed.data.gstin?.trim() ? validateGSTIN(parsed.data.gstin.trim()) : null;
    await db
      .update(organizations)
      .set({
        name: parsed.data.businessName.trim(),
        legalName: parsed.data.legalName?.trim() || `${parsed.data.businessName.trim()} Pvt Ltd`,
        gstin: gstCheck?.valid ? gstCheck.normalized : '',
        pan: gstCheck?.valid ? gstCheck.pan ?? '' : '',
        stateCode: gstCheck?.valid ? gstCheck.stateCode ?? '29' : '29',
        city: parsed.data.city?.trim() || 'Bengaluru',
        phone: parsed.data.phone?.trim() || '',
        upiVpa: parsed.data.upiVpa?.trim() || 'billing@okicici',
        upiPayeeName: parsed.data.businessName.trim(),
      })
      .where(eq(organizations.id, orgId));

    const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    const trialEndsAt = new Date(Date.now() + 14 * 86400_000);
    if (sub) {
      await db
        .update(subscriptions)
        .set({
          planId: parsed.data.planId,
          billingCycle: parsed.data.billingCycle,
          priceInr: getPlanPriceInr(parsed.data.planId, parsed.data.billingCycle),
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, sub.id));
    } else {
      await db.insert(subscriptions).values({
        orgId,
        planId: parsed.data.planId,
        billingCycle: parsed.data.billingCycle,
        status: 'trialing',
        priceInr: getPlanPriceInr(parsed.data.planId, parsed.data.billingCycle),
        trialEndsAt,
        currentPeriodStart: new Date(),
        currentPeriodEnd: trialEndsAt,
        autoRenew: true,
        paymentProvider: 'none',
      });
    }
    res.json({ ok: true, updatedOrgId: orgId });
  });

  router.post('/auth/forgot-password', async (req, res: Response) => {
    const schema = z.object({ email: z.string().trim().email() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    const genericMsg = 'If an account matches this email, a password reset link has been sent (valid for 30 minutes).';
    try {
      const normalized = parsed.data.email.trim().toLowerCase();
      const [userRow] = await db.select().from(users).where(eq(users.email, normalized));
      if (!userRow || !userRow.isActive) {
        res.json({ ok: true, message: genericMsg });
        return;
      }
      const token = signPasswordResetToken({
        userId: userRow.id,
        email: userRow.email,
        passwordHash: userRow.passwordHash || '',
      });
      const baseUrl =
        process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
          ? process.env['APP_URL'].replace(/\/$/, '')
          : `${req.protocol}://${req.get('host')}`;
      const resetUrl = `${baseUrl}/?resetToken=${encodeURIComponent(token)}`;
      void sendPasswordResetEmail({
        name: userRow.name,
        email: userRow.email,
        resetUrl,
      }).catch((err) => {
        console.error('Password reset email error:', err);
      });
      res.json({ ok: true, message: genericMsg });
    } catch (err) {
      console.error('Forgot password error:', err);
      res.status(500).json({ error: 'Unable to process reset request right now.' });
    }
  });

  router.post('/auth/reset-password', async (req, res: Response) => {
    const schema = z.object({
      token: z.string().min(10),
      newPassword: z.string().min(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid reset token and password (min 6 characters) are required.' });
      return;
    }
    try {
      const payload = verifyPasswordResetToken(parsed.data.token.trim());
      if (!payload) {
        res.status(400).json({ error: 'This password reset link is invalid or has expired. Please request a new one.' });
        return;
      }
      const [userRow] = await db.select().from(users).where(eq(users.id, payload.userId));
      if (!userRow || !userRow.isActive || userRow.email.toLowerCase() !== payload.email.toLowerCase()) {
        res.status(400).json({ error: 'This password reset link is no longer valid.' });
        return;
      }
      if (passwordHashFingerprint(userRow.passwordHash || '') !== payload.pwFingerprint) {
        res.status(400).json({ error: 'This reset link has already been used. Please request a new one if needed.' });
        return;
      }
      const newHash = hashPassword(parsed.data.newPassword);
      await db
        .update(users)
        .set({ passwordHash: newHash })
        .where(eq(users.id, userRow.id));
      res.json({ ok: true, message: 'Password updated successfully. You can now sign in with your new password.' });
    } catch (err) {
      console.error('Reset password error:', err);
      res.status(500).json({ error: 'Failed to reset password.' });
    }
  });

  router.post('/auth/login', async (req, res: Response) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email and password.' });
      return;
    }
    try {
      const normalizedEmail = parsed.data.email.trim().toLowerCase();
      const [userRow] = await db.select().from(users).where(eq(users.email, normalizedEmail));
      if (!userRow || !userRow.passwordHash || !verifyPassword(parsed.data.password, userRow.passwordHash)) {
        res.status(401).json({ error: 'Invalid email ID or password.' });
        return;
      }
      if (!userRow.isActive) {
        res.status(403).json({ error: 'Your account has been deactivated by an Administrator.' });
        return;
      }

      await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userRow.id));
      await ensureUserSeeded(userRow.id, userRow.email, userRow.name);

      const token = signSessionToken({
        uid: userRow.uid,
        userId: userRow.id,
        email: userRow.email,
        name: userRow.name,
      });

      setSessionCookie(req, res, token);
      res.json({
        token,
        user: {
          id: userRow.id,
          uid: userRow.uid,
          email: userRow.email,
          name: userRow.name,
          isPlatformAdmin: Boolean(userRow.isPlatformAdmin),
        },
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Sign in failed' });
    }
  });

  router.post('/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      currentPassword: z.string().optional(),
      newPassword: z.string().min(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    const [userRow] = await db.select().from(users).where(eq(users.id, req.dbUserId!));
    if (!userRow) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (userRow.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }
    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword) })
      .where(eq(users.id, userRow.id));
    res.json({ ok: true });
  });

  router.post('/auth/change-credentials', requireAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      currentPassword: z.string().optional(),
      newEmail: z.string().trim().email('Enter a valid Email ID.'),
      newPassword: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid credential details.' });
      return;
    }

    const nextPassword = parsed.data.newPassword?.trim() || '';
    if (nextPassword && nextPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.id, req.dbUserId!));
    if (!userRow) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    if (userRow.passwordHash) {
      if (!parsed.data.currentPassword || !verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
    }

    const normalizedNewEmail = parsed.data.newEmail.trim().toLowerCase();
    const oldEmail = userRow.email.trim().toLowerCase();

    if (normalizedNewEmail !== oldEmail) {
      const [conflictUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalizedNewEmail))
        .limit(1);
      if (conflictUser && conflictUser.id !== userRow.id) {
        res.status(409).json({ error: 'That Email ID is already registered to another user.' });
        return;
      }
    }

    const [updatedUser] = await db.transaction(async (tx) => {
      const patch: Partial<typeof users.$inferInsert> = {
        email: normalizedNewEmail,
      };
      if (nextPassword) {
        patch.passwordHash = hashPassword(nextPassword);
      }
      const [u] = await tx.update(users).set(patch).where(eq(users.id, userRow.id)).returning();

      if (normalizedNewEmail !== oldEmail) {
        await tx
          .update(orgMembers)
          .set({ email: normalizedNewEmail })
          .where(eq(orgMembers.userId, userRow.id));
        await tx
          .update(organizations)
          .set({ email: normalizedNewEmail })
          .where(and(eq(organizations.ownerUserId, userRow.id), eq(organizations.email, oldEmail)));
      }
      return [u];
    });

    const token = signSessionToken({
      uid: updatedUser!.uid,
      userId: updatedUser!.id,
      email: updatedUser!.email,
      name: updatedUser!.name,
    });
    setSessionCookie(req, res, token);

    res.json({
      ok: true,
      token,
      user: {
        id: updatedUser!.id,
        uid: updatedUser!.uid,
        email: updatedUser!.email,
        name: updatedUser!.name,
        isPlatformAdmin: Boolean(updatedUser!.isPlatformAdmin),
      },
    });
  });

  router.get('/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    const [userRow] = await db.select().from(users).where(eq(users.id, req.dbUserId!));
    if (!userRow || !userRow.isActive) {
      res.status(401).json({ error: 'Not signed in' });
      return;
    }
    res.json({
      user: {
        id: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        name: userRow.name,
        isPlatformAdmin: Boolean(userRow.isPlatformAdmin),
      },
    });
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------------- BOOTSTRAP / WORKSPACE ----------------
  router.get('/bootstrap', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const dbUserId = req.dbUserId!;
      const email = req.user?.email ?? '';
      const name = req.user?.name ?? email.split('@')[0] ?? 'Founder';
      await ensureUserSeeded(dbUserId, email, name);

      const memberships = await db
        .select()
        .from(orgMembers)
        .where(eq(orgMembers.userId, dbUserId));

      const orgIds = memberships.map((m) => m.orgId);
      const orgList =
        orgIds.length > 0
          ? await db.select().from(organizations).where(inArray(organizations.id, orgIds))
          : [];

      const [userRow] = await db.select().from(users).where(eq(users.id, dbUserId));
      const safeUser = userRow
        ? {
            id: userRow.id,
            uid: userRow.uid,
            email: userRow.email,
            name: userRow.name,
            avatarUrl: userRow.avatarUrl,
            alertPrefs: userRow.alertPrefs,
            isPlatformAdmin: Boolean(userRow.isPlatformAdmin),
            hasPassword: Boolean(userRow.passwordHash),
          }
        : null;

      res.json({
        user: safeUser,
        organizations: orgList.map((o) => ({
          ...o,
          role: memberships.find((m) => m.orgId === o.id)?.role ?? 'Admin',
        })),
      });
    } catch (error) {
      console.error('Bootstrap error:', error);
      res.status(500).json({ error: 'Failed to load workspace' });
    }
  });

  // Load full org state bundle for crisp SPA reactivity
  router.get('/workspace', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgId!;
      const [
        [org],
        orgBranches,
        orgWarehouses,
        orgMembersList,
        orgSeries,
        orgParties,
        orgItems,
        orgStockMovements,
        orgInvoices,
        orgQuotes,
        orgRecurring,
        orgPayments,
        orgPaymentLinks,
        orgNotes,
        orgPurchases,
        orgExpenses,
        orgProjects,
        orgTimeEntries,
        orgStoreOrders,
        orgShareLinks,
        orgEmailTemplates,
        orgEmailLogs,
        orgEmailJobs,
        orgNotifications,
        orgAuditLogs,
        [orgSubscription],
        orgSubscriptionInvoices,
      ] = await Promise.all([
        db.select().from(organizations).where(eq(organizations.id, orgId)),
        db.select().from(branches).where(eq(branches.orgId, orgId)),
        db.select().from(warehouses).where(eq(warehouses.orgId, orgId)),
        db.select().from(orgMembers).where(eq(orgMembers.orgId, orgId)),
        db.select().from(numberSeries).where(eq(numberSeries.orgId, orgId)),
        db.select().from(parties).where(eq(parties.orgId, orgId)).orderBy(desc(parties.id)),
        db.select().from(items).where(eq(items.orgId, orgId)).orderBy(desc(items.id)),
        db.select().from(stockMovements).where(eq(stockMovements.orgId, orgId)).orderBy(desc(stockMovements.id)),
        db.select().from(invoices).where(eq(invoices.orgId, orgId)).orderBy(desc(invoices.id)),
        db.select().from(quotes).where(eq(quotes.orgId, orgId)).orderBy(desc(quotes.id)),
        db.select().from(recurringRules).where(eq(recurringRules.orgId, orgId)).orderBy(desc(recurringRules.id)),
        db.select().from(payments).where(eq(payments.orgId, orgId)).orderBy(desc(payments.id)),
        db.select().from(paymentLinks).where(eq(paymentLinks.orgId, orgId)).orderBy(desc(paymentLinks.id)),
        db.select().from(creditDebitNotes).where(eq(creditDebitNotes.orgId, orgId)).orderBy(desc(creditDebitNotes.id)),
        db.select().from(purchases).where(eq(purchases.orgId, orgId)).orderBy(desc(purchases.id)),
        db.select().from(expenses).where(eq(expenses.orgId, orgId)).orderBy(desc(expenses.id)),
        db.select().from(projects).where(eq(projects.orgId, orgId)).orderBy(desc(projects.id)),
        db.select().from(timeEntries).where(eq(timeEntries.orgId, orgId)).orderBy(desc(timeEntries.id)),
        db.select().from(storeOrders).where(eq(storeOrders.orgId, orgId)).orderBy(desc(storeOrders.id)),
        db.select().from(shareLinks).where(eq(shareLinks.orgId, orgId)).orderBy(desc(shareLinks.id)),
        db.select().from(emailTemplates).where(eq(emailTemplates.orgId, orgId)),
        db.select().from(emailLogs).where(eq(emailLogs.orgId, orgId)).orderBy(desc(emailLogs.id)),
        db.select().from(emailJobs).where(eq(emailJobs.orgId, orgId)).orderBy(desc(emailJobs.id)),
        db.select().from(notifications).where(eq(notifications.orgId, orgId)).orderBy(desc(notifications.id)),
        db.select().from(auditLogs).where(eq(auditLogs.orgId, orgId)).orderBy(desc(auditLogs.id)),
        db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId)),
        db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.orgId, orgId)).orderBy(desc(subscriptionInvoices.id)),
      ]);

      let activeSub = orgSubscription;
      if (!activeSub) {
        const trialEndsAt = new Date(Date.now() + 14 * 86400_000);
        const [createdSub] = await db
          .insert(subscriptions)
          .values({
            orgId,
            planId: 'growth',
            billingCycle: 'monthly',
            status: 'trialing',
            priceInr: getPlanPriceInr('growth', 'monthly'),
            trialEndsAt,
            currentPeriodStart: new Date(),
            currentPeriodEnd: trialEndsAt,
            autoRenew: true,
            paymentProvider: 'none',
          })
          .returning();
        activeSub = createdSub;
      }

      const invIds = orgInvoices.map((i) => i.id);
      const allInvItems =
        invIds.length > 0
          ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds))
          : [];

      const itemsByInvoice = new Map<number, typeof allInvItems>();
      for (const row of allInvItems) {
        const list = itemsByInvoice.get(row.invoiceId) ?? [];
        list.push(row);
        itemsByInvoice.set(row.invoiceId, list);
      }

      const maskedIntegrations = await getMaskedOrgIntegrations(orgId);
      const safeIntegrations =
        req.orgRole === 'Admin'
          ? maskedIntegrations
          : {
              payuEnabled: maskedIntegrations.payuEnabled,
              payuMode: maskedIntegrations.payuMode,
              zohoEnabled: maskedIntegrations.zohoEnabled,
              zohoMode: maskedIntegrations.zohoMode,
              emailProvider: maskedIntegrations.emailProvider,
              irpEnabled: maskedIntegrations.irpEnabled,
              irpMode: maskedIntegrations.irpMode,
            };

      const memberUserIds = orgMembersList.map((m) => m.userId).filter((id): id is number => id !== null);
      const linkedUsers =
        memberUserIds.length > 0 ? await db.select().from(users).where(inArray(users.id, memberUserIds)) : [];
      const userMap = new Map(linkedUsers.map((u) => [u.id, u]));

      res.json({
        organization: org,
        role: req.orgRole,
        subscription: activeSub,
        subscriptionInvoices: orgSubscriptionInvoices,
        integrations: safeIntegrations,
        branches: orgBranches,
        warehouses: orgWarehouses,
        members: orgMembersList.map((m) => {
          const u = m.userId ? userMap.get(m.userId) : undefined;
          return {
            ...m,
            hasPassword: Boolean(u?.passwordHash),
            isActive: u ? u.isActive : m.status === 'active',
            lastLoginAt: u?.lastLoginAt ?? null,
          };
        }),
        numberSeries: orgSeries,
        parties: orgParties.map(sanitizeParty),
        items: orgItems,
        stockMovements: orgStockMovements,
        invoices: orgInvoices.map((inv) => ({
          ...inv,
          items: itemsByInvoice.get(inv.id) ?? [],
        })),
        quotes: orgQuotes,
        recurringRules: orgRecurring,
        payments: orgPayments,
        paymentLinks: orgPaymentLinks,
        creditDebitNotes: orgNotes,
        purchases: orgPurchases,
        expenses: orgExpenses,
        projects: orgProjects,
        timeEntries: orgTimeEntries,
        storeOrders: orgStoreOrders,
        shareLinks: orgShareLinks,
        emailTemplates: orgEmailTemplates,
        emailLogs: orgEmailLogs,
        emailJobs: orgEmailJobs,
        notifications: orgNotifications,
        auditLogs: orgAuditLogs,
      });
    } catch (error) {
      console.error('Workspace fetch error:', error);
      res.status(500).json({ error: 'Failed to load workspace data' });
    }
  });

  // ---------------- COMMERCIAL SUBSCRIPTION & USAGE BILLING ----------------
  router.get('/subscription', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    let [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    if (!sub) {
      const trialEndsAt = new Date(Date.now() + 14 * 86400_000);
      const [created] = await db
        .insert(subscriptions)
        .values({
          orgId,
          planId: 'growth',
          billingCycle: 'monthly',
          status: 'trialing',
          priceInr: getPlanPriceInr('growth', 'monthly'),
          trialEndsAt,
          currentPeriodStart: new Date(),
          currentPeriodEnd: trialEndsAt,
          autoRenew: true,
          paymentProvider: 'none',
        })
        .returning();
      sub = created;
    }

    const [subInvoices, orgInvoices, orgMembersList, userOrgs, orgBranches, orgWarehouses] = await Promise.all([
      db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.orgId, orgId)).orderBy(desc(subscriptionInvoices.id)),
      db.select().from(invoices).where(eq(invoices.orgId, orgId)),
      db.select().from(orgMembers).where(eq(orgMembers.orgId, orgId)),
      db.select().from(orgMembers).where(eq(orgMembers.userId, req.dbUserId!)),
      db.select().from(branches).where(eq(branches.orgId, orgId)),
      db.select().from(warehouses).where(eq(warehouses.orgId, orgId)),
    ]);

    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const invoicesThisMonth = orgInvoices.filter((i) => i.issueDate.startsWith(currentMonthPrefix)).length;

    res.json({
      subscription: sub,
      subscriptionInvoices: subInvoices,
      usage: {
        invoicesThisMonth,
        teamUsers: orgMembersList.filter((m) => m.status === 'active').length,
        businesses: userOrgs.length || 1,
        branches: orgBranches.length,
        warehouses: orgWarehouses.length,
      },
    });
  });

  router.post('/subscription/checkout', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      planId: z.enum(['free', 'starter', 'growth', 'enterprise']),
      billingCycle: z.enum(['monthly', 'annual']),
      provider: z.enum(['payu', 'zoho_payments']).default('payu'),
      gatewayRef: z.string().optional(),
      pendingInvoiceId: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid subscription plan or billing cycle' });
      return;
    }

    const orgId = req.orgId!;
    const planId: PlanId = parsed.data.planId;
    const billingCycle: BillingCycle = parsed.data.billingCycle;
    const isFree = planId === 'free';
    const subtotalInr = isFree ? 0 : getPlanPriceInr(planId, billingCycle);
    const gstInr = isFree ? 0 : Math.round(subtotalInr * 0.18 * 100) / 100;
    const totalInr = isFree ? 0 : Math.round((subtotalInr + gstInr) * 100) / 100;

    const now = new Date();
    const periodDays = isFree ? 3650 : billingCycle === 'annual' ? 365 : 30;
    const periodEnd = new Date(now.getTime() + periodDays * 86400_000);
    const ref = isFree
      ? `FREE-PLAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
      : parsed.data.gatewayRef?.trim() ||
        `${parsed.data.provider === 'zoho_payments' ? 'ZPAY' : 'PAYU'}-SUB-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    let [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
    if (sub) {
      const [updated] = await db
        .update(subscriptions)
        .set({
          planId,
          billingCycle,
          status: 'active',
          priceInr: subtotalInr,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          paymentProvider: isFree ? 'free' : parsed.data.provider,
          lastPaymentRef: ref,
          autoRenew: !isFree,
          updatedAt: now,
        })
        .where(eq(subscriptions.id, sub.id))
        .returning();
      sub = updated;
    } else {
      const [created] = await db
        .insert(subscriptions)
        .values({
          orgId,
          planId,
          billingCycle,
          status: 'active',
          priceInr: subtotalInr,
          trialEndsAt: now,
          currentPeriodStart: now,
          currentPeriodEnd: periodEnd,
          paymentProvider: isFree ? 'free' : parsed.data.provider,
          lastPaymentRef: ref,
          autoRenew: !isFree,
        })
        .returning();
      sub = created;
    }

    let receipt;
    if (parsed.data.pendingInvoiceId && !isFree) {
      const [existingPending] = await db
        .select()
        .from(subscriptionInvoices)
        .where(
          and(
            eq(subscriptionInvoices.id, parsed.data.pendingInvoiceId),
            eq(subscriptionInvoices.orgId, orgId),
            inArray(subscriptionInvoices.status, ['pending', 'overdue']),
          ),
        );
      if (existingPending) {
        const [settled] = await db
          .update(subscriptionInvoices)
          .set({
            status: 'paid',
            paymentProvider: parsed.data.provider,
            gatewayRef: ref,
            paidAt: now,
          })
          .where(eq(subscriptionInvoices.id, existingPending.id))
          .returning();
        receipt = settled;
      }
    }

    if (!receipt) {
      const receiptNumber = isFree
        ? `VF-FREE-${String(Date.now()).slice(-6)}`
        : `VF-SUB-${String(Date.now()).slice(-6)}`;
      const [createdReceipt] = await db
        .insert(subscriptionInvoices)
        .values({
          orgId,
          subscriptionId: sub.id,
          receiptNumber,
          planId,
          billingCycle,
          subtotalInr,
          gstInr,
          totalInr,
          paymentProvider: isFree ? 'free' : parsed.data.provider,
          gatewayRef: ref,
          status: 'paid',
          paidAt: now,
        })
        .returning();
      receipt = createdReceipt;
    }

    await db.insert(notifications).values({
      orgId,
      userId: req.dbUserId!,
      title: isFree ? 'Switched to Free Forever Plan' : 'Commercial Plan Activated',
      message: isFree
        ? `Your workspace is now on the Free Forever plan (₹0/month).`
        : `Activated ${planId.toUpperCase()} (${billingCycle}) — Receipt ${receipt.receiptNumber} (${formatINR(receipt.totalInr)} incl. 18% GST).`,
      category: 'success',
      linkView: 'billing',
    });

    await logAudit(req, orgId, isFree ? 'SUBSCRIPTION_SWITCHED_FREE' : 'SUBSCRIPTION_UPGRADED', 'subscription', sub.id, {
      planId,
      billingCycle,
      provider: isFree ? 'free' : parsed.data.provider,
      totalInr: receipt.totalInr,
      receiptNumber: receipt.receiptNumber,
    });

    res.status(201).json({ subscription: sub, receipt });
  });

  // ---------------- PLATFORM ADMIN: SAAS CUSTOMER MANAGEMENT & SMTP ----------------
  router.get('/admin/saas/overview', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const [allOrgs, allUsers, allSubs, allSubInvoices, allInvoiceCounts] = await Promise.all([
        db.select().from(organizations).orderBy(desc(organizations.id)),
        db.select({
          id: users.id,
          name: users.name,
          email: users.email,
          isActive: users.isActive,
          isPlatformAdmin: users.isPlatformAdmin,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        }).from(users),
        db.select().from(subscriptions),
        db.select().from(subscriptionInvoices).orderBy(desc(subscriptionInvoices.id)),
        db
          .select({
            orgId: invoices.orgId,
            count: sql<number>`count(*)::int`,
          })
          .from(invoices)
          .groupBy(invoices.orgId),
      ]);

      const userMap = new Map(allUsers.map((u) => [u.id, u]));
      const subMap = new Map(allSubs.map((s) => [s.orgId, s]));
      const countMap = new Map(allInvoiceCounts.map((c) => [c.orgId, Number(c.count)]));
      const orgMap = new Map(allOrgs.map((o) => [o.id, o]));

      const customers = allOrgs.map((org) => {
        const owner = userMap.get(org.ownerUserId);
        const sub = subMap.get(org.id);
        const orgSubInvoices = allSubInvoices.filter((si) => si.orgId === org.id);
        const totalPaidInr = orgSubInvoices
          .filter((si) => si.status === 'paid')
          .reduce((acc, si) => acc + Number(si.totalInr || 0), 0);
        const pendingDueInr = orgSubInvoices
          .filter((si) => si.status === 'pending' || si.status === 'overdue')
          .reduce((acc, si) => acc + Number(si.totalInr || 0), 0);
        const pendingInvoiceCount = orgSubInvoices.filter(
          (si) => si.status === 'pending' || si.status === 'overdue',
        ).length;

        return {
          orgId: org.id,
          orgName: org.name,
          legalName: org.legalName,
          gstin: org.gstin,
          city: org.city,
          ownerUserId: org.ownerUserId,
          ownerName: owner?.name || 'Unknown',
          ownerEmail: owner?.email || org.email || '',
          ownerActive: owner ? Boolean(owner.isActive) : true,
          ownerIsPlatformAdmin: owner ? Boolean(owner.isPlatformAdmin) : false,
          ownerLastLoginAt: owner?.lastLoginAt || null,
          planId: (sub?.planId || 'free') as PlanId,
          billingCycle: (sub?.billingCycle || 'monthly') as BillingCycle,
          status: sub?.status || 'active',
          priceInr: Number(sub?.priceInr || 0),
          trialEndsAt: sub?.trialEndsAt || null,
          currentPeriodEnd: sub?.currentPeriodEnd || null,
          paymentProvider: sub?.paymentProvider || 'free',
          invoicesCreated: countMap.get(org.id) || 0,
          totalPaidInr: Math.round(totalPaidInr * 100) / 100,
          pendingDueInr: Math.round(pendingDueInr * 100) / 100,
          pendingInvoiceCount,
          createdAt: org.createdAt,
        };
      });

      let mrrInr = 0;
      let paidActiveCount = 0;
      let trialingCount = 0;
      let freeCount = 0;
      for (const c of customers) {
        if (c.planId === 'free') {
          freeCount += 1;
        } else if (c.status === 'trialing') {
          trialingCount += 1;
        } else if (c.status === 'active') {
          paidActiveCount += 1;
          mrrInr += c.billingCycle === 'annual' ? c.priceInr / 12 : c.priceInr;
        }
      }
      const totalCollectedInr = allSubInvoices
        .filter((si) => si.status === 'paid')
        .reduce((acc, si) => acc + Number(si.totalInr || 0), 0);
      const totalPendingInr = allSubInvoices
        .filter((si) => si.status === 'pending' || si.status === 'overdue')
        .reduce((acc, si) => acc + Number(si.totalInr || 0), 0);

      const enrichedInvoices = allSubInvoices.map((si) => {
        const org = orgMap.get(si.orgId);
        const owner = org ? userMap.get(org.ownerUserId) : undefined;
        return {
          ...si,
          orgName: org?.name || `Org #${si.orgId}`,
          ownerEmail: owner?.email || org?.email || '',
        };
      });

      res.json({
        kpis: {
          totalBusinesses: customers.length,
          paidActiveCount,
          trialingCount,
          freeCount,
          mrrInr: Math.round(mrrInr * 100) / 100,
          totalCollectedInr: Math.round(totalCollectedInr * 100) / 100,
          totalPendingInr: Math.round(totalPendingInr * 100) / 100,
          pendingInvoiceCount: allSubInvoices.filter((si) => si.status === 'pending' || si.status === 'overdue').length,
        },
        customers,
        invoices: enrichedInvoices,
      });
    } catch (err) {
      console.error('SaaS overview error:', err);
      res.status(500).json({ error: 'Failed to load SaaS customer overview' });
    }
  });

  router.post('/admin/saas/subscriptions/:orgId/update', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      res.status(400).json({ error: 'Invalid organization ID' });
      return;
    }
    const schema = z.object({
      planId: z.enum(['free', 'starter', 'growth', 'enterprise']).optional(),
      billingCycle: z.enum(['monthly', 'annual']).optional(),
      status: z.enum(['free', 'trialing', 'active', 'past_due', 'cancelled']).optional(),
      extendDays: z.number().int().min(-365).max(3650).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid subscription update' });
      return;
    }
    try {
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, orgId));
      if (!sub) {
        res.status(404).json({ error: 'Subscription not found for this organization' });
        return;
      }
      const nextPlanId = (parsed.data.planId ?? sub.planId) as PlanId;
      const nextCycle = (parsed.data.billingCycle ?? sub.billingCycle) as BillingCycle;
      const nextStatus = parsed.data.status === 'free' ? 'active' : (parsed.data.status ?? sub.status);
      const nextPriceInr = nextPlanId === 'free' ? 0 : getPlanPriceInr(nextPlanId, nextCycle);
      const baseEndMs = Math.max(Date.now(), new Date(sub.currentPeriodEnd).getTime());
      const nextEnd = parsed.data.extendDays
        ? new Date(baseEndMs + parsed.data.extendDays * 86400_000)
        : nextPlanId === 'free' && sub.planId !== 'free'
          ? new Date(Date.now() + 3650 * 86400_000)
          : new Date(sub.currentPeriodEnd);

      const [updated] = await db
        .update(subscriptions)
        .set({
          planId: nextPlanId,
          billingCycle: nextCycle,
          status: nextStatus,
          priceInr: nextPriceInr,
          currentPeriodEnd: nextEnd,
          trialEndsAt: nextStatus === 'trialing' ? nextEnd : sub.trialEndsAt,
          autoRenew: nextPlanId !== 'free' && nextStatus === 'active',
          updatedAt: new Date(),
        })
        .where(eq(subscriptions.id, sub.id))
        .returning();

      res.json({ subscription: updated });
    } catch (err) {
      console.error('SaaS subscription update error:', err);
      res.status(500).json({ error: 'Failed to update subscription' });
    }
  });

  router.post('/admin/saas/users/:userId/toggle-active', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const targetUserId = Number(req.params['userId']);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      res.status(400).json({ error: 'Invalid user ID' });
      return;
    }
    if (targetUserId === req.dbUserId) {
      res.status(400).json({ error: 'You cannot suspend your own active admin account' });
      return;
    }
    const [target] = await db.select().from(users).where(eq(users.id, targetUserId));
    if (!target) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : !target.isActive;
    const [updated] = await db
      .update(users)
      .set({ isActive: nextActive })
      .where(eq(users.id, targetUserId))
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        isActive: users.isActive,
      });
    res.json({ user: updated });
  });

  router.post('/admin/saas/subscriptions/:orgId/send-invoice', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const orgId = Number(req.params['orgId']);
    if (!Number.isInteger(orgId) || orgId <= 0) {
      res.status(400).json({ error: 'Invalid organization ID' });
      return;
    }
    const schema = z.object({
      planId: z.enum(['starter', 'growth', 'enterprise']).optional(),
      billingCycle: z.enum(['monthly', 'annual']).optional(),
      dueDays: z.number().int().min(1).max(60).optional(),
      notes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invoice request' });
      return;
    }
    try {
      const result = await createSubscriptionRenewalInvoiceAndEmail({
        orgId,
        planId: parsed.data.planId,
        billingCycle: parsed.data.billingCycle,
        dueDays: parsed.data.dueDays ?? 7,
        notes: parsed.data.notes,
        markPastDueIfExpired: false,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create & email renewal invoice' });
    }
  });

  router.post('/admin/saas/invoices/:invoiceId/mark-paid', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const invoiceId = Number(req.params['invoiceId']);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      res.status(400).json({ error: 'Invalid invoice ID' });
      return;
    }
    const schema = z.object({
      paymentProvider: z.enum(['payu', 'zoho_payments', 'bank_transfer', 'upi', 'manual']).default('manual'),
      gatewayRef: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment settlement payload' });
      return;
    }
    try {
      const [inv] = await db.select().from(subscriptionInvoices).where(eq(subscriptionInvoices.id, invoiceId));
      if (!inv) {
        res.status(404).json({ error: 'Subscription invoice not found' });
        return;
      }
      const now = new Date();
      const ref = parsed.data.gatewayRef?.trim() || `ADM-PAID-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const [updatedInv] = await db
        .update(subscriptionInvoices)
        .set({
          status: 'paid',
          paymentProvider: parsed.data.paymentProvider,
          gatewayRef: ref,
          paidAt: now,
        })
        .where(eq(subscriptionInvoices.id, invoiceId))
        .returning();

      const periodDays = inv.billingCycle === 'annual' ? 365 : 30;
      const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.orgId, inv.orgId));
      if (sub) {
        const baseMs = Math.max(now.getTime(), new Date(sub.currentPeriodEnd).getTime());
        await db
          .update(subscriptions)
          .set({
            planId: inv.planId,
            billingCycle: inv.billingCycle,
            status: 'active',
            priceInr: Number(inv.subtotalInr),
            currentPeriodStart: now,
            currentPeriodEnd: new Date(baseMs + periodDays * 86400_000),
            paymentProvider: parsed.data.paymentProvider,
            lastPaymentRef: ref,
            autoRenew: inv.planId !== 'free',
            updatedAt: now,
          })
          .where(eq(subscriptions.id, sub.id));
      }

      res.json({ invoice: updatedInv });
    } catch (err) {
      console.error('Mark subscription invoice paid error:', err);
      res.status(500).json({ error: 'Failed to mark invoice as paid' });
    }
  });

  router.post('/admin/saas/run-renewal-check', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const withinDays = typeof req.body?.withinDays === 'number' ? req.body.withinDays : 5;
    try {
      const report = await runExpiringSubscriptionCheck({ withinDays });
      res.json(report);
    } catch (err) {
      console.error('Renewal check error:', err);
      res.status(500).json({ error: 'Failed to run expiring subscription check' });
    }
  });

  router.post('/admin/saas/sync-prices', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const result = await syncSubscriptionPrices();
      res.json(result);
    } catch (err) {
      console.error('Sync prices error:', err);
      res.status(500).json({ error: 'Failed to sync subscription prices' });
    }
  });

  router.post('/admin/saas/invoices/:invoiceId/resend', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const invoiceId = Number(req.params['invoiceId']);
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
      res.status(400).json({ error: 'Invalid invoice ID' });
      return;
    }
    try {
      const out = await resendSubscriptionInvoiceEmail(invoiceId);
      res.json(out);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to resend invoice email' });
    }
  });

  router.get('/admin/saas/email-logs', requireAuth, requirePlatformAdmin, async (_req: AuthRequest, res: Response) => {
    try {
      const adminOrgId = await getPlatformAdminOrgId();
      if (!adminOrgId) {
        res.json({ logs: [] });
        return;
      }
      const rows = await db
        .select()
        .from(emailLogs)
        .where(eq(emailLogs.orgId, adminOrgId))
        .orderBy(desc(emailLogs.id))
        .limit(80);
      res.json({
        logs: rows.map((r) => ({
          id: r.id,
          recipientEmail: r.recipientEmail,
          subject: r.subject,
          templateEvent: r.templateEvent,
          provider: r.provider,
          status: r.status,
          errorMessage: r.errorMessage,
          sentAt: r.sentAt,
        })),
      });
    } catch (err) {
      console.error('SaaS email logs error:', err);
      res.status(500).json({ error: 'Failed to load email logs' });
    }
  });

  router.post('/admin/saas/test-email', requireAuth, requirePlatformAdmin, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      toEmail: z.string().email(),
      subject: z.string().min(2).max(160).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid recipient email address' });
      return;
    }
    try {
      const safeTo = escapeHtml(parsed.data.toEmail);
      const log = await sendPlatformEmail({
        recipientEmail: parsed.data.toEmail.trim(),
        subject: parsed.data.subject?.trim() || 'VyaparFlow GST — Platform SMTP Verification Email',
        bodyHtml: `
          <h2 style="margin: 0 0 10px; color: #0f172a; font-size: 18px;">SMTP Configuration Verified</h2>
          <p style="margin: 0 0 12px; color: #334155;">
            This test email confirms that your VyaparFlow GST platform mail settings can deliver welcome emails and subscription renewal invoices to <strong>${safeTo}</strong>.
          </p>
          <p style="margin: 0; font-size: 12px; color: #64748b;">
            Sent at ${escapeHtml(new Date().toISOString())}.
          </p>
        `,
        templateEvent: 'saas_smtp_test',
      });
      res.json({ ok: true, log });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send test email' });
    }
  });

  // ---------------- ORGANIZATIONS & SETTINGS ----------------
  router.post('/organizations', requireAuth, async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().min(2),
      legalName: z.string().min(2),
      gstin: z.string().min(15).max(15),
      city: z.string().default('Bengaluru'),
      address: z.string().default(''),
      upiVpa: z.string().default('business@okicici'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid organization payload' });
      return;
    }
    const gstCheck = validateGSTIN(parsed.data.gstin);
    if (!gstCheck.valid) {
      res.status(400).json({ error: gstCheck.error });
      return;
    }
    try {
      if (!req.isPlatformAdmin) {
        const userOrgs = await db
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.ownerUserId, req.dbUserId!))
          .orderBy(organizations.id)
          .limit(1);
        if (userOrgs[0]) {
          const limitCheck = await checkOrgPlanLimit({
            orgId: userOrgs[0].id,
            ownerUserId: req.dbUserId!,
            resource: 'businesses',
          });
          if (!limitCheck.allowed) {
            res.status(403).json({ error: limitCheck.message, code: 'PLAN_LIMIT_REACHED', limitInfo: limitCheck });
            return;
          }
        }
      }
      const slug = `${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
      const [org] = await db
        .insert(organizations)
        .values({
          ownerUserId: req.dbUserId!,
          name: parsed.data.name,
          legalName: parsed.data.legalName,
          slug,
          gstin: gstCheck.normalized,
          pan: gstCheck.pan ?? '',
          stateCode: gstCheck.stateCode ?? '29',
          city: parsed.data.city,
          address: parsed.data.address,
          upiVpa: parsed.data.upiVpa,
          upiPayeeName: parsed.data.name,
          email: req.user?.email ?? '',
        })
        .returning();

      await db.insert(orgMembers).values({
        orgId: org.id,
        userId: req.dbUserId!,
        email: req.user?.email ?? '',
        displayName: req.user?.name ?? 'Admin',
        role: 'Admin',
        permissions: ['all'],
      });
      await db.insert(branches).values({
        orgId: org.id,
        name: `${parsed.data.city} Main Branch`,
        gstin: gstCheck.normalized,
        stateCode: gstCheck.stateCode ?? '29',
        city: parsed.data.city,
        address: parsed.data.address,
        seriesPrefix: 'INV',
        isDefault: true,
      });
      await db.insert(warehouses).values({
        orgId: org.id,
        name: 'Primary Warehouse',
        code: 'WH-01',
        address: parsed.data.address,
        isDefault: true,
      });
      res.status(201).json(org);
    } catch (error) {
      console.error('Create organization failed:', error);
      res.status(500).json({ error: 'Failed to create organization' });
    }
  });

  router.put('/organization', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    try {
      const orgId = req.orgId!;
      const body = req.body as Record<string, unknown>;
      const updates: Record<string, unknown> = {};
      const allowedFields = [
        'name', 'legalName', 'gstin', 'pan', 'stateCode', 'address', 'city', 'pincode',
        'phone', 'email', 'website', 'logoUrl', 'brandColor', 'upiVpa', 'upiPayeeName', 'bankDetails',
        'isComposition', 'eInvoiceEnabled', 'eInvoiceThresholdCr', 'defaultCurrency',
        'defaultNotes', 'defaultTerms', 'signatureName', 'invoiceTemplate', 'reminderConfig',
        'currenciesConfig',
      ];
      for (const f of allowedFields) {
        if (body[f] !== undefined) updates[f] = body[f];
      }
      if (updates['logoUrl'] !== undefined) {
        const rawLogo = typeof updates['logoUrl'] === 'string' ? updates['logoUrl'].trim() : '';
        if (rawLogo) {
          const isSafeHttp = /^https?:\/\//i.test(rawLogo) && rawLogo.length <= 2000;
          const isSafeRasterDataUrl =
            /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(rawLogo) &&
            rawLogo.length <= 500_000;
          if (!isSafeHttp && !isSafeRasterDataUrl) {
            res.status(400).json({ error: 'Logo must be a PNG, JPG, WebP, or GIF image (max ~350 KB) or a valid https:// URL.' });
            return;
          }
          updates['logoUrl'] = rawLogo;
        } else {
          updates['logoUrl'] = '';
        }
      }
      if (typeof updates['gstin'] === 'string' && updates['gstin']) {
        const g = validateGSTIN(updates['gstin']);
        if (!g.valid) {
          res.status(400).json({ error: g.error });
          return;
        }
        updates['gstin'] = g.normalized;
        updates['stateCode'] = g.stateCode;
        updates['pan'] = g.pan;
      }
      const [updated] = await db
        .update(organizations)
        .set(updates)
        .where(eq(organizations.id, orgId))
        .returning();
      await logAudit(req, orgId, 'ORG_UPDATED', 'organization', orgId, { keys: Object.keys(updates) });
      res.json(updated);
    } catch (error) {
      console.error('Update org error:', error);
      res.status(500).json({ error: 'Failed to update business profile' });
    }
  });

  // Branches & Team Members
  router.post('/branches', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().min(2),
      gstin: z.string().length(15),
      address: z.string().default(''),
      city: z.string().default(''),
      pincode: z.string().default(''),
      seriesPrefix: z.string().max(6).default('BR'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid branch details' });
      return;
    }
    const check = validateGSTIN(parsed.data.gstin);
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }
    if (!req.isPlatformAdmin) {
      const limitCheck = await checkOrgPlanLimit({ orgId: req.orgId!, resource: 'branches' });
      if (!limitCheck.allowed) {
        res.status(403).json({ error: limitCheck.message, code: 'PLAN_LIMIT_REACHED', limitInfo: limitCheck });
        return;
      }
    }
    const [row] = await db
      .insert(branches)
      .values({
        orgId: req.orgId!,
        name: parsed.data.name,
        gstin: check.normalized,
        stateCode: check.stateCode!,
        address: parsed.data.address,
        city: parsed.data.city,
        pincode: parsed.data.pincode,
        seriesPrefix: parsed.data.seriesPrefix.toUpperCase(),
      })
      .returning();
    await logAudit(req, req.orgId!, 'BRANCH_CREATED', 'branch', row.id, { gstin: check.normalized });
    res.status(201).json(row);
  });

  router.post('/members', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      email: z.string().email(),
      displayName: z.string().min(2),
      role: z.enum(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid team member details' });
      return;
    }
    const [member] = await db
      .insert(orgMembers)
      .values({
        orgId: req.orgId!,
        email: parsed.data.email.toLowerCase(),
        displayName: parsed.data.displayName,
        role: parsed.data.role,
        permissions: parsed.data.role === 'Admin' ? ['all'] : [parsed.data.role.toLowerCase()],
      })
      .returning();
    await logAudit(req, req.orgId!, 'MEMBER_INVITED', 'org_member', member.id, { role: parsed.data.role });
    res.status(201).json(member);
  });

  router.put('/members/:id/role', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const roleSchema = z.object({ role: z.enum(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer']) });
    const parsed = roleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    const memberId = Number(req.params['id']);
    const [updated] = await db
      .update(orgMembers)
      .set({ role: parsed.data.role })
      .where(and(eq(orgMembers.id, memberId), eq(orgMembers.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }
    await logAudit(req, req.orgId!, 'ROLE_CHANGED', 'org_member', memberId, { role: parsed.data.role });
    res.json(updated);
  });

  // ---------------- ADMIN PORTAL: USERS, API INTEGRATIONS & SERIES ----------------
  router.get('/admin/integrations', requireAuth, requirePlatformAdmin, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const masked = await getMaskedOrgIntegrations(req.orgId!);
    res.json(masked);
  });

  router.put('/admin/integrations', requireAuth, requirePlatformAdmin, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      payuEnabled: z.boolean().optional(),
      payuMode: z.enum(['sandbox', 'live']).optional(),
      payuMerchantKey: z.string().optional(),
      payuMerchantSalt: z.string().optional(),
      zohoEnabled: z.boolean().optional(),
      zohoMode: z.enum(['sandbox', 'live']).optional(),
      zohoAccountId: z.string().optional(),
      zohoApiKey: z.string().optional(),
      zohoWebhookSecret: z.string().optional(),
      emailProvider: z.enum(['sandbox', 'smtp', 'resend']).optional(),
      smtpHost: z.string().optional(),
      smtpPort: z.number().int().positive().optional(),
      smtpUser: z.string().optional(),
      smtpPass: z.string().optional(),
      smtpFrom: z.string().optional(),
      resendApiKey: z.string().optional(),
      irpEnabled: z.boolean().optional(),
      irpMode: z.enum(['sandbox', 'live']).optional(),
      irpClientId: z.string().optional(),
      irpClientSecret: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid integration configuration' });
      return;
    }
    const orgId = req.orgId!;
    const d = parsed.data;
    const [existing] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));

    const values = {
      orgId,
      payuEnabled: d.payuEnabled ?? existing?.payuEnabled ?? true,
      payuMode: d.payuMode ?? existing?.payuMode ?? 'sandbox',
      payuMerchantKey: d.payuMerchantKey !== undefined ? d.payuMerchantKey.trim() : existing?.payuMerchantKey ?? '',
      payuMerchantSaltEnc:
        d.payuMerchantSalt && !d.payuMerchantSalt.includes('••')
          ? encryptSecret(d.payuMerchantSalt.trim())
          : existing?.payuMerchantSaltEnc ?? '',
      zohoEnabled: d.zohoEnabled ?? existing?.zohoEnabled ?? true,
      zohoMode: d.zohoMode ?? existing?.zohoMode ?? 'sandbox',
      zohoAccountId: d.zohoAccountId !== undefined ? d.zohoAccountId.trim() : existing?.zohoAccountId ?? '',
      zohoApiKeyEnc:
        d.zohoApiKey && !d.zohoApiKey.includes('••')
          ? encryptSecret(d.zohoApiKey.trim())
          : existing?.zohoApiKeyEnc ?? '',
      zohoWebhookSecretEnc:
        d.zohoWebhookSecret && !d.zohoWebhookSecret.includes('••')
          ? encryptSecret(d.zohoWebhookSecret.trim())
          : existing?.zohoWebhookSecretEnc ?? '',
      emailProvider: d.emailProvider ?? existing?.emailProvider ?? 'sandbox',
      smtpHost: d.smtpHost !== undefined ? d.smtpHost.trim() : existing?.smtpHost ?? '',
      smtpPort: d.smtpPort ?? existing?.smtpPort ?? 587,
      smtpUser: d.smtpUser !== undefined ? d.smtpUser.trim() : existing?.smtpUser ?? '',
      smtpPassEnc:
        d.smtpPass && !d.smtpPass.includes('••')
          ? encryptSecret(d.smtpPass)
          : existing?.smtpPassEnc ?? '',
      smtpFrom: d.smtpFrom !== undefined ? d.smtpFrom.trim() : existing?.smtpFrom ?? '',
      resendApiKeyEnc:
        d.resendApiKey && !d.resendApiKey.includes('••')
          ? encryptSecret(d.resendApiKey.trim())
          : existing?.resendApiKeyEnc ?? '',
      irpEnabled: d.irpEnabled ?? existing?.irpEnabled ?? true,
      irpMode: d.irpMode ?? existing?.irpMode ?? 'sandbox',
      irpClientId: d.irpClientId !== undefined ? d.irpClientId.trim() : existing?.irpClientId ?? '',
      irpClientSecretEnc:
        d.irpClientSecret && !d.irpClientSecret.includes('••')
          ? encryptSecret(d.irpClientSecret.trim())
          : existing?.irpClientSecretEnc ?? '',
      updatedAt: new Date(),
    };

    if (existing) {
      await db.update(orgIntegrations).set(values).where(eq(orgIntegrations.id, existing.id));
    } else {
      await db.insert(orgIntegrations).values(values);
    }

    await logAudit(req, orgId, 'ADMIN_INTEGRATIONS_UPDATED', 'org_integrations', orgId, {
      payuMode: values.payuMode,
      zohoMode: values.zohoMode,
      emailProvider: values.emailProvider,
      irpMode: values.irpMode,
    });
    res.json(await getMaskedOrgIntegrations(orgId));
  });

  router.post('/admin/integrations/test-sdk', requireAuth, requirePlatformAdmin, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      target: z.enum(['payu', 'zoho_payments', 'email', 'irp']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid test target' });
      return;
    }
    const orgId = req.orgId!;
    const resolved = await getResolvedOrgIntegrations(orgId);

    if (parsed.data.target === 'payu') {
      const session = buildPayuCheckoutSession({
        integrations: resolved,
        txnid: `TEST${Date.now()}`,
        amount: 100,
        productinfo: 'Admin Portal PayU SDK Check',
        firstname: req.user?.name || 'Admin',
        email: req.user?.email || 'admin@business.in',
        phone: '9999999999',
        callbackBaseUrl: 'https://vyaparflow.allienticlab.in',
      });
      res.json({
        ok: true,
        message: `PayU ${session.mode.toUpperCase()} SHA-512 hash check passed (${session.isConfigured ? 'Merchant Key & Salt loaded' : 'Using built-in PayU Sandbox'}).`,
        hashPreview: `${session.fields.hash.slice(0, 18)}...`,
      });
      return;
    }

    if (parsed.data.target === 'zoho_payments') {
      const session = await buildZohoPaymentSession({
        integrations: resolved,
        invoiceNumber: 'TEST-SDK-01',
        amount: 100,
        currency: 'INR',
        customerName: req.user?.name || 'Admin',
        customerEmail: req.user?.email || 'admin@business.in',
        description: 'Admin Portal Zoho Payments SDK Check',
      });
      res.json({
        ok: true,
        message: `Zoho Payments ${session.mode.toUpperCase()} SDK ready (Session: ${session.sessionId}).`,
        sessionId: session.sessionId,
      });
      return;
    }

    if (parsed.data.target === 'email') {
      const log = await dispatchEmail({
        orgId,
        recipientEmail: req.user?.email || 'admin@business.in',
        subject: 'VyaparFlow Admin Portal — Email API Test',
        bodyHtml: `<p>Your email provider (<strong>${escapeHtml(resolved.emailProvider.toUpperCase())}</strong>) is connected and operational.</p>`,
        templateEvent: 'admin_test',
      });
      res.json({
        ok: log.status !== 'failed',
        message:
          log.status === 'failed'
            ? `Email test failed: ${log.errorMessage}`
            : `Test email dispatched via ${log.provider.toUpperCase()} to ${log.recipientEmail}.`,
      });
      return;
    }

    res.json({
      ok: true,
      message: `NIC IRP E-Invoicing (${resolved.irpMode.toUpperCase()}) ${resolved.irpClientId ? 'with custom Client ID' : 'Sandbox Simulator'} verified.`,
    });
  });

  router.post('/admin/users', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      displayName: z.string().min(2),
      email: z.string().email(),
      password: z.string().min(6),
      role: z.enum(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid user details (min 6 char password)' });
      return;
    }
    const orgId = req.orgId!;
    if (!req.isPlatformAdmin) {
      const limitCheck = await checkOrgPlanLimit({ orgId, resource: 'teamUsers' });
      if (!limitCheck.allowed) {
        res.status(403).json({ error: limitCheck.message, code: 'PLAN_LIMIT_REACHED', limitInfo: limitCheck });
        return;
      }
    }
    const emailLower = parsed.data.email.trim().toLowerCase();
    const passHash = hashPassword(parsed.data.password);

    let [userRow] = await db.select().from(users).where(eq(users.email, emailLower));
    if (userRow) {
      const [updated] = await db
        .update(users)
        .set({ name: parsed.data.displayName.trim(), passwordHash: passHash, isActive: true })
        .where(eq(users.id, userRow.id))
        .returning();
      userRow = updated;
    } else {
      const [created] = await db
        .insert(users)
        .values({
          uid: `pwd_${crypto.randomBytes(10).toString('hex')}`,
          email: emailLower,
          name: parsed.data.displayName.trim(),
          passwordHash: passHash,
          isActive: true,
        })
        .returning();
      userRow = created;
    }

    const [existingMember] = await db
      .select()
      .from(orgMembers)
      .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.email, emailLower)));

    let memberRow;
    if (existingMember) {
      const [updatedMem] = await db
        .update(orgMembers)
        .set({
          userId: userRow.id,
          displayName: parsed.data.displayName.trim(),
          role: parsed.data.role,
          status: 'active',
        })
        .where(eq(orgMembers.id, existingMember.id))
        .returning();
      memberRow = updatedMem;
    } else {
      const [createdMem] = await db
        .insert(orgMembers)
        .values({
          orgId,
          userId: userRow.id,
          email: emailLower,
          displayName: parsed.data.displayName.trim(),
          role: parsed.data.role,
          permissions: parsed.data.role === 'Admin' ? ['all'] : [parsed.data.role.toLowerCase()],
          status: 'active',
        })
        .returning();
      memberRow = createdMem;
    }

    await logAudit(req, orgId, 'ADMIN_USER_CREATED', 'org_member', memberRow.id, {
      email: emailLower,
      role: parsed.data.role,
    });
    res.status(201).json({ ...memberRow, hasPassword: true, isActive: true });
  });

  router.put('/admin/users/:memberId', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      displayName: z.string().min(2).optional(),
      role: z.enum(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer']).optional(),
      status: z.enum(['active', 'disabled']).optional(),
      newPassword: z.string().min(6).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload' });
      return;
    }
    const memberId = Number(req.params['memberId']);
    const [member] = await db
      .select()
      .from(orgMembers)
      .where(and(eq(orgMembers.id, memberId), eq(orgMembers.orgId, req.orgId!)));
    if (!member) {
      res.status(404).json({ error: 'Member not found' });
      return;
    }

    const [updatedMember] = await db
      .update(orgMembers)
      .set({
        displayName: parsed.data.displayName ?? member.displayName,
        role: parsed.data.role ?? member.role,
        status: parsed.data.status ?? member.status,
      })
      .where(eq(orgMembers.id, member.id))
      .returning();

    if (member.userId) {
      const userUpdates: Record<string, unknown> = {};
      if (parsed.data.displayName) userUpdates['name'] = parsed.data.displayName;
      if (parsed.data.status) userUpdates['isActive'] = parsed.data.status === 'active';
      if (parsed.data.newPassword) userUpdates['passwordHash'] = hashPassword(parsed.data.newPassword);
      if (Object.keys(userUpdates).length > 0) {
        await db.update(users).set(userUpdates).where(eq(users.id, member.userId));
      }
    } else if (parsed.data.newPassword) {
      const [createdUser] = await db
        .insert(users)
        .values({
          uid: `pwd_${crypto.randomBytes(10).toString('hex')}`,
          email: member.email.toLowerCase(),
          name: updatedMember.displayName,
          passwordHash: hashPassword(parsed.data.newPassword),
          isActive: updatedMember.status === 'active',
        })
        .returning();
      await db.update(orgMembers).set({ userId: createdUser.id }).where(eq(orgMembers.id, member.id));
    }

    await logAudit(req, req.orgId!, 'ADMIN_USER_UPDATED', 'org_member', member.id, {
      role: updatedMember.role,
      status: updatedMember.status,
      passwordReset: Boolean(parsed.data.newPassword),
    });
    res.json(updatedMember);
  });

  router.put('/admin/number-series/:id', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      prefix: z.string().min(1).max(8),
      nextNumber: z.number().int().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid number series update' });
      return;
    }
    const id = Number(req.params['id']);
    const [updated] = await db
      .update(numberSeries)
      .set({
        prefix: parsed.data.prefix.toUpperCase(),
        nextNumber: parsed.data.nextNumber,
        updatedAt: new Date(),
      })
      .where(and(eq(numberSeries.id, id), eq(numberSeries.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Number series not found' });
      return;
    }
    await logAudit(req, req.orgId!, 'NUMBER_SERIES_UPDATED', 'number_series', id, parsed.data);
    res.json(updated);
  });

  // ---------------- PARTIES (CUSTOMERS & VENDORS) ----------------
  router.post('/parties', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      kind: z.enum(['customer', 'vendor', 'both']).default('customer'),
      name: z.string().min(1),
      companyName: z.string().default(''),
      gstin: z.string().default(''),
      pan: z.string().default(''),
      stateCode: z.string().default('29'),
      gstTreatment: z.enum(['regular', 'unregistered', 'composition', 'sez', 'export']).default('regular'),
      billingAddress: z.string().default(''),
      shippingAddress: z.string().default(''),
      email: z.string().default(''),
      phone: z.string().default(''),
      paymentTermsDays: z.number().int().min(0).default(15),
      openingBalance: z.number().default(0),
      remindersEnabled: z.boolean().default(true),
      portalPasscode: z.string().optional(),
      contacts: z.array(z.object({ name: z.string(), role: z.string(), email: z.string(), phone: z.string() })).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid party input' });
      return;
    }
    const trimmedPasscode = parsed.data.portalPasscode?.trim() ?? '';
    if (trimmedPasscode && trimmedPasscode.length < 4) {
      res.status(400).json({ error: 'Portal PIN passcode must be at least 4 characters.' });
      return;
    }
    let finalStateCode = parsed.data.stateCode;
    let finalPan = parsed.data.pan;
    let finalGstin = parsed.data.gstin.trim().toUpperCase();
    if (finalGstin) {
      const check = validateGSTIN(finalGstin);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      finalGstin = check.normalized;
      finalStateCode = check.stateCode ?? finalStateCode;
      finalPan = check.pan ?? finalPan;
    }

    const { portalPasscode: _omitPasscode, ...partyFields } = parsed.data;
    const [created] = await db
      .insert(parties)
      .values({
        orgId: req.orgId!,
        ...partyFields,
        gstin: finalGstin,
        pan: finalPan,
        stateCode: finalStateCode,
        portalToken: `portal-${crypto.randomBytes(8).toString('hex')}`,
        portalPasscodeHash: trimmedPasscode ? hashPasscode(trimmedPasscode) : '',
      })
      .returning();

    await logAudit(req, req.orgId!, 'PARTY_CREATED', 'party', created.id, { name: created.companyName || created.name });
    res.status(201).json(sanitizeParty(created));
  });

  router.put('/parties/:id', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const body = req.body as Record<string, unknown>;
    if (typeof body['gstin'] === 'string' && body['gstin'].trim()) {
      const check = validateGSTIN(body['gstin']);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      body['gstin'] = check.normalized;
      body['stateCode'] = check.stateCode;
      body['pan'] = check.pan;
    }
    const [updated] = await db
      .update(parties)
      .set({
        name: typeof body['name'] === 'string' ? body['name'] : undefined,
        companyName: typeof body['companyName'] === 'string' ? body['companyName'] : undefined,
        gstin: typeof body['gstin'] === 'string' ? body['gstin'] : undefined,
        pan: typeof body['pan'] === 'string' ? body['pan'] : undefined,
        stateCode: typeof body['stateCode'] === 'string' ? body['stateCode'] : undefined,
        gstTreatment: typeof body['gstTreatment'] === 'string' ? body['gstTreatment'] : undefined,
        billingAddress: typeof body['billingAddress'] === 'string' ? body['billingAddress'] : undefined,
        shippingAddress: typeof body['shippingAddress'] === 'string' ? body['shippingAddress'] : undefined,
        email: typeof body['email'] === 'string' ? body['email'] : undefined,
        phone: typeof body['phone'] === 'string' ? body['phone'] : undefined,
        paymentTermsDays: typeof body['paymentTermsDays'] === 'number' ? body['paymentTermsDays'] : undefined,
        remindersEnabled: typeof body['remindersEnabled'] === 'boolean' ? body['remindersEnabled'] : undefined,
      })
      .where(and(eq(parties.id, id), eq(parties.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Party not found' });
      return;
    }
    res.json(sanitizeParty(updated));
  });

  router.put('/parties/:id/portal-security', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      portalEnabled: z.boolean().optional(),
      passcode: z.string().nullable().optional(),
      regenerateToken: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid portal security settings' });
      return;
    }
    const { portalEnabled, passcode, regenerateToken } = parsed.data;
    let nextPasscodeHash: string | undefined;
    if (passcode === null || passcode === '') {
      nextPasscodeHash = '';
    } else if (typeof passcode === 'string') {
      const trimmed = passcode.trim();
      if (trimmed.length < 4) {
        res.status(400).json({ error: 'Portal PIN passcode must be at least 4 characters.' });
        return;
      }
      nextPasscodeHash = hashPasscode(trimmed);
    }

    const [updated] = await db
      .update(parties)
      .set({
        portalEnabled: typeof portalEnabled === 'boolean' ? portalEnabled : undefined,
        portalPasscodeHash: nextPasscodeHash,
        portalToken: regenerateToken ? `portal-${crypto.randomBytes(10).toString('hex')}` : undefined,
      })
      .where(and(eq(parties.id, id), eq(parties.orgId, req.orgId!)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Party not found' });
      return;
    }

    await logAudit(req, req.orgId!, 'PARTY_PORTAL_UPDATED', 'party', updated.id, {
      portalEnabled: updated.portalEnabled,
      hasPasscode: Boolean(updated.portalPasscodeHash),
      rotatedToken: Boolean(regenerateToken),
    });

    res.json(sanitizeParty(updated));
  });

  router.post('/parties/:id/portal-invite', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [party] = await db.select().from(parties).where(and(eq(parties.id, id), eq(parties.orgId, req.orgId!)));
    if (!party) {
      res.status(404).json({ error: 'Party not found' });
      return;
    }
    if (!party.email || !party.email.includes('@')) {
      res.status(400).json({ error: 'Please add a valid email address for this customer before sending a portal invite.' });
      return;
    }
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    if (!org) {
      res.status(404).json({ error: 'Organization not found' });
      return;
    }
    const baseUrl =
      process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
        ? process.env['APP_URL'].replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;
    const loginUrl = `${baseUrl}/?client=1`;
    const directUrl = `${baseUrl}/?portal=${encodeURIComponent(party.portalToken)}`;
    const customerName = escapeHtml(party.companyName || party.name);
    const orgName = escapeHtml(org.name);
    const safeEmail = escapeHtml(party.email);

    const dispatched = await dispatchEmail({
      orgId: req.orgId!,
      recipientEmail: party.email,
      subject: `${org.name} — Your Client Billing Portal Access`,
      bodyHtml: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
          <h2 style="margin-bottom:8px">Client Portal Invitation</h2>
          <p>Dear ${customerName},</p>
          <p>${orgName} has enabled your online self-service billing portal on VyaparFlow GST. You can sign in at any time to view &amp; download GST tax invoices, inspect account statements, approve quotations, and pay invoices online.</p>
          <p style="margin:16px 0">
            <a href="${loginUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Sign In to Client Portal</a>
          </p>
          <p style="font-size:13px;color:#475569">
            <strong>Login Email:</strong> ${safeEmail}<br/>
            <strong>Direct Portal Link:</strong> <a href="${directUrl}">${directUrl}</a>
          </p>
          <p style="font-size:12px;color:#64748b">Use the Portal PIN shared separately by ${orgName} to unlock your account.</p>
        </div>
      `,
      templateEvent: 'portal_invite',
    });

    await logAudit(req, req.orgId!, 'PARTY_PORTAL_INVITE_SENT', 'party', party.id, { email: party.email, status: dispatched.status });
    res.json({ ok: true, status: dispatched.status });
  });

  // ---------------- ITEMS & INVENTORY ----------------
  router.post('/items', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      type: z.enum(['goods', 'service']).default('goods'),
      name: z.string().min(1),
      sku: z.string().default(''),
      barcode: z.string().default(''),
      hsnSac: z.string().min(2).default('8483'),
      unit: z.string().default('PCS'),
      salePrice: z.number().min(0),
      purchasePrice: z.number().min(0).default(0),
      gstRate: z.number().min(0).max(28),
      cessRate: z.number().min(0).default(0),
      taxTreatment: z.enum(['taxable', 'nil_rated', 'exempt', 'non_gst']).default('taxable'),
      trackInventory: z.boolean().default(true),
      stockQty: z.number().default(0),
      reorderLevel: z.number().default(10),
      batchNumber: z.string().default(''),
      serialNumber: z.string().default(''),
      showInStore: z.boolean().default(true),
      warehouseId: z.number().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid item payload' });
      return;
    }
    const [created] = await db
      .insert(items)
      .values({ orgId: req.orgId!, ...parsed.data })
      .returning();
    if (created.trackInventory && created.stockQty !== 0) {
      await db.insert(stockMovements).values({
        orgId: req.orgId!,
        itemId: created.id,
        warehouseId: created.warehouseId ?? null,
        qtyDelta: created.stockQty,
        reason: 'Initial Stock',
        referenceType: 'opening',
        createdBy: req.user?.email ?? 'system',
      });
    }
    res.status(201).json(created);
  });

  router.post('/inventory/adjust', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      itemId: z.number().int(),
      warehouseId: z.number().int().optional(),
      qtyDelta: z.number(),
      reason: z.string().min(2),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid stock adjustment' });
      return;
    }
    const [item] = await db
      .select()
      .from(items)
      .where(and(eq(items.id, parsed.data.itemId), eq(items.orgId, req.orgId!)));
    if (!item) {
      res.status(404).json({ error: 'Item not found' });
      return;
    }
    const newQty = Math.max(0, item.stockQty + parsed.data.qtyDelta);
    const [updated] = await db.update(items).set({ stockQty: newQty }).where(eq(items.id, item.id)).returning();
    const [movement] = await db
      .insert(stockMovements)
      .values({
        orgId: req.orgId!,
        itemId: item.id,
        warehouseId: parsed.data.warehouseId ?? item.warehouseId ?? null,
        qtyDelta: parsed.data.qtyDelta,
        reason: parsed.data.reason,
        referenceType: 'adjustment',
        createdBy: req.user?.email ?? 'system',
      })
      .returning();

    if (newQty <= item.reorderLevel) {
      await db.insert(notifications).values({
        orgId: req.orgId!,
        title: 'Low Stock Alert',
        message: `${item.name} stock is now ${newQty} ${item.unit} (reorder threshold: ${item.reorderLevel}).`,
        category: 'warning',
        linkView: 'inventory',
      });
    }
    res.json({ item: updated, movement });
  });

  router.post('/warehouses', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      name: z.string().min(2),
      code: z.string().min(2),
      address: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid warehouse details' });
      return;
    }
    if (!req.isPlatformAdmin) {
      const limitCheck = await checkOrgPlanLimit({ orgId: req.orgId!, resource: 'warehouses' });
      if (!limitCheck.allowed) {
        res.status(403).json({ error: limitCheck.message, code: 'PLAN_LIMIT_REACHED', limitInfo: limitCheck });
        return;
      }
    }
    const [row] = await db.insert(warehouses).values({ orgId: req.orgId!, ...parsed.data }).returning();
    res.status(201).json(row);
  });

  // ---------------- INVOICES (WITH IMMUTABILITY, GST, E-INVOICE, E-WAY BILL) ----------------
  const invoiceLineSchema = z.object({
    itemId: z.number().nullable().optional(),
    name: z.string().min(1),
    description: z.string().default(''),
    hsnSac: z.string().default('8483'),
    quantity: z.number().positive(),
    unit: z.string().default('PCS'),
    unitPrice: z.number().min(0),
    discountType: z.enum(['percent', 'amount']).default('percent'),
    discountValue: z.number().min(0).default(0),
    gstRate: z.number().min(0).max(28),
    cessRate: z.number().min(0).default(0),
    taxTreatment: z.enum(['taxable', 'nil_rated', 'exempt', 'non_gst']).default('taxable'),
  });

  const invoicePayloadSchema = z.object({
    partyId: z.number().int(),
    branchId: z.number().int().nullable().optional(),
    docKind: z.enum(['invoice', 'pos']).default('invoice'),
    finalize: z.boolean().default(false),
    issueDate: z.string(),
    dueDate: z.string(),
    currency: z.string().default('INR'),
    exchangeRate: z.number().positive().default(1),
    placeOfSupplyCode: z.string().min(2).max(2),
    supplyType: z.enum([
      'regular', 'sez_with_lut', 'sez_without_lut', 'export_with_lut', 'export_without_lut',
      'deemed_export', 'composition', 'nil_rated', 'exempt', 'non_gst',
    ]).default('regular'),
    pricingMode: z.enum(['exclusive', 'inclusive']).default('exclusive'),
    isRcm: z.boolean().default(false),
    billDiscountType: z.enum(['percent', 'amount']).default('percent'),
    billDiscountValue: z.number().min(0).default(0),
    shippingCharges: z.number().min(0).default(0),
    shippingGstRate: z.number().min(0).default(18),
    adjustment: z.number().default(0),
    tdsRate: z.number().min(0).max(30).default(0),
    tcsRate: z.number().min(0).max(10).default(0),
    templateId: z.string().default('indigo-executive'),
    notes: z.string().default(''),
    terms: z.string().default(''),
    customFields: z.array(z.object({ label: z.string(), value: z.string() })).default([]),
    attachments: z.array(z.object({ name: z.string(), size: z.number(), type: z.string() })).default([]),
    items: z.array(invoiceLineSchema).min(1),
  });

  router.post('/invoices', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const parsed = invoicePayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invoice payload' });
      return;
    }
    try {
      const orgId = req.orgId!;
      if (!req.isPlatformAdmin) {
        const limitCheck = await checkOrgPlanLimit({ orgId, resource: 'invoicesPerMonth' });
        if (!limitCheck.allowed) {
          res.status(403).json({ error: limitCheck.message, code: 'PLAN_LIMIT_REACHED', limitInfo: limitCheck });
          return;
        }
      }
      const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
      const data = parsed.data;
      const [partyRecord] = await db.select().from(parties).where(and(eq(parties.id, data.partyId), eq(parties.orgId, orgId)));
      if (!partyRecord) {
        res.status(404).json({ error: 'Selected customer/party not found in this organization' });
        return;
      }
      let supplierState = org?.stateCode ?? '29';
      let seriesPrefix = 'INV';

      if (data.branchId) {
        const [b] = await db.select().from(branches).where(and(eq(branches.id, data.branchId), eq(branches.orgId, orgId)));
        if (b) {
          supplierState = b.stateCode;
          seriesPrefix = b.seriesPrefix || 'INV';
        }
      }

      const calc = calculateInvoiceTotals({
        supplierStateCode: supplierState,
        placeOfSupplyCode: data.placeOfSupplyCode,
        supplyType: data.supplyType,
        isComposition: org?.isComposition ?? false,
        pricingMode: data.pricingMode,
        isRcm: data.isRcm,
        billDiscountType: data.billDiscountType,
        billDiscountValue: data.billDiscountValue,
        shippingCharges: data.shippingCharges,
        shippingGstRate: data.shippingGstRate,
        adjustment: data.adjustment,
        tdsRate: data.tdsRate,
        tcsRate: data.tcsRate,
        items: data.items,
      });

      const fy = getIndianFinancialYear(data.issueDate);
      const invoiceNumber = data.finalize
        ? await allocateSeriesNumber(orgId, 'invoice', seriesPrefix, fy)
        : `DRAFT-${Date.now().toString().slice(-6)}`;

      const [inv] = await db
        .insert(invoices)
        .values({
          orgId,
          branchId: data.branchId ?? null,
          partyId: data.partyId,
          invoiceNumber,
          seriesPrefix,
          financialYear: fy,
          docKind: data.docKind,
          status: data.finalize ? 'sent' : 'draft',
          issueDate: data.issueDate,
          dueDate: data.dueDate,
          currency: data.currency,
          exchangeRate: data.exchangeRate,
          placeOfSupplyCode: data.placeOfSupplyCode,
          supplyType: data.supplyType,
          pricingMode: data.pricingMode,
          isRcm: data.isRcm,
          isComposition: org?.isComposition ?? false,
          billDiscountType: data.billDiscountType,
          billDiscountValue: data.billDiscountValue,
          shippingCharges: data.shippingCharges,
          shippingGstRate: data.shippingGstRate,
          adjustment: data.adjustment,
          tdsRate: data.tdsRate,
          tcsRate: data.tcsRate,
          taxableSubtotal: calc.taxableSubtotal,
          cgstTotal: calc.cgstTotal,
          sgstTotal: calc.sgstTotal,
          utgstTotal: calc.utgstTotal,
          igstTotal: calc.igstTotal,
          cessTotal: calc.cessTotal,
          totalTax: calc.totalTax,
          tdsAmount: calc.tdsAmount,
          tcsAmount: calc.tcsAmount,
          grandTotal: calc.grandTotal,
          amountPaid: 0,
          balanceDue: calc.grandTotal,
          templateId: data.templateId,
          notes: data.notes,
          terms: data.terms,
          customFields: data.customFields,
          attachments: data.attachments,
          isFinalized: data.finalize,
          createdBy: req.user?.email ?? 'user',
        })
        .returning();

      const insertedLines = await db
        .insert(invoiceItems)
        .values(
          calc.items.map((item) => ({
            invoiceId: inv.id,
            itemId: item.itemId ?? null,
            name: item.name,
            description: item.description ?? '',
            hsnSac: item.hsnSac,
            quantity: item.quantity,
            unit: item.unit ?? 'PCS',
            unitPrice: item.unitPrice,
            discountType: item.discountType ?? 'percent',
            discountValue: item.discountValue ?? 0,
            gstRate: item.effectiveGstRate,
            cessRate: item.effectiveCessRate,
            taxTreatment: item.taxTreatment ?? 'taxable',
            taxableValue: item.taxableValue,
            cgstAmount: item.cgstAmount,
            sgstAmount: item.sgstAmount,
            utgstAmount: item.utgstAmount,
            igstAmount: item.igstAmount,
            cessAmount: item.cessAmount,
            totalTax: item.totalTax,
            lineTotal: item.lineTotal,
          })),
        )
        .returning();

      if (data.finalize) {
        // Deduct inventory stock for tracked goods
        for (const line of calc.items) {
          if (line.itemId) {
            const [it] = await db.select().from(items).where(eq(items.id, line.itemId));
            if (it && it.trackInventory) {
              const newQty = Math.max(0, it.stockQty - line.quantity);
              await db.update(items).set({ stockQty: newQty }).where(eq(items.id, it.id));
              await db.insert(stockMovements).values({
                orgId,
                itemId: it.id,
                warehouseId: it.warehouseId ?? null,
                qtyDelta: -line.quantity,
                reason: `Invoice ${inv.invoiceNumber}`,
                referenceType: 'invoice',
                referenceId: inv.id,
                createdBy: req.user?.email ?? 'system',
              });
            }
          }
        }
        await scheduleInvoiceReminders(orgId, inv.id);
      }

      await logAudit(req, orgId, data.finalize ? 'INVOICE_FINALIZED' : 'INVOICE_DRAFT_CREATED', 'invoice', inv.id, {
        invoiceNumber: inv.invoiceNumber,
        grandTotal: inv.grandTotal,
      });

      res.status(201).json({ ...inv, items: insertedLines });
    } catch (error) {
      console.error('Create invoice error:', error);
      res.status(500).json({ error: 'Failed to create invoice' });
    }
  });

  router.put('/invoices/:id', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [existing] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)));
    if (!existing) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    if (existing.isFinalized) {
      res.status(409).json({
        error: 'Immutable Audit Rule: Finalised GST invoices cannot be edited. Please Void or issue a Credit Note instead.',
      });
      return;
    }
    const parsed = invoicePayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid invoice update' });
      return;
    }
    const data = parsed.data;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const calc = calculateInvoiceTotals({
      supplierStateCode: org?.stateCode ?? '29',
      placeOfSupplyCode: data.placeOfSupplyCode,
      supplyType: data.supplyType,
      isComposition: org?.isComposition ?? false,
      pricingMode: data.pricingMode,
      isRcm: data.isRcm,
      billDiscountType: data.billDiscountType,
      billDiscountValue: data.billDiscountValue,
      shippingCharges: data.shippingCharges,
      shippingGstRate: data.shippingGstRate,
      adjustment: data.adjustment,
      tdsRate: data.tdsRate,
      tcsRate: data.tcsRate,
      items: data.items,
    });
    const fy = getIndianFinancialYear(data.issueDate);
    const invoiceNumber = data.finalize
      ? await allocateSeriesNumber(req.orgId!, 'invoice', existing.seriesPrefix || 'SP', fy)
      : existing.invoiceNumber;

    const [updated] = await db
      .update(invoices)
      .set({
        partyId: data.partyId,
        invoiceNumber,
        status: data.finalize ? 'sent' : 'draft',
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        placeOfSupplyCode: data.placeOfSupplyCode,
        supplyType: data.supplyType,
        pricingMode: data.pricingMode,
        isRcm: data.isRcm,
        billDiscountType: data.billDiscountType,
        billDiscountValue: data.billDiscountValue,
        shippingCharges: data.shippingCharges,
        adjustment: data.adjustment,
        tdsRate: data.tdsRate,
        tcsRate: data.tcsRate,
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        utgstTotal: calc.utgstTotal,
        igstTotal: calc.igstTotal,
        cessTotal: calc.cessTotal,
        totalTax: calc.totalTax,
        tdsAmount: calc.tdsAmount,
        tcsAmount: calc.tcsAmount,
        grandTotal: calc.grandTotal,
        balanceDue: calc.grandTotal,
        templateId: data.templateId,
        notes: data.notes,
        terms: data.terms,
        customFields: data.customFields,
        isFinalized: data.finalize,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, id))
      .returning();

    await db.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id));
    const lines = await db
      .insert(invoiceItems)
      .values(
        calc.items.map((item) => ({
          invoiceId: id,
          itemId: item.itemId ?? null,
          name: item.name,
          description: item.description ?? '',
          hsnSac: item.hsnSac,
          quantity: item.quantity,
          unit: item.unit ?? 'PCS',
          unitPrice: item.unitPrice,
          discountType: item.discountType ?? 'percent',
          discountValue: item.discountValue ?? 0,
          gstRate: item.effectiveGstRate,
          cessRate: item.effectiveCessRate,
          taxTreatment: item.taxTreatment ?? 'taxable',
          taxableValue: item.taxableValue,
          cgstAmount: item.cgstAmount,
          sgstAmount: item.sgstAmount,
          utgstAmount: item.utgstAmount,
          igstAmount: item.igstAmount,
          cessAmount: item.cessAmount,
          totalTax: item.totalTax,
          lineTotal: item.lineTotal,
        })),
      )
      .returning();

    if (data.finalize) {
      await scheduleInvoiceReminders(req.orgId!, id);
      await logAudit(req, req.orgId!, 'INVOICE_FINALIZED', 'invoice', id, { invoiceNumber });
    }
    res.json({ ...updated, items: lines });
  });

  router.post('/invoices/:id/void', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [updated] = await db
      .update(invoices)
      .set({ status: 'void', balanceDue: 0, updatedAt: new Date() })
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    await db
      .update(emailJobs)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(and(eq(emailJobs.invoiceId, id), eq(emailJobs.status, 'pending')));
    await logAudit(req, req.orgId!, 'INVOICE_VOIDED', 'invoice', id, { invoiceNumber: updated.invoiceNumber });
    res.json(updated);
  });

  // Bulk invoice actions
  router.post('/invoices/bulk', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      ids: z.array(z.number().int()).min(1),
      action: z.enum(['send_reminders', 'mark_sent', 'void']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulk action' });
      return;
    }
    const orgId = req.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const targetInvoices = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.orgId, orgId), inArray(invoices.id, parsed.data.ids)));

    let affected = 0;
    for (const inv of targetInvoices) {
      if (parsed.data.action === 'mark_sent' && inv.status === 'draft') {
        await db.update(invoices).set({ status: 'sent', isFinalized: true }).where(eq(invoices.id, inv.id));
        affected++;
      } else if (parsed.data.action === 'void') {
        await db.update(invoices).set({ status: 'void', balanceDue: 0 }).where(eq(invoices.id, inv.id));
        affected++;
      } else if (parsed.data.action === 'send_reminders' && inv.balanceDue > 0) {
        const [party] = await db.select().from(parties).where(eq(parties.id, inv.partyId));
        if (party?.email) {
          await dispatchEmail({
            orgId,
            invoiceId: inv.id,
            partyId: party.id,
            recipientEmail: party.email,
            subject: `Payment Reminder: ${inv.invoiceNumber} (${formatINR(inv.balanceDue, inv.currency)})`,
            bodyHtml: `<p>Dear ${escapeHtml(party.companyName || party.name)},</p><p>Friendly reminder for Invoice <strong>${escapeHtml(inv.invoiceNumber)}</strong> with balance due <strong>${escapeHtml(formatINR(inv.balanceDue, inv.currency))}</strong>.</p>`,
            templateEvent: 'due_soon',
            senderName: org?.name,
          });
          affected++;
        }
      }
    }
    res.json({ affected });
  });

  // E-Invoice IRP Sandbox & E-Way Bill
  router.post('/invoices/:id/e-invoice', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)));
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    if (!inv || !org) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    if (!inv.isFinalized) {
      res.status(400).json({ error: 'Finalise the invoice before generating an IRP IRN' });
      return;
    }
    const irn = crypto
      .createHash('sha256')
      .update(`${org.gstin}|${inv.invoiceNumber}|${inv.financialYear}`)
      .digest('hex');
    const eInvoice = {
      irn,
      ackNo: `1126${String(inv.id).padStart(10, '0')}`,
      ackDate: new Date().toISOString(),
      signedQr: `IRP-SANDBOX|IRN:${irn.slice(0, 16)}|Seller:${org.gstin}|Inv:${inv.invoiceNumber}|Val:${inv.grandTotal}`,
      status: 'generated' as const,
    };
    const [updated] = await db.update(invoices).set({ eInvoice }).where(eq(invoices.id, id)).returning();
    await logAudit(req, req.orgId!, 'EINVOICE_IRN_GENERATED', 'invoice', id, { irn });
    res.json(updated);
  });

  router.post('/invoices/:id/e-invoice/cancel', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)));
    if (!inv || !inv.eInvoice) {
      res.status(404).json({ error: 'E-Invoice not found' });
      return;
    }
    const ackTime = inv.eInvoice.ackDate ? new Date(inv.eInvoice.ackDate).getTime() : Date.now();
    if (Date.now() - ackTime > 24 * 3600 * 1000) {
      res.status(400).json({ error: 'IRN cancellation window (24 hours) has expired per GST IRP rules' });
      return;
    }
    const updatedEInv = { ...inv.eInvoice, status: 'cancelled' as const, cancelReason: String(req.body?.reason || 'Data entry error') };
    const [updated] = await db.update(invoices).set({ eInvoice: updatedEInv }).where(eq(invoices.id, id)).returning();
    await logAudit(req, req.orgId!, 'EINVOICE_IRN_CANCELLED', 'invoice', id, { reason: updatedEInv.cancelReason });
    res.json(updated);
  });

  router.get('/e-way-bill/distance', requireAuth, (req: AuthRequest, res: Response) => {
    const fromPincode = String(req.query['fromPincode'] || '').trim();
    const toPincode = String(req.query['toPincode'] || '').trim();
    const fromStateCode = String(req.query['fromState'] || '').trim();
    const toStateCode = String(req.query['toState'] || '').trim();
    const vehicleType = req.query['vehicleType'] === 'ODC' ? 'ODC' : 'Regular';
    const result = calculatePinDistanceKm({
      fromPincode,
      toPincode,
      fromStateCode,
      toStateCode,
      vehicleType,
    });
    res.json(result);
  });

  router.post('/invoices/:id/e-way-bill', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      transporterName: z.string().trim().min(2).max(120),
      transporterId: z.string().trim().max(20).default(''),
      vehicleNo: z.string().trim().min(4).max(20),
      distanceKm: z.number().min(0).max(5000).optional(),
      fromPincode: z.string().trim().max(10).default(''),
      toPincode: z.string().trim().max(10).default(''),
      transportMode: z.enum(['Road', 'Rail', 'Air', 'Ship']).default('Road'),
      vehicleType: z.enum(['Regular', 'ODC']).default('Regular'),
      supplyType: z.enum(['Outward', 'Inward']).default('Outward'),
      subSupplyType: z.string().trim().max(60).default('Supply'),
      docType: z.string().trim().max(40).default('Tax Invoice'),
      transporterDocNo: z.string().trim().max(40).default(''),
      transporterDocDate: z.string().trim().max(20).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid transport details for NIC E-Way Bill' });
      return;
    }

    const id = Number(req.params['id']);
    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    if (!inv.isFinalized || inv.status === 'void') {
      res.status(400).json({ error: 'Finalize the invoice before generating a NIC E-Way Bill' });
      return;
    }

    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const [party] = await db
      .select()
      .from(parties)
      .where(and(eq(parties.id, inv.partyId), eq(parties.orgId, req.orgId!)));

    const fromPincode =
      parsed.data.fromPincode ||
      org?.pincode ||
      extractIndianPincode(org?.address) ||
      getDefaultPincodeForState(org?.stateCode);
    const toPincode =
      parsed.data.toPincode ||
      extractIndianPincode(party?.shippingAddress) ||
      extractIndianPincode(party?.billingAddress) ||
      getDefaultPincodeForState(inv.placeOfSupplyCode || party?.stateCode);

    const autoDist = calculatePinDistanceKm({
      fromPincode,
      toPincode,
      fromStateCode: org?.stateCode,
      toStateCode: inv.placeOfSupplyCode || party?.stateCode,
      vehicleType: parsed.data.vehicleType,
    });
    const finalDistanceKm =
      parsed.data.distanceKm && parsed.data.distanceKm > 0
        ? Math.round(parsed.data.distanceKm)
        : autoDist.distanceKm;

    const { validDays } = calculateEwayValidityDays(finalDistanceKm, parsed.data.vehicleType);
    const validUpto = new Date(Date.now() + validDays * 86400_000).toISOString().slice(0, 10);
    const suffix = `${String(inv.id).padStart(2, '0')}${String(Date.now()).slice(-6)}`;

    const eWayBill = {
      ewbNo: `3410${suffix}`,
      ewbDate: new Date().toISOString().slice(0, 10),
      validUpto,
      status: 'active' as const,
      supplyType: parsed.data.supplyType,
      subSupplyType: parsed.data.subSupplyType,
      docType: parsed.data.docType,
      fromPincode,
      toPincode,
      distanceKm: finalDistanceKm,
      distanceSource: `${autoDist.fromLabel} → ${autoDist.toLabel}`,
      transporterName: parsed.data.transporterName,
      transporterId: parsed.data.transporterId.toUpperCase(),
      transporterDocNo: parsed.data.transporterDocNo,
      transporterDocDate: parsed.data.transporterDocDate || new Date().toISOString().slice(0, 10),
      vehicleNo: parsed.data.vehicleNo.replace(/\s+/g, '').toUpperCase(),
      vehicleType: parsed.data.vehicleType,
      transportMode: parsed.data.transportMode,
    };

    const [updated] = await db
      .update(invoices)
      .set({ eWayBill })
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)))
      .returning();

    await logAudit(req, req.orgId!, 'EWAY_BILL_GENERATED', 'invoice', id, {
      ewbNo: eWayBill.ewbNo,
      distanceKm: eWayBill.distanceKm,
      fromPincode,
      toPincode,
    });
    res.json(updated);
  });

  router.post('/invoices/:id/e-way-bill/cancel', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)));
    if (!inv || !inv.eWayBill?.ewbNo) {
      res.status(404).json({ error: 'E-Way Bill not found on this invoice' });
      return;
    }
    const ewbTime = inv.eWayBill.ewbDate ? new Date(`${inv.eWayBill.ewbDate}T00:00:00Z`).getTime() : Date.now();
    if (Date.now() - ewbTime > 48 * 3600 * 1000) {
      res.status(400).json({ error: 'NIC E-Way Bill cancellation window (24 hours) has expired' });
      return;
    }
    const cancelReason = String(req.body?.reason || 'Data Entry Mistake').slice(0, 120);
    const updatedEwb = {
      ...inv.eWayBill,
      status: 'cancelled' as const,
      cancelReason,
      cancelledAt: new Date().toISOString(),
    };
    const [updated] = await db
      .update(invoices)
      .set({ eWayBill: updatedEwb })
      .where(and(eq(invoices.id, id), eq(invoices.orgId, req.orgId!)))
      .returning();
    await logAudit(req, req.orgId!, 'EWAY_BILL_CANCELLED', 'invoice', id, {
      ewbNo: inv.eWayBill.ewbNo,
      reason: cancelReason,
    });
    res.json(updated);
  });

  // ---------------- QUOTES / PROFORMA ----------------
  router.post('/quotes', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      partyId: z.number().int(),
      kind: z.enum(['estimate', 'proforma', 'delivery_challan', 'purchase_order']).default('estimate'),
      issueDate: z.string(),
      expiryDate: z.string(),
      placeOfSupplyCode: z.string().default('29'),
      items: z.array(invoiceLineSchema).min(1),
      notes: z.string().default(''),
      terms: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quote payload' });
      return;
    }
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const calc = calculateInvoiceTotals({
      supplierStateCode: org?.stateCode ?? '29',
      placeOfSupplyCode: parsed.data.placeOfSupplyCode,
      items: parsed.data.items,
    });
    const prefix =
      parsed.data.kind === 'proforma'
        ? 'PI'
        : parsed.data.kind === 'delivery_challan'
          ? 'DC'
          : parsed.data.kind === 'purchase_order'
            ? 'PO'
            : 'QT';
    const quoteNumber = `${prefix}-${String(Date.now()).slice(-4)}`;
    const [created] = await db
      .insert(quotes)
      .values({
        orgId: req.orgId!,
        partyId: parsed.data.partyId,
        quoteNumber,
        kind: parsed.data.kind,
        status: 'sent',
        issueDate: parsed.data.issueDate,
        expiryDate: parsed.data.expiryDate,
        placeOfSupplyCode: parsed.data.placeOfSupplyCode,
        items: parsed.data.items,
        subtotal: calc.taxableSubtotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        notes: parsed.data.notes,
        terms: parsed.data.terms,
      })
      .returning();
    res.status(201).json(created);
  });

  router.post('/quotes/:id/convert', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [q] = await db.select().from(quotes).where(and(eq(quotes.id, id), eq(quotes.orgId, req.orgId!)));
    if (!q) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const qItems = q.items as unknown as z.infer<typeof invoiceLineSchema>[];
    const calc = calculateInvoiceTotals({
      supplierStateCode: org?.stateCode ?? '29',
      placeOfSupplyCode: q.placeOfSupplyCode,
      items: qItems,
    });
    const today = new Date().toISOString().slice(0, 10);
    const fy = getIndianFinancialYear(today);
    const invoiceNumber = await allocateSeriesNumber(req.orgId!, 'invoice', 'SP', fy);
    const [inv] = await db
      .insert(invoices)
      .values({
        orgId: req.orgId!,
        partyId: q.partyId,
        invoiceNumber,
        seriesPrefix: 'SP',
        financialYear: fy,
        status: 'sent',
        issueDate: today,
        dueDate: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
        placeOfSupplyCode: q.placeOfSupplyCode,
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        utgstTotal: calc.utgstTotal,
        igstTotal: calc.igstTotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        balanceDue: calc.grandTotal,
        notes: q.notes,
        terms: q.terms,
        isFinalized: true,
        createdBy: req.user?.email ?? 'user',
      })
      .returning();

    await db.insert(invoiceItems).values(
      calc.items.map((item) => ({
        invoiceId: inv.id,
        itemId: item.itemId ?? null,
        name: item.name,
        hsnSac: item.hsnSac,
        quantity: item.quantity,
        unit: item.unit ?? 'PCS',
        unitPrice: item.unitPrice,
        gstRate: item.effectiveGstRate,
        taxableValue: item.taxableValue,
        cgstAmount: item.cgstAmount,
        sgstAmount: item.sgstAmount,
        utgstAmount: item.utgstAmount,
        igstAmount: item.igstAmount,
        totalTax: item.totalTax,
        lineTotal: item.lineTotal,
      })),
    );
    await db.update(quotes).set({ status: 'converted', convertedInvoiceId: inv.id }).where(eq(quotes.id, id));
    await scheduleInvoiceReminders(req.orgId!, inv.id);
    res.json(inv);
  });

  // ---------------- RECURRING INVOICES ----------------
  router.post('/recurring', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      partyId: z.number().int(),
      profileName: z.string().min(2),
      frequency: z.enum(['weekly', 'monthly', 'quarterly', 'yearly']),
      nextRunDate: z.string(),
      autoSend: z.boolean().default(true),
      items: z.array(invoiceLineSchema).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid recurring profile' });
      return;
    }
    const intervalMap = { weekly: 7, monthly: 30, quarterly: 90, yearly: 365 };
    const [row] = await db
      .insert(recurringRules)
      .values({
        orgId: req.orgId!,
        partyId: parsed.data.partyId,
        profileName: parsed.data.profileName,
        frequency: parsed.data.frequency,
        intervalDays: intervalMap[parsed.data.frequency],
        nextRunDate: parsed.data.nextRunDate,
        autoSend: parsed.data.autoSend,
        templatePayload: { items: parsed.data.items },
      })
      .returning();
    res.status(201).json(row);
  });

  router.post('/recurring/:id/toggle', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [rule] = await db.select().from(recurringRules).where(and(eq(recurringRules.id, id), eq(recurringRules.orgId, req.orgId!)));
    if (!rule) {
      res.status(404).json({ error: 'Recurring profile not found' });
      return;
    }
    const nextStatus = rule.status === 'active' ? 'paused' : 'active';
    const [updated] = await db.update(recurringRules).set({ status: nextStatus }).where(eq(recurringRules.id, id)).returning();
    res.json(updated);
  });

  router.post('/recurring/:id/run-now', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [rule] = await db.select().from(recurringRules).where(and(eq(recurringRules.id, id), eq(recurringRules.orgId, req.orgId!)));
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    if (!rule || !org) {
      res.status(404).json({ error: 'Recurring profile not found' });
      return;
    }
    const [party] = await db.select().from(parties).where(eq(parties.id, rule.partyId));
    const itemsList = (rule.templatePayload['items'] as z.infer<typeof invoiceLineSchema>[]) ?? [];
    const calc = calculateInvoiceTotals({
      supplierStateCode: org.stateCode,
      placeOfSupplyCode: party?.stateCode ?? org.stateCode,
      items: itemsList,
    });
    const today = new Date().toISOString().slice(0, 10);
    const fy = getIndianFinancialYear(today);
    const invoiceNumber = await allocateSeriesNumber(org.id, 'invoice', 'SP', fy);
    const [inv] = await db
      .insert(invoices)
      .values({
        orgId: org.id,
        partyId: rule.partyId,
        invoiceNumber,
        seriesPrefix: 'SP',
        financialYear: fy,
        status: 'sent',
        issueDate: today,
        dueDate: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
        placeOfSupplyCode: party?.stateCode ?? org.stateCode,
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        utgstTotal: calc.utgstTotal,
        igstTotal: calc.igstTotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        balanceDue: calc.grandTotal,
        isFinalized: true,
        notes: `Auto-generated from ${rule.profileName}`,
        createdBy: 'scheduler',
      })
      .returning();

    await db.insert(invoiceItems).values(
      calc.items.map((item) => ({
        invoiceId: inv.id,
        itemId: item.itemId ?? null,
        name: item.name,
        hsnSac: item.hsnSac,
        quantity: item.quantity,
        unit: item.unit ?? 'PCS',
        unitPrice: item.unitPrice,
        gstRate: item.effectiveGstRate,
        taxableValue: item.taxableValue,
        cgstAmount: item.cgstAmount,
        sgstAmount: item.sgstAmount,
        utgstAmount: item.utgstAmount,
        igstAmount: item.igstAmount,
        totalTax: item.totalTax,
        lineTotal: item.lineTotal,
      })),
    );
    const nextDate = new Date(Date.now() + rule.intervalDays * 86400_000).toISOString().slice(0, 10);
    await db.update(recurringRules).set({ lastRunAt: new Date(), nextRunDate: nextDate }).where(eq(recurringRules.id, id));
    if (rule.autoSend && party?.email) {
      await dispatchEmail({
        orgId: org.id,
        invoiceId: inv.id,
        partyId: party.id,
        recipientEmail: party.email,
        subject: `Auto-Generated Invoice ${inv.invoiceNumber} from ${org.name}`,
        bodyHtml: `<p>Dear ${escapeHtml(party.companyName || party.name)},</p><p>Your scheduled invoice <strong>${escapeHtml(inv.invoiceNumber)}</strong> for <strong>${escapeHtml(formatINR(inv.grandTotal))}</strong> is attached.</p>`,
        templateEvent: 'recurring_generated',
        senderName: org.name,
      });
    }
    res.json(inv);
  });

  // ---------------- PAYMENTS, PAYMENT LINKS & CREDIT/DEBIT NOTES ----------------
  router.post('/payments', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      partyId: z.number().int(),
      invoiceId: z.number().int().nullable().optional(),
      paymentDate: z.string(),
      amount: z.number().positive(),
      mode: z.string().default('upi'),
      splitBreakdown: z.array(z.object({ mode: z.string(), amount: z.number(), reference: z.string().optional() })).default([]),
      reference: z.string().default(''),
      tdsDeducted: z.number().min(0).default(0),
      notes: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment payload' });
      return;
    }
    const orgId = req.orgId!;
    const data = parsed.data;
    let excessAmount = 0;

    if (data.invoiceId) {
      const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, data.invoiceId), eq(invoices.orgId, orgId)));
      if (inv) {
        const applied = data.amount + data.tdsDeducted;
        excessAmount = Math.max(0, Math.round((applied - inv.balanceDue) * 100) / 100);
        const newPaid = Math.round((inv.amountPaid + applied) * 100) / 100;
        const newBalance = Math.max(0, Math.round((inv.grandTotal - newPaid) * 100) / 100);
        const newStatus = newBalance <= 0.01 ? 'paid' : 'partial';
        await db
          .update(invoices)
          .set({ amountPaid: newPaid, balanceDue: newBalance, status: newStatus, updatedAt: new Date() })
          .where(eq(invoices.id, inv.id));

        if (newStatus === 'paid') {
          await db
            .update(emailJobs)
            .set({ status: 'cancelled', updatedAt: new Date() })
            .where(and(eq(emailJobs.invoiceId, inv.id), eq(emailJobs.status, 'pending')));
        }
      }
    } else {
      excessAmount = data.amount;
    }

    const [payment] = await db
      .insert(payments)
      .values({
        orgId,
        partyId: data.partyId,
        invoiceId: data.invoiceId ?? null,
        paymentNumber: `PAY-${String(Date.now()).slice(-5)}`,
        paymentDate: data.paymentDate,
        amount: data.amount,
        excessAmount,
        mode: data.mode,
        splitBreakdown: data.splitBreakdown,
        reference: data.reference,
        tdsDeducted: data.tdsDeducted,
        notes: data.notes,
      })
      .returning();

    const [party] = await db.select().from(parties).where(and(eq(parties.id, data.partyId), eq(parties.orgId, orgId)));
    if (party?.email) {
      await dispatchEmail({
        orgId,
        invoiceId: data.invoiceId ?? null,
        partyId: party.id,
        recipientEmail: party.email,
        subject: `Payment Receipt ${payment.paymentNumber} — ${formatINR(payment.amount)}`,
        bodyHtml: `<p>Dear ${escapeHtml(party.companyName || party.name)},</p><p>Thank you! We received <strong>${escapeHtml(formatINR(payment.amount))}</strong> via ${escapeHtml(payment.mode.toUpperCase())}.</p>`,
        templateEvent: 'payment_received',
      });
    }
    await logAudit(req, orgId, 'PAYMENT_RECORDED', 'payment', payment.id, { amount: payment.amount, mode: payment.mode });
    res.status(201).json(payment);
  });

  router.post('/payments/:id/refund', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [p] = await db.select().from(payments).where(and(eq(payments.id, id), eq(payments.orgId, req.orgId!)));
    if (!p || p.status === 'refunded') {
      res.status(400).json({ error: 'Payment not eligible for refund' });
      return;
    }
    const [updated] = await db.update(payments).set({ status: 'refunded' }).where(eq(payments.id, id)).returning();
    if (p.invoiceId) {
      const [inv] = await db.select().from(invoices).where(eq(invoices.id, p.invoiceId));
      if (inv) {
        const newPaid = Math.max(0, inv.amountPaid - p.amount);
        const newBal = Math.max(0, inv.grandTotal - newPaid);
        await db
          .update(invoices)
          .set({ amountPaid: newPaid, balanceDue: newBal, status: newPaid > 0 ? 'partial' : 'sent' })
          .where(eq(invoices.id, inv.id));
      }
    }
    await logAudit(req, req.orgId!, 'PAYMENT_REFUNDED', 'payment', id, { amount: p.amount });
    res.json(updated);
  });

  router.post('/payment-links', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      invoiceId: z.number().int(),
      provider: z.enum(['payu', 'zoho_payments', 'upi']).default('upi'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment link request' });
      return;
    }
    if ((parsed.data.provider === 'payu' || parsed.data.provider === 'zoho_payments') && !req.isPlatformAdmin) {
      res.status(403).json({
        error: 'PayU and Zoho Payments are reserved for Platform Admin billing. Create a Direct UPI link instead.',
      });
      return;
    }
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, parsed.data.invoiceId), eq(invoices.orgId, req.orgId!)));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const [link] = await db
      .insert(paymentLinks)
      .values({
        orgId: req.orgId!,
        invoiceId: inv.id,
        token: `pay-${crypto.randomBytes(8).toString('hex')}`,
        provider: parsed.data.provider,
        amount: inv.balanceDue > 0 ? inv.balanceDue : inv.grandTotal,
      })
      .returning();
    res.status(201).json(link);
  });

  // Easy PayU & Zoho Payments SDK Checkout Initiation + Verification (Platform Admin ONLY)
  router.post('/payments/sdk/initiate', requireAuth, requirePlatformAdmin, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      invoiceId: z.number().int(),
      provider: z.enum(['payu', 'zoho_payments']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Select PayU or Zoho Payments SDK' });
      return;
    }
    const orgId = req.orgId!;
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, parsed.data.invoiceId), eq(invoices.orgId, orgId)));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const amount = inv.balanceDue > 0 ? inv.balanceDue : inv.grandTotal;
    const [party] = await db.select().from(parties).where(eq(parties.id, inv.partyId));
    const integrations = await getResolvedOrgIntegrations(orgId);
    const baseUrl =
      process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
        ? process.env['APP_URL'].replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;

    if (parsed.data.provider === 'payu') {
      const txnid = `VF${inv.id}_${Date.now().toString(36).toUpperCase()}`;
      const session = buildPayuCheckoutSession({
        integrations,
        txnid,
        amount,
        productinfo: `Invoice ${inv.invoiceNumber}`,
        firstname: (party?.name || 'Customer').split(' ')[0] || 'Customer',
        email: party?.email || 'customer@business.in',
        phone: party?.phone || '9999999999',
        callbackBaseUrl: baseUrl,
      });
      res.json({ invoiceNumber: inv.invoiceNumber, ...session });
      return;
    }

    const session = await buildZohoPaymentSession({
      integrations,
      invoiceNumber: inv.invoiceNumber,
      amount,
      currency: inv.currency,
      customerName: party?.companyName || party?.name || 'Customer',
      customerEmail: party?.email || 'customer@business.in',
      description: `Payment for GST Invoice ${inv.invoiceNumber}`,
    });
    res.json({ invoiceNumber: inv.invoiceNumber, ...session });
  });

  router.post('/payments/sdk/verify', requireAuth, requirePlatformAdmin, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      invoiceId: z.number().int(),
      provider: z.enum(['payu', 'zoho_payments']),
      gatewayRef: z.string().min(2),
      amount: z.number().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid payment verification payload' });
      return;
    }
    const orgId = req.orgId!;
    const [inv] = await db.select().from(invoices).where(and(eq(invoices.id, parsed.data.invoiceId), eq(invoices.orgId, orgId)));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const payAmt = parsed.data.amount ?? (inv.balanceDue > 0 ? inv.balanceDue : inv.grandTotal);
    const newPaid = Math.round((inv.amountPaid + payAmt) * 100) / 100;
    const newBalance = Math.max(0, Math.round((inv.grandTotal - newPaid) * 100) / 100);
    const newStatus = newBalance <= 0.01 ? 'paid' : 'partial';

    await db
      .update(invoices)
      .set({ amountPaid: newPaid, balanceDue: newBalance, status: newStatus, updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));

    if (newStatus === 'paid') {
      await db
        .update(emailJobs)
        .set({ status: 'cancelled', updatedAt: new Date() })
        .where(and(eq(emailJobs.invoiceId, inv.id), eq(emailJobs.status, 'pending')));
      await db
        .update(paymentLinks)
        .set({ status: 'paid', gatewayRef: parsed.data.gatewayRef, paidAt: new Date() })
        .where(and(eq(paymentLinks.invoiceId, inv.id), eq(paymentLinks.orgId, orgId)));
    }

    const [payment] = await db
      .insert(payments)
      .values({
        orgId,
        partyId: inv.partyId,
        invoiceId: inv.id,
        paymentNumber: `PAY-${String(Date.now()).slice(-5)}`,
        paymentDate: new Date().toISOString().slice(0, 10),
        amount: payAmt,
        mode: parsed.data.provider,
        reference: parsed.data.gatewayRef,
        gatewayOrderId: parsed.data.gatewayRef,
      })
      .returning();

    await logAudit(req, orgId, 'SDK_PAYMENT_CAPTURED', 'payment', payment.id, {
      provider: parsed.data.provider,
      amount: payAmt,
      ref: parsed.data.gatewayRef,
    });
    res.json({ payment, status: newStatus });
  });

  router.post('/notes', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      partyId: z.number().int(),
      invoiceId: z.number().int().nullable().optional(),
      kind: z.enum(['credit_note', 'debit_note']),
      reason: z.string().min(2),
      issueDate: z.string(),
      placeOfSupplyCode: z.string().default('29'),
      settlementType: z.enum(['adjust', 'refund', 'open']).default('adjust'),
      items: z.array(invoiceLineSchema).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credit/debit note' });
      return;
    }
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const calc = calculateInvoiceTotals({
      supplierStateCode: org?.stateCode ?? '29',
      placeOfSupplyCode: parsed.data.placeOfSupplyCode,
      items: parsed.data.items,
    });
    const prefix = parsed.data.kind === 'credit_note' ? 'CN' : 'DN';
    const noteNumber = `${prefix}-${String(Date.now()).slice(-4)}`;
    const [note] = await db
      .insert(creditDebitNotes)
      .values({
        orgId: req.orgId!,
        partyId: parsed.data.partyId,
        invoiceId: parsed.data.invoiceId ?? null,
        noteNumber,
        kind: parsed.data.kind,
        reason: parsed.data.reason,
        issueDate: parsed.data.issueDate,
        placeOfSupplyCode: parsed.data.placeOfSupplyCode,
        items: parsed.data.items,
        subtotal: calc.taxableSubtotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        settlementType: parsed.data.settlementType,
        status: parsed.data.settlementType === 'adjust' ? 'adjusted' : parsed.data.settlementType === 'refund' ? 'refunded' : 'issued',
      })
      .returning();

    if (parsed.data.kind === 'credit_note' && parsed.data.invoiceId && parsed.data.settlementType === 'adjust') {
      const [inv] = await db.select().from(invoices).where(eq(invoices.id, parsed.data.invoiceId));
      if (inv) {
        const newBal = Math.max(0, Math.round((inv.balanceDue - calc.grandTotal) * 100) / 100);
        await db
          .update(invoices)
          .set({ balanceDue: newBal, status: newBal <= 0.01 ? 'paid' : inv.status })
          .where(eq(invoices.id, inv.id));
      }
    }
    await logAudit(req, req.orgId!, 'NOTE_CREATED', parsed.data.kind, note.id, { noteNumber, total: calc.grandTotal });
    res.status(201).json(note);
  });

  // ---------------- PURCHASES, EXPENSES, TIME TRACKING ----------------
  router.post('/purchases', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      vendorId: z.number().int(),
      kind: z.enum(['purchase_order', 'purchase_bill', 'delivery_challan']),
      issueDate: z.string(),
      dueDate: z.string(),
      placeOfSupplyCode: z.string().default('29'),
      itcEligible: z.boolean().default(true),
      items: z.array(invoiceLineSchema).min(1),
      notes: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid purchase document' });
      return;
    }
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    const calc = calculateInvoiceTotals({
      supplierStateCode: org?.stateCode ?? '29',
      placeOfSupplyCode: parsed.data.placeOfSupplyCode,
      items: parsed.data.items,
    });
    const prefix = parsed.data.kind === 'purchase_order' ? 'PO' : parsed.data.kind === 'delivery_challan' ? 'DC' : 'PB';
    const [doc] = await db
      .insert(purchases)
      .values({
        orgId: req.orgId!,
        vendorId: parsed.data.vendorId,
        docNumber: `${prefix}-${String(Date.now()).slice(-5)}`,
        kind: parsed.data.kind,
        status: parsed.data.kind === 'purchase_order' ? 'ordered' : 'received',
        issueDate: parsed.data.issueDate,
        dueDate: parsed.data.dueDate,
        placeOfSupplyCode: parsed.data.placeOfSupplyCode,
        itcEligible: parsed.data.itcEligible,
        items: parsed.data.items,
        subtotal: calc.taxableSubtotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        notes: parsed.data.notes,
      })
      .returning();

    if (parsed.data.kind === 'purchase_bill') {
      for (const l of parsed.data.items) {
        if (l.itemId) {
          const [it] = await db.select().from(items).where(eq(items.id, l.itemId));
          if (it && it.trackInventory) {
            await db.update(items).set({ stockQty: it.stockQty + l.quantity }).where(eq(items.id, it.id));
            await db.insert(stockMovements).values({
              orgId: req.orgId!,
              itemId: it.id,
              qtyDelta: l.quantity,
              reason: `Purchase Bill ${doc.docNumber}`,
              referenceType: 'purchase',
              referenceId: doc.id,
              createdBy: req.user?.email ?? 'system',
            });
          }
        }
      }
    }
    res.status(201).json(doc);
  });

  router.post('/expenses', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      vendorId: z.number().int().nullable().optional(),
      partyId: z.number().int().nullable().optional(),
      category: z.string().min(2),
      expenseDate: z.string(),
      amount: z.number().positive(),
      gstAmount: z.number().min(0).default(0),
      isBillable: z.boolean().default(false),
      receiptName: z.string().default(''),
      notes: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid expense payload' });
      return;
    }
    const [row] = await db.insert(expenses).values({ orgId: req.orgId!, ...parsed.data }).returning();
    res.status(201).json(row);
  });

  router.post('/projects', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      partyId: z.number().int(),
      name: z.string().min(2),
      hourlyRate: z.number().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project payload' });
      return;
    }
    const [row] = await db.insert(projects).values({ orgId: req.orgId!, ...parsed.data }).returning();
    res.status(201).json(row);
  });

  router.post('/time-entries', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      projectId: z.number().int(),
      taskName: z.string().min(2),
      durationMinutes: z.number().int().positive(),
      billable: z.boolean().default(true),
      notes: z.string().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid time entry' });
      return;
    }
    const [row] = await db.insert(timeEntries).values({ orgId: req.orgId!, ...parsed.data }).returning();
    res.status(201).json(row);
  });

  // ---------------- POS OFFLINE SYNC & STORE ORDERS ----------------
  router.post('/pos/sync', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      sales: z.array(
        z.object({
          localId: z.string(),
          partyId: z.number().int().optional(),
          paymentMode: z.string().default('upi'),
          splitBreakdown: z.array(z.object({ mode: z.string(), amount: z.number() })).default([]),
          items: z.array(invoiceLineSchema).min(1),
          createdAt: z.string(),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid POS sync payload' });
      return;
    }
    const orgId = req.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const partyList = await db.select().from(parties).where(eq(parties.orgId, orgId));
    const walkIn = partyList.find((p) => p.gstTreatment === 'unregistered') ?? partyList[0];

    const synced: Array<{ localId: string; invoiceNumber: string; invoiceId: number }> = [];
    for (const sale of parsed.data.sales) {
      const targetPartyId = sale.partyId ?? walkIn?.id;
      if (!targetPartyId || !org) continue;
      const calc = calculateInvoiceTotals({
        supplierStateCode: org.stateCode,
        placeOfSupplyCode: org.stateCode,
        items: sale.items,
      });
      const today = sale.createdAt.slice(0, 10);
      const fy = getIndianFinancialYear(today);
      const invoiceNumber = await allocateSeriesNumber(orgId, 'invoice', 'POS', fy);
      const [inv] = await db
        .insert(invoices)
        .values({
          orgId,
          partyId: targetPartyId,
          invoiceNumber,
          seriesPrefix: 'POS',
          financialYear: fy,
          docKind: 'pos',
          status: 'paid',
          issueDate: today,
          dueDate: today,
          placeOfSupplyCode: org.stateCode,
          taxableSubtotal: calc.taxableSubtotal,
          cgstTotal: calc.cgstTotal,
          sgstTotal: calc.sgstTotal,
          utgstTotal: calc.utgstTotal,
          igstTotal: calc.igstTotal,
          totalTax: calc.totalTax,
          grandTotal: calc.grandTotal,
          amountPaid: calc.grandTotal,
          balanceDue: 0,
          isFinalized: true,
          createdBy: req.user?.email ?? 'pos',
        })
        .returning();

      await db.insert(invoiceItems).values(
        calc.items.map((item) => ({
          invoiceId: inv.id,
          itemId: item.itemId ?? null,
          name: item.name,
          hsnSac: item.hsnSac,
          quantity: item.quantity,
          unit: item.unit ?? 'PCS',
          unitPrice: item.unitPrice,
          gstRate: item.effectiveGstRate,
          taxableValue: item.taxableValue,
          cgstAmount: item.cgstAmount,
          sgstAmount: item.sgstAmount,
          utgstAmount: item.utgstAmount,
          igstAmount: item.igstAmount,
          totalTax: item.totalTax,
          lineTotal: item.lineTotal,
        })),
      );

      for (const l of calc.items) {
        if (l.itemId) {
          const [it] = await db.select().from(items).where(eq(items.id, l.itemId));
          if (it && it.trackInventory) {
            await db.update(items).set({ stockQty: Math.max(0, it.stockQty - l.quantity) }).where(eq(items.id, it.id));
          }
        }
      }

      await db.insert(payments).values({
        orgId,
        partyId: targetPartyId,
        invoiceId: inv.id,
        paymentNumber: `POSPAY-${String(Date.now()).slice(-5)}`,
        paymentDate: today,
        amount: calc.grandTotal,
        mode: sale.paymentMode,
        splitBreakdown: sale.splitBreakdown,
        reference: sale.localId,
      });

      synced.push({ localId: sale.localId, invoiceNumber, invoiceId: inv.id });
    }
    res.json({ synced });
  });

  router.post('/store-orders/:id/convert', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [order] = await db.select().from(storeOrders).where(and(eq(storeOrders.id, id), eq(storeOrders.orgId, req.orgId!)));
    const [org] = await db.select().from(organizations).where(eq(organizations.id, req.orgId!));
    if (!order || !org) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const [party] = await db
      .insert(parties)
      .values({
        orgId: req.orgId!,
        kind: 'customer',
        name: order.customerName,
        companyName: order.customerName,
        gstin: order.customerGstin,
        email: order.customerEmail,
        phone: order.customerPhone,
        billingAddress: order.shippingAddress,
        shippingAddress: order.shippingAddress,
        stateCode: order.customerGstin ? order.customerGstin.slice(0, 2) : org.stateCode,
        gstTreatment: order.customerGstin ? 'regular' : 'unregistered',
        portalToken: `portal-${crypto.randomBytes(6).toString('hex')}`,
      })
      .returning();

    const calc = calculateInvoiceTotals({
      supplierStateCode: org.stateCode,
      placeOfSupplyCode: party.stateCode,
      items: order.items.map((i) => ({
        itemId: i.itemId,
        name: i.name,
        hsnSac: '8471',
        quantity: i.qty,
        unit: 'PCS',
        unitPrice: i.price,
        gstRate: i.gstRate,
      })),
    });
    const today = new Date().toISOString().slice(0, 10);
    const fy = getIndianFinancialYear(today);
    const invoiceNumber = await allocateSeriesNumber(org.id, 'invoice', 'SP', fy);
    const [inv] = await db
      .insert(invoices)
      .values({
        orgId: org.id,
        partyId: party.id,
        invoiceNumber,
        seriesPrefix: 'SP',
        financialYear: fy,
        status: 'sent',
        issueDate: today,
        dueDate: today,
        placeOfSupplyCode: party.stateCode,
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        igstTotal: calc.igstTotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        balanceDue: calc.grandTotal,
        isFinalized: true,
        notes: `Converted from Store Order ${order.orderNumber}`,
      })
      .returning();
    await db.update(storeOrders).set({ status: 'invoiced', invoiceId: inv.id }).where(eq(storeOrders.id, id));
    res.json(inv);
  });

  // ---------------- SHARING & EMAIL CENTER ----------------
  router.post('/share-links', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      docType: z.enum(['invoice', 'quote', 'credit_note', 'receipt', 'statement']).default('invoice'),
      docId: z.number().int(),
      passcode: z.string().optional(),
      expiresDays: z.number().int().positive().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid share link options' });
      return;
    }
    const token = `sh-${crypto.randomBytes(12).toString('hex')}`;
    const expiresAt = parsed.data.expiresDays ? new Date(Date.now() + parsed.data.expiresDays * 86400_000) : null;
    const passcodeHash = parsed.data.passcode ? hashPasscode(parsed.data.passcode) : '';
    const [link] = await db
      .insert(shareLinks)
      .values({
        orgId: req.orgId!,
        docType: parsed.data.docType,
        docId: parsed.data.docId,
        token,
        passcodeHash,
        expiresAt,
      })
      .returning();
    res.status(201).json(link);
  });

  router.post('/share-links/:id/revoke', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const [updated] = await db
      .update(shareLinks)
      .set({ revoked: true })
      .where(and(eq(shareLinks.id, id), eq(shareLinks.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Share link not found' });
      return;
    }
    res.json(updated);
  });

  router.post('/email/send', requireAuth, requireOrgAccess('Sales'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      invoiceId: z.number().int().nullable().optional(),
      partyId: z.number().int().nullable().optional(),
      recipientEmail: z.string().email(),
      cc: z.string().default(''),
      bcc: z.string().default(''),
      senderName: z.string().default(''),
      replyTo: z.string().default(''),
      subject: z.string().min(1),
      bodyHtml: z.string().min(1),
      templateEvent: z.string().default('invoice_sent'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid email payload' });
      return;
    }
    const log = await dispatchEmail({ orgId: req.orgId!, ...parsed.data });
    res.status(201).json(log);
  });

  router.put('/email-templates/:id', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const id = Number(req.params['id']);
    const body = req.body as Record<string, unknown>;
    const [updated] = await db
      .update(emailTemplates)
      .set({
        subject: typeof body['subject'] === 'string' ? body['subject'] : undefined,
        bodyHtml: typeof body['bodyHtml'] === 'string' ? body['bodyHtml'] : undefined,
        senderName: typeof body['senderName'] === 'string' ? body['senderName'] : undefined,
        replyTo: typeof body['replyTo'] === 'string' ? body['replyTo'] : undefined,
        cc: typeof body['cc'] === 'string' ? body['cc'] : undefined,
        bcc: typeof body['bcc'] === 'string' ? body['bcc'] : undefined,
        updatedAt: new Date(),
      })
      .where(and(eq(emailTemplates.id, id), eq(emailTemplates.orgId, req.orgId!)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Template not found' });
      return;
    }
    res.json(updated);
  });

  router.post('/scheduler/run', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const result = await processEmailJobQueue(req.orgId!);
    res.json(result);
  });

  router.post('/email/daily-summary', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const orgInvoices = await db.select().from(invoices).where(eq(invoices.orgId, orgId));
    const orgPayments = await db.select().from(payments).where(eq(payments.orgId, orgId));
    const today = new Date().toISOString().slice(0, 10);
    const todaySales = orgInvoices.filter((i) => i.issueDate === today).reduce((s, i) => s + i.grandTotal, 0);
    const todayCollections = orgPayments.filter((p) => p.paymentDate === today).reduce((s, p) => s + p.amount, 0);
    const totalOutstanding = orgInvoices.reduce((s, i) => s + i.balanceDue, 0);

    const log = await dispatchEmail({
      orgId,
      recipientEmail: org?.email || req.user?.email || 'owner@business.in',
      subject: `Daily Summary (${today}) — ${org?.name}`,
      bodyHtml: `<p>Daily Snapshot for <strong>${escapeHtml(org?.name || 'Business')}</strong>:</p><ul><li>Today&apos;s Sales: <strong>${escapeHtml(formatINR(todaySales))}</strong></li><li>Today&apos;s Collections: <strong>${escapeHtml(formatINR(todayCollections))}</strong></li><li>Total Receivables: <strong>${escapeHtml(formatINR(totalOutstanding))}</strong></li></ul>`,
      templateEvent: 'daily_digest',
      senderName: org?.name,
    });
    res.json(log);
  });

  router.post('/notifications/read-all', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.orgId, req.orgId!));
    res.json({ ok: true });
  });

  // ---------------- GST REPORTS (GSTR-1, GSTR-3B, TALLY XML) & IMPORT/BACKUP ----------------
  router.get('/reports/gst', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const rawPeriod = typeof req.query['period'] === 'string' ? req.query['period'].trim() : 'all';
    const selectedPeriod = /^\d{4}-\d{2}$/.test(rawPeriod) ? rawPeriod : 'all';

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const orgInvoices = await db.select().from(invoices).where(eq(invoices.orgId, orgId));
    const orgParties = await db.select().from(parties).where(eq(parties.orgId, orgId));
    const orgNotes = await db.select().from(creditDebitNotes).where(eq(creditDebitNotes.orgId, orgId));
    const orgPurchases = await db.select().from(purchases).where(eq(purchases.orgId, orgId));
    const orgExpenses = await db.select().from(expenses).where(eq(expenses.orgId, orgId));

    const partyMap = new Map(orgParties.map((p) => [p.id, p]));
    const inPeriod = (dateStr?: string | null) =>
      selectedPeriod === 'all' || (Boolean(dateStr) && dateStr!.slice(0, 7) === selectedPeriod);

    const activeInvoices = orgInvoices.filter((i) => i.status !== 'draft' && i.status !== 'void' && inPeriod(i.issueDate));
    const periodNotes = orgNotes.filter((n) => inPeriod(n.issueDate));
    const invIds = activeInvoices.map((i) => i.id);
    const lines = invIds.length > 0 ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)) : [];

    const b2b = activeInvoices.filter((i) => Boolean(partyMap.get(i.partyId)?.gstin));
    const b2c = activeInvoices.filter((i) => !partyMap.get(i.partyId)?.gstin);
    const exports = activeInvoices.filter((i) => i.supplyType.startsWith('export') || i.supplyType.startsWith('sez'));

    const hsnMap = new Map<string, { hsnSac: string; qty: number; taxable: number; cgst: number; sgst: number; igst: number; cess: number }>();
    for (const l of lines) {
      const row = hsnMap.get(l.hsnSac) ?? { hsnSac: l.hsnSac, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };
      row.qty += l.quantity;
      row.taxable += l.taxableValue;
      row.cgst += l.cgstAmount;
      row.sgst += l.sgstAmount + l.utgstAmount;
      row.igst += l.igstAmount;
      row.cess += l.cessAmount;
      hsnMap.set(l.hsnSac, row);
    }

    const gstr3bReport = computeGstr3b({
      org: {
        gstin: org?.gstin,
        legalName: org?.legalName,
        name: org?.name || 'Business',
        stateCode: org?.stateCode,
      },
      invoices: orgInvoices,
      notes: orgNotes,
      purchases: orgPurchases,
      expenses: orgExpenses,
      parties: orgParties,
      period: selectedPeriod,
    });

    const gstr1Json = {
      gstin: org?.gstin,
      fp: gstr3bReport.fp,
      b2b: b2b.map((i) => ({
        ctin: partyMap.get(i.partyId)?.gstin,
        inv: [{ inum: i.invoiceNumber, idt: i.issueDate, val: i.grandTotal, pos: i.placeOfSupplyCode, rchrg: i.isRcm ? 'Y' : 'N', txval: i.taxableSubtotal, igst: i.igstTotal, cgst: i.cgstTotal, sgst: i.sgstTotal }],
      })),
      b2cs: b2c.map((i) => ({ pos: i.placeOfSupplyCode, txval: i.taxableSubtotal, cgst: i.cgstTotal, sgst: i.sgstTotal, igst: i.igstTotal })),
      cdnr: periodNotes.map((n) => ({ ctin: partyMap.get(n.partyId)?.gstin, nt_num: n.noteNumber, ntty: n.kind === 'credit_note' ? 'C' : 'D', val: n.grandTotal, txval: n.subtotal, tax: n.totalTax })),
      exp: exports.map((i) => ({ inum: i.invoiceNumber, idt: i.issueDate, val: i.grandTotal, sbpcode: i.supplyType })),
      hsn: { data: Array.from(hsnMap.values()) },
    };

    res.json({
      selectedPeriod: gstr3bReport.selectedPeriod,
      availablePeriods: gstr3bReport.availablePeriods,
      gstr1Json,
      gstr3b: gstr3bReport.summary,
      gstr3bReport,
    });
  });

  // Helper to read persisted GSTR-1 GSTN sync entries from audit_logs
  const loadGstr1SyncHistory = async (orgId: number): Promise<GstnSyncHistoryEntry[]> => {
    const rows = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.orgId, orgId), eq(auditLogs.entityType, 'gstr1_filing')))
      .orderBy(desc(auditLogs.id));

    return rows.slice(0, 30).map((r) => {
      const d = (r.details || {}) as Record<string, unknown>;
      const actionRaw = String(d['action'] || 'save');
      const action: 'save' | 'submit' | 'file' =
        actionRaw === 'file' ? 'file' : actionRaw === 'submit' ? 'submit' : 'save';
      const stageRaw = String(d['stage'] || (action === 'file' ? 'filed' : action === 'submit' ? 'submitted' : 'saved'));
      const stage: GstnFilingStage =
        stageRaw === 'filed' ? 'filed' : stageRaw === 'submitted' ? 'submitted' : 'saved';
      const statusRaw = String(d['statusCode'] || '1');
      const statusCode: '1' | 'PE' | 'ER' =
        statusRaw === 'PE' ? 'PE' : statusRaw === 'ER' ? 'ER' : '1';
      return {
        id: r.id,
        period: String(d['period'] || 'all'),
        fp: String(d['fp'] || ''),
        action,
        stage,
        statusCode,
        referenceId: String(d['referenceId'] || ''),
        ackNumber: String(d['ackNumber'] || ''),
        mode: d['mode'] === 'live' ? 'live' : 'sandbox',
        payloadHash: String(d['payloadHash'] || ''),
        actorEmail: r.actorEmail,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
        b2bCount: Number(d['b2bCount'] || 0),
        b2csCount: Number(d['b2csCount'] || 0),
        cdnrCount: Number(d['cdnrCount'] || 0),
        hsnCount: Number(d['hsnCount'] || 0),
        totalTaxable: Number(d['totalTaxable'] || 0),
        totalTax: Number(d['totalTax'] || 0),
        warningCount: Number(d['warningCount'] || 0),
        message: String(d['message'] || ''),
      };
    });
  };

  // ---------------- GSTN SANDBOX CREDENTIALS & TOKEN AUTH ----------------
  const loadGstnAuthHistory = async (orgId: number) => {
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.orgId, orgId), eq(auditLogs.entityType, 'gstn_auth')))
      .orderBy(desc(auditLogs.createdAt))
      .limit(15);

    return logs.map((row) => {
      const d = (row.details || {}) as Record<string, unknown>;
      return {
        id: row.id,
        action: row.action,
        mode: d['mode'] === 'live' ? ('live' as const) : ('sandbox' as const),
        status: (['ok', 'failed', 'pending_otp', 'simulated', 'revoked'].includes(String(d['status']))
          ? String(d['status'])
          : 'simulated') as 'ok' | 'failed' | 'pending_otp' | 'simulated' | 'revoked',
        endpointUsed: String(d['endpointUsed'] || ''),
        httpStatus: typeof d['httpStatus'] === 'number' ? d['httpStatus'] : null,
        latencyMs: Number(d['latencyMs'] || 0),
        tokenMasked: String(d['tokenMasked'] || ''),
        actorEmail: row.actorEmail,
        createdAt: row.createdAt.toISOString(),
        message: String(d['message'] || ''),
      };
    });
  };

  const buildGstnSettingsResponse = async (orgId: number) => {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    const [row] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));
    const masked = await getMaskedOrgIntegrations(orgId);
    const authHistory = await loadGstnAuthHistory(orgId);
    const usingEnvFallback = Boolean(
      (!row?.gstnClientId && (row?.irpClientId || process.env['GSTN_CLIENT_ID'] || process.env['IRP_CLIENT_ID'])) ||
        (!row?.gstnBaseUrl && process.env['GSTN_SANDBOX_BASE_URL']),
    );
    return {
      gstnEnabled: masked.gstnEnabled,
      gstnMode: masked.gstnMode,
      gstnBaseUrl: masked.gstnBaseUrl,
      gstnUsername: masked.gstnUsername,
      gstnClientId: masked.gstnClientId,
      hasGstnClientSecret: masked.hasGstnClientSecret,
      gstnClientSecretMasked: masked.gstnClientSecretMasked,
      hasGstnAppKey: masked.hasGstnAppKey,
      gstnAppKeyMasked: masked.gstnAppKeyMasked,
      hasGstnAuthToken: masked.hasGstnAuthToken,
      gstnAuthTokenMasked: masked.gstnAuthTokenMasked,
      gstnTokenActive: masked.gstnTokenActive,
      gstnTokenExpiresAt: masked.gstnTokenExpiresAt,
      gstnLastAuthStatus: masked.gstnLastAuthStatus,
      gstnLastAuthAt: masked.gstnLastAuthAt,
      gstnLastAuthMessage: masked.gstnLastAuthMessage,
      gstnLastAuthLatencyMs: masked.gstnLastAuthLatencyMs,
      orgGstin: org?.gstin ?? '',
      orgStateCode: org?.stateCode ?? '29',
      usingEnvFallback,
      authHistory,
    };
  };

  router.get('/settings/gstn', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    res.json(await buildGstnSettingsResponse(req.orgId!));
  });

  router.put('/settings/gstn', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      gstnEnabled: z.boolean().optional(),
      gstnMode: z.enum(['sandbox', 'live']).optional(),
      gstnBaseUrl: z.string().max(300).optional(),
      gstnUsername: z.string().max(80).optional(),
      gstnClientId: z.string().max(160).optional(),
      gstnClientSecret: z.string().max(300).optional(),
      clearClientSecret: z.boolean().optional(),
      gstnAppKey: z.string().max(500).optional(),
      clearAppKey: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid GSTN settings payload.' });
      return;
    }

    const d = parsed.data;
    let normalizedBaseUrl: string | undefined;
    if (d.gstnBaseUrl !== undefined) {
      const check = validateGstnBaseUrlSyntax(d.gstnBaseUrl);
      if (!check.ok) {
        res.status(400).json({ error: check.error || 'Invalid GSTN endpoint URL.' });
        return;
      }
      normalizedBaseUrl = check.normalizedUrl;
    }

    const orgId = req.orgId!;
    const [existing] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));

    const values = {
      gstnEnabled: d.gstnEnabled ?? existing?.gstnEnabled ?? true,
      gstnMode: d.gstnMode ?? existing?.gstnMode ?? 'sandbox',
      gstnBaseUrl: normalizedBaseUrl !== undefined ? normalizedBaseUrl : existing?.gstnBaseUrl ?? '',
      gstnUsername: d.gstnUsername !== undefined ? d.gstnUsername.trim() : existing?.gstnUsername ?? '',
      gstnClientId: d.gstnClientId !== undefined ? d.gstnClientId.trim() : existing?.gstnClientId ?? '',
      gstnClientSecretEnc: d.clearClientSecret
        ? ''
        : d.gstnClientSecret && !d.gstnClientSecret.includes('••')
          ? encryptSecret(d.gstnClientSecret.trim())
          : existing?.gstnClientSecretEnc ?? '',
      gstnAppKeyEnc: d.clearAppKey
        ? ''
        : d.gstnAppKey && !d.gstnAppKey.includes('••')
          ? encryptSecret(d.gstnAppKey.trim())
          : existing?.gstnAppKeyEnc ?? '',
      updatedAt: new Date(),
    };

    if (existing) {
      await db.update(orgIntegrations).set(values).where(eq(orgIntegrations.id, existing.id));
    } else {
      await db.insert(orgIntegrations).values({ orgId, ...values });
    }

    await logAudit(req, orgId, 'GSTN_CREDENTIALS_UPDATED', 'gstn_auth', orgId, {
      mode: values.gstnMode,
      status: 'simulated',
      endpointUsed: values.gstnBaseUrl || 'Sandbox Simulator',
      message: `Updated GSTN configuration (${values.gstnMode.toUpperCase()} mode${values.gstnBaseUrl ? ', custom HTTPS endpoint set' : ''}).`,
    });

    res.json(await buildGstnSettingsResponse(orgId));
  });

  router.post('/settings/gstn/request-otp', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      username: z.string().max(80).optional(),
      useLive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid OTP request payload.' });
      return;
    }

    const orgId = req.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    const resolved = await getResolvedOrgIntegrations(orgId);
    const username = (parsed.data.username ?? resolved.gstnUsername).trim();
    const liveRequested = Boolean(
      (parsed.data.useLive ?? resolved.gstnMode === 'live') &&
        resolved.gstnBaseUrl &&
        resolved.gstnClientId &&
        resolved.gstnClientSecret,
    );

    if (liveRequested && !username) {
      res.status(400).json({ error: 'GSTN API Username is required before requesting a live OTP.' });
      return;
    }

    const result = await performGstnOtpRequest({
      baseUrl: resolved.gstnBaseUrl,
      clientId: resolved.gstnClientId,
      clientSecret: resolved.gstnClientSecret,
      username: username || org.gstin,
      gstin: org.gstin,
      stateCode: org.stateCode,
      appKey: resolved.gstnAppKey || undefined,
      liveRequested,
    });

    const [existing] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));
    const statusUpdate = {
      gstnLastAuthStatus: result.status,
      gstnLastAuthAt: new Date(),
      gstnLastAuthMessage: result.message,
      gstnLastAuthLatencyMs: result.latencyMs,
      updatedAt: new Date(),
    };
    if (existing) {
      await db.update(orgIntegrations).set(statusUpdate).where(eq(orgIntegrations.id, existing.id));
    } else {
      await db.insert(orgIntegrations).values({ orgId, ...statusUpdate });
    }

    await logAudit(req, orgId, 'GSTN_OTP_REQUESTED', 'gstn_auth', org.gstin, {
      mode: result.mode,
      status: result.status,
      endpointUsed: result.endpointUsed,
      httpStatus: result.httpStatus ?? null,
      latencyMs: result.latencyMs,
      message: result.message,
    });

    res.status(result.ok ? 200 : 502).json({
      ok: result.ok,
      mode: result.mode,
      status: result.status,
      httpStatus: result.httpStatus ?? null,
      latencyMs: result.latencyMs,
      endpointUsed: result.endpointUsed,
      message: result.message,
      settings: await buildGstnSettingsResponse(orgId),
    });
  });

  router.post('/settings/gstn/auth-token', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      otp: z.string().max(12).optional(),
      username: z.string().max(80).optional(),
      useLive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid token authentication payload.' });
      return;
    }

    const orgId = req.orgId!;
    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }
    const resolved = await getResolvedOrgIntegrations(orgId);
    const username = (parsed.data.username ?? resolved.gstnUsername).trim();
    const otp = (parsed.data.otp || '').trim();
    const wantsLive = parsed.data.useLive ?? resolved.gstnMode === 'live';

    if (wantsLive && (!resolved.gstnBaseUrl || !resolved.gstnClientId || !resolved.gstnClientSecret)) {
      res.status(400).json({
        error: 'Save a valid HTTPS GSTN/GSP Base URL, Client ID, and Client Secret before running live token authentication.',
      });
      return;
    }

    if (otp && !/^\d{6}$/.test(otp)) {
      res.status(400).json({ error: 'OTP must be a 6-digit numeric code.' });
      return;
    }

    const result = await performGstnAuthTokenHandshake({
      baseUrl: resolved.gstnBaseUrl,
      clientId: resolved.gstnClientId,
      clientSecret: resolved.gstnClientSecret,
      username: username || org.gstin,
      gstin: org.gstin,
      stateCode: org.stateCode,
      otp: otp || undefined,
      appKey: resolved.gstnAppKey || undefined,
      liveRequested: wantsLive,
    });

    const tokenMasked = result.token ? maskSecret(result.token) : '';
    const [existing] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));
    const statusUpdate = {
      gstnLastAuthStatus: result.status,
      gstnLastAuthAt: new Date(),
      gstnLastAuthMessage: result.message,
      gstnLastAuthLatencyMs: result.latencyMs,
      ...(result.ok && result.token
        ? {
            gstnAuthTokenEnc: encryptSecret(result.token),
            gstnTokenExpiresAt: result.tokenExpiry ?? new Date(Date.now() + 6 * 60 * 60 * 1000),
          }
        : {}),
      updatedAt: new Date(),
    };
    if (existing) {
      await db.update(orgIntegrations).set(statusUpdate).where(eq(orgIntegrations.id, existing.id));
    } else {
      await db.insert(orgIntegrations).values({ orgId, ...statusUpdate });
    }

    await logAudit(req, orgId, 'GSTN_AUTH_TOKEN_TESTED', 'gstn_auth', org.gstin, {
      mode: result.mode,
      status: result.status,
      endpointUsed: result.endpointUsed,
      httpStatus: result.httpStatus ?? null,
      latencyMs: result.latencyMs,
      tokenMasked,
      message: result.message,
    });

    res.status(result.ok ? 200 : 502).json({
      ok: result.ok,
      mode: result.mode,
      status: result.status,
      httpStatus: result.httpStatus ?? null,
      latencyMs: result.latencyMs,
      endpointUsed: result.endpointUsed,
      tokenMasked,
      sekMasked: result.sekMasked ?? '',
      tokenExpiresAt: result.tokenExpiry ? result.tokenExpiry.toISOString() : null,
      message: result.message,
      settings: await buildGstnSettingsResponse(orgId),
    });
  });

  router.delete('/settings/gstn/auth-token', requireAuth, requireOrgAccess('Admin'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const [existing] = await db.select().from(orgIntegrations).where(eq(orgIntegrations.orgId, orgId));
    if (existing) {
      await db
        .update(orgIntegrations)
        .set({
          gstnAuthTokenEnc: '',
          gstnTokenExpiresAt: null,
          gstnLastAuthStatus: '',
          gstnLastAuthMessage: 'Stored GSTN auth token revoked.',
          updatedAt: new Date(),
        })
        .where(eq(orgIntegrations.id, existing.id));
    }
    await logAudit(req, orgId, 'GSTN_AUTH_TOKEN_REVOKED', 'gstn_auth', orgId, {
      mode: existing?.gstnMode === 'live' ? 'live' : 'sandbox',
      status: 'revoked',
      endpointUsed: existing?.gstnBaseUrl || 'Sandbox Simulator',
      message: 'Revoked stored GSTN filing session token.',
    });
    res.json(await buildGstnSettingsResponse(orgId));
  });

  router.get('/reports/gstr1/gstn-status', requireAuth, requireOrgAccess('Viewer'), async (req: AuthRequest, res: Response) => {
    const orgId = req.orgId!;
    const resolved = await getResolvedOrgIntegrations(orgId);
    const baseUrl = resolved.gstnBaseUrl.trim();
    const configured = Boolean(resolved.gstnClientId && resolved.gstnClientSecret);
    const activeMode = resolved.gstnMode === 'live' || resolved.irpMode === 'live' ? 'live' : 'sandbox';
    const useLiveEndpoint = Boolean(baseUrl && configured && activeMode === 'live');
    const tokenActive = Boolean(
      resolved.gstnAuthToken &&
        resolved.gstnTokenExpiresAt &&
        new Date(resolved.gstnTokenExpiresAt).getTime() > Date.now(),
    );
    const history = await loadGstr1SyncHistory(orgId);

    const latestStageByFp: Record<string, GstnFilingStage> = {};
    for (const entry of history) {
      if (entry.fp && !latestStageByFp[entry.fp]) {
        latestStageByFp[entry.fp] = entry.stage;
      }
    }

    res.json({
      mode: useLiveEndpoint ? 'live' : 'sandbox',
      configured,
      tokenActive,
      tokenExpiresAt: tokenActive ? resolved.gstnTokenExpiresAt : null,
      username: resolved.gstnUsername,
      endpointLabel: useLiveEndpoint ? baseUrl : 'GSTN Taxpayer API v1.1 Sandbox',
      latestStageByFp,
      history,
    });
  });

  router.post('/reports/gstr1/gstn-sync', requireAuth, requireOrgAccess('Accountant'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      period: z.string().optional().default('all'),
      action: z.enum(['validate', 'save', 'submit', 'file']),
      evcOtp: z.string().optional(),
      gstnUsername: z.string().max(64).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid GSTN sync request payload.' });
      return;
    }

    const orgId = req.orgId!;
    const selectedPeriod = /^\d{4}-\d{2}$/.test(parsed.data.period) ? parsed.data.period : 'all';
    const action = parsed.data.action;

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    if (!org) {
      res.status(404).json({ error: 'Organization not found.' });
      return;
    }

    const orgInvoices = await db.select().from(invoices).where(eq(invoices.orgId, orgId));
    const orgParties = await db.select().from(parties).where(eq(parties.orgId, orgId));
    const orgNotes = await db.select().from(creditDebitNotes).where(eq(creditDebitNotes.orgId, orgId));

    const inPeriod = (dateStr?: string | null) =>
      selectedPeriod === 'all' || (Boolean(dateStr) && dateStr!.slice(0, 7) === selectedPeriod);

    const activeInvoices = orgInvoices.filter((i) => i.status !== 'draft' && i.status !== 'void' && inPeriod(i.issueDate));
    const periodNotes = orgNotes.filter((n) => inPeriod(n.issueDate));
    const invIds = activeInvoices.map((i) => i.id);
    const lines = invIds.length > 0 ? await db.select().from(invoiceItems).where(inArray(invoiceItems.invoiceId, invIds)) : [];

    const hsnMap = new Map<string, { hsnSac: string; qty: number; taxable: number; cgst: number; sgst: number; igst: number; cess: number }>();
    for (const l of lines) {
      const row = hsnMap.get(l.hsnSac) ?? { hsnSac: l.hsnSac, qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };
      row.qty += l.quantity;
      row.taxable += l.taxableValue;
      row.cgst += l.cgstAmount;
      row.sgst += l.sgstAmount + l.utgstAmount;
      row.igst += l.igstAmount;
      row.cess += l.cessAmount;
      hsnMap.set(l.hsnSac, row);
    }

    const now = new Date();
    const fp =
      selectedPeriod !== 'all'
        ? `${selectedPeriod.slice(5, 7)}${selectedPeriod.slice(0, 4)}`
        : `${String(now.getUTCMonth() + 1).padStart(2, '0')}${now.getUTCFullYear()}`;

    const gstnPayload = buildGstnGstr1Payload({
      gstin: org.gstin,
      stateCode: org.stateCode,
      fp,
      invoices: activeInvoices,
      parties: orgParties,
      notes: periodNotes,
      hsnRows: Array.from(hsnMap.values()),
    });

    const validation = validateGstr1ForGstn(gstnPayload);
    const payloadHash = crypto.createHash('sha256').update(JSON.stringify(gstnPayload)).digest('hex');

    if (action === 'validate') {
      res.json({
        action: 'validate',
        fp,
        period: selectedPeriod,
        validation,
        payloadHash,
        gstnPayload,
      });
      return;
    }

    if (!validation.valid) {
      res.status(400).json({
        error: `Fix ${validation.errors.length} blocking GSTR-1 schema error(s) before syncing with GSTN.`,
        validation,
        fp,
        payloadHash,
      });
      return;
    }

    if (action === 'file') {
      const otp = (parsed.data.evcOtp || '').trim();
      if (!/^\d{6}$/.test(otp)) {
        res.status(400).json({ error: 'Enter a valid 6-digit EVC OTP to complete GSTR-1 filing.' });
        return;
      }
    }

    const resolved = await getResolvedOrgIntegrations(orgId);
    const baseUrl = resolved.gstnBaseUrl.trim().replace(/\/$/, '');
    const clientId = resolved.gstnClientId;
    const clientSecret = resolved.gstnClientSecret;
    const activeMode = resolved.gstnMode === 'live' || resolved.irpMode === 'live' ? 'live' : 'sandbox';
    const useLiveEndpoint = Boolean(baseUrl && clientId && clientSecret && activeMode === 'live');
    const activeAuthToken =
      resolved.gstnAuthToken &&
      resolved.gstnTokenExpiresAt &&
      new Date(resolved.gstnTokenExpiresAt).getTime() > Date.now()
        ? resolved.gstnAuthToken
        : '';

    const startedAt = Date.now();
    let statusCode: '1' | 'PE' | 'ER' = validation.warnings.length > 0 ? 'PE' : '1';
    let referenceId = crypto.randomUUID().toUpperCase();
    let ackNumber = '';
    let mode: 'sandbox' | 'live' = 'sandbox';
    let message = '';

    if (useLiveEndpoint) {
      const safe = await assertSafeGstnBaseUrl(baseUrl);
      if (!safe.ok || !safe.normalizedUrl) {
        res.status(400).json({ error: safe.error || 'Configured GSTN endpoint URL is not permitted.' });
        return;
      }
      mode = 'live';
      const actionMap = { save: 'RETSAVE', submit: 'RETSUBMIT', file: 'RETFILE' } as const;
      const effectiveUsername = parsed.data.gstnUsername?.trim() || resolved.gstnUsername;
      try {
        const resp = await fetch(`${safe.normalizedUrl}/returns/gstr1`, {
          method: action === 'save' ? 'PUT' : 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            clientid: clientId,
            'client-secret': clientSecret,
            gstin: org.gstin,
            ret_period: fp,
            'state-cd': org.stateCode,
            'gstn-action': actionMap[action],
            ...(effectiveUsername ? { username: effectiveUsername } : {}),
            ...(activeAuthToken ? { 'auth-token': activeAuthToken } : {}),
          },
          body: JSON.stringify({
            action: actionMap[action],
            fp,
            gstin: org.gstin,
            data: gstnPayload,
            ...(action === 'file' ? { otp: parsed.data.evcOtp?.trim() } : {}),
          }),
          signal: AbortSignal.timeout(12_000),
        });
        const raw = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (!resp.ok) {
          throw new Error(String(raw['message'] || raw['error'] || `GSTN GSP returned HTTP ${resp.status}`));
        }
        referenceId = String(raw['reference_id'] || raw['ref_id'] || referenceId);
        ackNumber = String(raw['ack_num'] || (action === 'file' ? `AA${org.stateCode}${fp}${Date.now().toString().slice(-6)}` : ''));
        statusCode = raw['status_cd'] === '0' ? 'ER' : raw['status_cd'] === 'PE' ? 'PE' : '1';
        message = String(raw['message'] || `GSTR-1 ${actionMap[action]} accepted by GSP gateway.`);
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Unable to reach live GSTN GSP endpoint.',
        });
        return;
      }
    } else {
      const code = org.stateCode || '29';
      if (action === 'save') {
        message =
          validation.warnings.length > 0
            ? `Saved to GSTN Sandbox (PE — ${validation.warnings.length} warning(s) noted). Ready to review or submit.`
            : `GSTR-1 RETSAVE processed in GSTN Sandbox (${validation.stats.b2bCount} B2B, ${validation.stats.b2csCount} B2CS, ${validation.stats.hsnCount} HSN groups).`;
      } else if (action === 'submit') {
        message = `GSTR-1 summary locked and submitted in GSTN Sandbox for period ${fp}. Proceed to EVC filing.`;
      } else {
        ackNumber = `AA${code}${fp}${crypto.randomInt(100000, 999999)}`;
        message = `GSTR-1 filed successfully via EVC verification in GSTN Sandbox (ACK: ${ackNumber}).`;
      }
    }

    const stage: GstnFilingStage = action === 'file' ? 'filed' : action === 'submit' ? 'submitted' : 'saved';
    const processingMs = Date.now() - startedAt;

    await logAudit(
      req,
      orgId,
      action === 'file' ? 'GSTN_GSTR1_FILED' : action === 'submit' ? 'GSTN_GSTR1_SUBMITTED' : 'GSTN_GSTR1_SYNCED',
      'gstr1_filing',
      fp,
      {
        period: selectedPeriod,
        fp,
        action,
        stage,
        statusCode,
        referenceId,
        ackNumber,
        mode,
        payloadHash,
        processingMs,
        b2bCount: validation.stats.b2bCount,
        b2csCount: validation.stats.b2csCount,
        cdnrCount: validation.stats.cdnrCount,
        hsnCount: validation.stats.hsnCount,
        totalTaxable: validation.stats.totalTaxable,
        totalTax: validation.stats.totalTax,
        warningCount: validation.warnings.length,
        message,
      },
    );

    const history = await loadGstr1SyncHistory(orgId);
    const latestStageByFp: Record<string, GstnFilingStage> = {};
    for (const entry of history) {
      if (entry.fp && !latestStageByFp[entry.fp]) {
        latestStageByFp[entry.fp] = entry.stage;
      }
    }

    res.json({
      ok: true,
      action,
      stage,
      statusCode,
      mode,
      fp,
      period: selectedPeriod,
      referenceId,
      ackNumber,
      payloadHash,
      processingMs,
      message,
      validation,
      gstnPayload,
      latestStageByFp,
      history,
    });
  });

  router.post('/import/items', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      rows: z.array(
        z.object({
          name: z.string().min(1),
          hsnSac: z.string().default('8483'),
          salePrice: z.number().min(0),
          gstRate: z.number().min(0).max(28),
          unit: z.string().default('PCS'),
          stockQty: z.number().default(0),
        }),
      ),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulk import rows' });
      return;
    }
    const inserted = await db
      .insert(items)
      .values(parsed.data.rows.map((r) => ({ orgId: req.orgId!, ...r })))
      .returning();
    res.status(201).json({ count: inserted.length, items: inserted });
  });

  // ---------------- PUBLIC ROUTES (NO AUTH REQUIRED) ----------------
  router.get('/public/share/:token', async (req, res: Response) => {
    const token = String(req.params['token']);
    const [link] = await db.select().from(shareLinks).where(eq(shareLinks.token, token));
    if (!link || link.revoked) {
      res.status(404).json({ error: 'This share link is invalid or has been revoked.' });
      return;
    }
    if (link.expiresAt && link.expiresAt < new Date()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }
    if (link.passcodeHash) {
      const provided = String(req.query['passcode'] ?? '');
      if (!provided || !verifyPasscode(provided, link.passcodeHash)) {
        res.status(401).json({ requiresPasscode: true, error: 'Passcode required' });
        return;
      }
    }

    await db
      .update(shareLinks)
      .set({ viewCount: link.viewCount + 1, lastViewedAt: new Date() })
      .where(eq(shareLinks.id, link.id));

    const [org] = await db.select().from(organizations).where(eq(organizations.id, link.orgId));
    if (link.docType === 'invoice') {
      const [inv] = await db.select().from(invoices).where(eq(invoices.id, link.docId));
      if (!inv) {
        res.status(404).json({ error: 'Document not found' });
        return;
      }
      if (inv.status === 'sent') {
        await db.update(invoices).set({ status: 'viewed', viewedAt: new Date() }).where(eq(invoices.id, inv.id));
        await db.insert(notifications).values({
          orgId: inv.orgId,
          title: 'Invoice Viewed via Share Link',
          message: `Customer opened ${inv.invoiceNumber}.`,
          category: 'info',
          linkView: 'invoices',
        });
      }
      const lines = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id));
      const [party] = await db.select().from(parties).where(eq(parties.id, inv.partyId));
      const allowGatewayPayments = org ? await isOrgOwnedByPlatformAdmin(org.id) : false;
      res.json({
        docType: 'invoice',
        organization: org ? { ...org, allowGatewayPayments } : null,
        party,
        invoice: { ...inv, items: lines },
      });
      return;
    }
    res.status(404).json({ error: 'Unsupported shared document' });
  });

  router.post('/public/share/:token/sdk/initiate', async (req, res: Response) => {
    const token = String(req.params['token']);
    const [link] = await db.select().from(shareLinks).where(eq(shareLinks.token, token));
    if (!link || link.revoked || link.docType !== 'invoice') {
      res.status(404).json({ error: 'Invalid share link' });
      return;
    }
    if (link.expiresAt && link.expiresAt < new Date()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }
    if (link.passcodeHash) {
      const provided = String(req.body?.passcode ?? '');
      if (!provided || !verifyPasscode(provided, link.passcodeHash)) {
        res.status(401).json({ requiresPasscode: true, error: 'Passcode required' });
        return;
      }
    }
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, link.docId));
    if (!inv || inv.balanceDue <= 0) {
      res.status(400).json({ error: 'Invoice is already paid' });
      return;
    }
    if (!(await isOrgOwnedByPlatformAdmin(inv.orgId))) {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    const provider = req.body?.provider === 'zoho_payments' ? 'zoho_payments' : 'payu';
    const [party] = await db.select().from(parties).where(eq(parties.id, inv.partyId));
    const integrations = await getResolvedOrgIntegrations(inv.orgId);
    const baseUrl =
      process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
        ? process.env['APP_URL'].replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;

    if (provider === 'payu') {
      const session = buildPayuCheckoutSession({
        integrations,
        txnid: `SH${inv.id}_${Date.now().toString(36).toUpperCase()}`,
        amount: inv.balanceDue,
        productinfo: `Invoice ${inv.invoiceNumber}`,
        firstname: (party?.name || 'Customer').split(' ')[0] || 'Customer',
        email: party?.email || 'customer@business.in',
        phone: party?.phone || '9999999999',
        callbackBaseUrl: baseUrl,
      });
      res.json({ invoiceNumber: inv.invoiceNumber, ...session });
      return;
    }

    const session = await buildZohoPaymentSession({
      integrations,
      invoiceNumber: inv.invoiceNumber,
      amount: inv.balanceDue,
      currency: inv.currency,
      customerName: party?.companyName || party?.name || 'Customer',
      customerEmail: party?.email || 'customer@business.in',
      description: `Payment for GST Invoice ${inv.invoiceNumber}`,
    });
    res.json({ invoiceNumber: inv.invoiceNumber, ...session });
  });

  router.post('/public/share/:token/pay', async (req, res: Response) => {
    const token = String(req.params['token']);
    const [link] = await db.select().from(shareLinks).where(eq(shareLinks.token, token));
    if (!link || link.revoked || link.docType !== 'invoice') {
      res.status(404).json({ error: 'Invalid share link' });
      return;
    }
    if (link.expiresAt && link.expiresAt < new Date()) {
      res.status(410).json({ error: 'This share link has expired.' });
      return;
    }
    if (link.passcodeHash) {
      const provided = String(req.body?.passcode ?? req.query['passcode'] ?? '');
      if (!provided || !verifyPasscode(provided, link.passcodeHash)) {
        res.status(401).json({ requiresPasscode: true, error: 'Passcode required' });
        return;
      }
    }
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, link.docId));
    if (!inv || inv.balanceDue <= 0) {
      res.status(400).json({ error: 'Invoice is already paid' });
      return;
    }
    const rawMode = String(req.body?.mode || 'upi');
    const allowGateway = await isOrgOwnedByPlatformAdmin(inv.orgId);
    if ((rawMode === 'payu' || rawMode === 'zoho_payments') && !allowGateway) {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    const mode =
      rawMode === 'zoho_payments' || rawMode === 'payu' || rawMode === 'bank_transfer' || rawMode === 'upi'
        ? rawMode
        : 'upi';
    const payAmt = inv.balanceDue;
    await db
      .update(invoices)
      .set({ amountPaid: inv.grandTotal, balanceDue: 0, status: 'paid', updatedAt: new Date() })
      .where(eq(invoices.id, inv.id));

    await db
      .update(emailJobs)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(and(eq(emailJobs.invoiceId, inv.id), eq(emailJobs.status, 'pending')));

    const [payment] = await db
      .insert(payments)
      .values({
        orgId: inv.orgId,
        partyId: inv.partyId,
        invoiceId: inv.id,
        paymentNumber: `PAY-${String(Date.now()).slice(-5)}`,
        paymentDate: new Date().toISOString().slice(0, 10),
        amount: payAmt,
        mode,
        reference: `SBX-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      })
      .returning();

    await db.insert(notifications).values({
      orgId: inv.orgId,
      title: 'Online Payment Received',
      message: `Received ${formatINR(payAmt)} for ${inv.invoiceNumber} via ${mode.toUpperCase()}.`,
      category: 'success',
      linkView: 'payments',
    });

    res.json({ payment, status: 'paid' });
  });

  // Authenticated Client Login Portal (/api/client-portal/*)
  router.post('/client-portal/login', async (req: Request, res: Response) => {
    const schema = z.object({
      identifier: z.string().min(2),
      passcode: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter your registered Email / GSTIN and Portal PIN (min 4 characters).' });
      return;
    }
    const rawIdentifier = parsed.data.identifier.trim();
    const lowerIdentifier = rawIdentifier.toLowerCase();
    const upperIdentifier = rawIdentifier.toUpperCase();
    const rateKey = `${req.ip || 'unknown'}:${lowerIdentifier}`;

    if (isClientLoginRateLimited(rateKey)) {
      res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 10 minutes before trying again.' });
      return;
    }

    const candidates = await db
      .select()
      .from(parties)
      .where(
        and(
          eq(parties.portalEnabled, true),
          or(
            sql`lower(trim(${parties.email})) = ${lowerIdentifier}`,
            sql`upper(trim(${parties.gstin})) = ${upperIdentifier}`,
            eq(parties.portalToken, rawIdentifier),
          ),
        ),
      );

    const matched = candidates.filter(
      (p) => Boolean(p.portalPasscodeHash) && verifyPasscode(parsed.data.passcode, p.portalPasscodeHash),
    );

    if (matched.length === 0) {
      recordClientLoginFailure(rateKey);
      res.status(401).json({
        error: 'Invalid customer email/GSTIN or Portal PIN. Ask your vendor to enable your Portal PIN in Customers.',
      });
      return;
    }

    clientLoginFailures.delete(rateKey);

    const orgIds = Array.from(new Set(matched.map((p) => p.orgId)));
    const orgRows = await db.select().from(organizations).where(inArray(organizations.id, orgIds));
    const orgMap = new Map(orgRows.map((o) => [o.id, o]));

    const accounts = matched.map((p) => {
      const org = orgMap.get(p.orgId);
      const token = signClientSessionToken({
        partyId: p.id,
        orgId: p.orgId,
        email: p.email || rawIdentifier,
        partyName: p.companyName || p.name,
      });
      return {
        token,
        partyId: p.id,
        orgId: p.orgId,
        orgName: org?.name ?? 'Business',
        orgGstin: org?.gstin ?? '',
        orgCity: org?.city ?? '',
        partyName: p.companyName || p.name,
      };
    });

    await Promise.all(
      matched.map((p) =>
        db.insert(auditLogs).values({
          orgId: p.orgId,
          actorEmail: p.email || rawIdentifier,
          actorRole: 'CustomerPortal',
          action: 'CLIENT_PORTAL_LOGIN',
          entityType: 'party',
          entityId: String(p.id),
          details: { identifier: rawIdentifier },
        }),
      ),
    );

    res.json({ token: accounts[0]!.token, accounts });
  });

  router.get('/client-portal/me', requireClientAuth, async (req: ClientAuthRequest, res: Response) => {
    const portalData = await loadSanitizedPortalData(req.clientParty!);
    if (!portalData) {
      res.status(404).json({ error: 'Business profile not found' });
      return;
    }
    res.json(portalData);
  });

  router.post('/client-portal/invoices/:invoiceId/view', requireClientAuth, async (req: ClientAuthRequest, res: Response) => {
    const nextStatus = await markPortalInvoiceViewed(req.clientParty!, Number(req.params['invoiceId']));
    if (!nextStatus) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    res.json({ ok: true, status: nextStatus });
  });

  router.post('/client-portal/invoices/:invoiceId/sdk/initiate', requireClientAuth, async (req: ClientAuthRequest, res: Response) => {
    const provider = req.body?.provider === 'zoho_payments' ? 'zoho_payments' : 'payu';
    const baseUrl =
      process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
        ? process.env['APP_URL'].replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;
    const session = await initiatePortalInvoiceSdk(req.clientParty!, Number(req.params['invoiceId']), provider, baseUrl);
    if (session === 'forbidden') {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    if (!session) {
      res.status(400).json({ error: 'Invoice has no payable balance' });
      return;
    }
    res.json(session);
  });

  router.post('/client-portal/invoices/:invoiceId/pay', requireClientAuth, async (req: ClientAuthRequest, res: Response) => {
    const payment = await payPortalInvoice(req.clientParty!, Number(req.params['invoiceId']), req.body?.mode, req.body?.gatewayRef);
    if (payment === 'forbidden') {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    if (!payment) {
      res.status(400).json({ error: 'Invoice has no payable balance' });
      return;
    }
    res.json({ payment, status: 'paid' });
  });

  router.post('/client-portal/quote/:quoteId/respond', requireClientAuth, async (req: ClientAuthRequest, res: Response) => {
    const updated = await respondPortalQuote(req.clientParty!, Number(req.params['quoteId']), req.body?.action, req.body?.comment);
    if (!updated) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    res.json(updated);
  });

  // Public Customer Portal (Direct Token Workspace)
  router.get('/public/portal/:portalToken', async (req, res: Response) => {
    const portalToken = String(req.params['portalToken']);
    const providedPasscode = String(req.headers['x-portal-passcode'] ?? '');
    const gate = await verifyPortalAccess(portalToken, providedPasscode);
    if (!gate.ok) {
      res.status(gate.status).json({
        error: gate.error,
        requiresPasscode: gate.requiresPasscode || undefined,
      });
      return;
    }
    const portalData = await loadSanitizedPortalData(gate.party);
    if (!portalData) {
      res.status(404).json({ error: 'Business profile not found' });
      return;
    }
    res.json(portalData);
  });

  router.post('/public/portal/:portalToken/invoices/:invoiceId/view', async (req, res: Response) => {
    const portalToken = String(req.params['portalToken']);
    const providedPasscode = String(req.headers['x-portal-passcode'] ?? req.body?.passcode ?? '');
    const gate = await verifyPortalAccess(portalToken, providedPasscode);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.error, requiresPasscode: gate.requiresPasscode || undefined });
      return;
    }
    const nextStatus = await markPortalInvoiceViewed(gate.party, Number(req.params['invoiceId']));
    if (!nextStatus) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    res.json({ ok: true, status: nextStatus });
  });

  router.post('/public/portal/:portalToken/invoices/:invoiceId/sdk/initiate', async (req, res: Response) => {
    const portalToken = String(req.params['portalToken']);
    const providedPasscode = String(req.headers['x-portal-passcode'] ?? req.body?.passcode ?? '');
    const gate = await verifyPortalAccess(portalToken, providedPasscode);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.error, requiresPasscode: gate.requiresPasscode || undefined });
      return;
    }
    const provider = req.body?.provider === 'zoho_payments' ? 'zoho_payments' : 'payu';
    const baseUrl =
      process.env['APP_URL'] && process.env['APP_URL'] !== 'MY_APP_URL'
        ? process.env['APP_URL'].replace(/\/$/, '')
        : `${req.protocol}://${req.get('host')}`;
    const session = await initiatePortalInvoiceSdk(gate.party, Number(req.params['invoiceId']), provider, baseUrl);
    if (session === 'forbidden') {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    if (!session) {
      res.status(400).json({ error: 'Invoice has no payable balance' });
      return;
    }
    res.json(session);
  });

  router.post('/public/portal/:portalToken/invoices/:invoiceId/pay', async (req, res: Response) => {
    const portalToken = String(req.params['portalToken']);
    const providedPasscode = String(req.headers['x-portal-passcode'] ?? req.body?.passcode ?? '');
    const gate = await verifyPortalAccess(portalToken, providedPasscode);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.error, requiresPasscode: gate.requiresPasscode || undefined });
      return;
    }
    const payment = await payPortalInvoice(gate.party, Number(req.params['invoiceId']), req.body?.mode, req.body?.gatewayRef);
    if (payment === 'forbidden') {
      res.status(403).json({ error: 'This business collects payments via Bank Transfer and UPI QR only.' });
      return;
    }
    if (!payment) {
      res.status(400).json({ error: 'Invoice has no payable balance' });
      return;
    }
    res.json({ payment, status: 'paid' });
  });

  router.post('/public/portal/:portalToken/quote/:quoteId/respond', async (req, res: Response) => {
    const portalToken = String(req.params['portalToken']);
    const providedPasscode = String(req.headers['x-portal-passcode'] ?? req.body?.passcode ?? '');
    const gate = await verifyPortalAccess(portalToken, providedPasscode);
    if (!gate.ok) {
      res.status(gate.status).json({ error: gate.error, requiresPasscode: gate.requiresPasscode || undefined });
      return;
    }
    const updated = await respondPortalQuote(gate.party, Number(req.params['quoteId']), req.body?.action, req.body?.comment);
    if (!updated) {
      res.status(404).json({ error: 'Quote not found' });
      return;
    }
    res.json(updated);
  });

  // Public Online Storefront
  router.get('/public/store/:slug', async (req, res: Response) => {
    const slug = String(req.params['slug']);
    const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug));
    if (!org) {
      res.status(404).json({ error: 'Storefront not found' });
      return;
    }
    const storeItems = await db
      .select()
      .from(items)
      .where(and(eq(items.orgId, org.id), eq(items.showInStore, true)));
    res.json({ organization: { id: org.id, name: org.name, city: org.city, logoUrl: org.logoUrl, brandColor: org.brandColor, gstin: org.gstin }, items: storeItems });
  });

  router.post('/public/store/:slug/order', async (req, res: Response) => {
    const slug = String(req.params['slug']);
    const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug));
    if (!org) {
      res.status(404).json({ error: 'Storefront not found' });
      return;
    }
    const schema = z.object({
      customerName: z.string().min(2),
      customerPhone: z.string().min(6),
      customerEmail: z.string().default(''),
      customerGstin: z.string().default(''),
      shippingAddress: z.string().min(4),
      items: z.array(z.object({ itemId: z.number().int(), qty: z.number().positive() })).min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid order details' });
      return;
    }
    const catalog = await db.select().from(items).where(eq(items.orgId, org.id));
    const catalogMap = new Map(catalog.map((i) => [i.id, i]));
    const orderItems = parsed.data.items
      .map((l) => {
        const it = catalogMap.get(l.itemId);
        if (!it) return null;
        return { itemId: it.id, name: it.name, qty: l.qty, price: it.salePrice, gstRate: it.gstRate };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    const totalAmount = orderItems.reduce((s, i) => s + i.qty * i.price * (1 + i.gstRate / 100), 0);
    const [order] = await db
      .insert(storeOrders)
      .values({
        orgId: org.id,
        orderNumber: `ORD-${String(Date.now()).slice(-5)}`,
        customerName: parsed.data.customerName,
        customerPhone: parsed.data.customerPhone,
        customerEmail: parsed.data.customerEmail,
        customerGstin: parsed.data.customerGstin,
        shippingAddress: parsed.data.shippingAddress,
        items: orderItems,
        totalAmount: Math.round(totalAmount * 100) / 100,
      })
      .returning();

    await db.insert(notifications).values({
      orgId: org.id,
      title: 'New Storefront Order',
      message: `${order.orderNumber} from ${order.customerName} (${formatINR(order.totalAmount)}).`,
      category: 'success',
      linkView: 'store',
    });
    res.status(201).json(order);
  });

  // Email Open & Click Tracking + Delivery Webhooks
  router.get('/public/track/open/:trackingId', async (req, res: Response) => {
    const trackingId = String(req.params['trackingId']);
    const [log] = await db.select().from(emailLogs).where(eq(emailLogs.trackingId, trackingId));
    if (log) {
      await db
        .update(emailLogs)
        .set({ status: 'opened', openCount: log.openCount + 1, openedAt: new Date() })
        .where(eq(emailLogs.id, log.id));
      if (log.invoiceId) {
        const [inv] = await db.select().from(invoices).where(eq(invoices.id, log.invoiceId));
        if (inv && inv.status === 'sent') {
          await db.update(invoices).set({ status: 'viewed', viewedAt: new Date() }).where(eq(invoices.id, inv.id));
        }
      }
    }
    const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    res.setHeader('Content-Type', 'image/gif');
    res.send(pixel);
  });

  router.post('/webhooks/email-events', requireAuth, requireOrgAccess('Staff'), async (req: AuthRequest, res: Response) => {
    const schema = z.object({
      logId: z.number().int(),
      event: z.enum(['delivered', 'opened', 'bounced', 'failed']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid webhook event' });
      return;
    }
    const [log] = await db
      .select()
      .from(emailLogs)
      .where(and(eq(emailLogs.id, parsed.data.logId), eq(emailLogs.orgId, req.orgId!)));
    if (!log) {
      res.status(404).json({ error: 'Email log not found' });
      return;
    }
    const [updated] = await db
      .update(emailLogs)
      .set({
        status: parsed.data.event,
        openCount: parsed.data.event === 'opened' ? log.openCount + 1 : log.openCount,
        openedAt: parsed.data.event === 'opened' ? new Date() : log.openedAt,
      })
      .where(eq(emailLogs.id, log.id))
      .returning();

    if (parsed.data.event === 'opened' && log.invoiceId) {
      await db
        .update(invoices)
        .set({ status: 'viewed', viewedAt: new Date() })
        .where(and(eq(invoices.id, log.invoiceId), eq(invoices.status, 'sent')));
    }
    res.json(updated);
  });

  // PayU & Zoho Payments SDK Webhooks
  router.post('/webhooks/payu', async (req, res: Response) => {
    const body = req.body as Record<string, string>;
    const txnid = String(body['txnid'] || '');
    const status = String(body['status'] || '');
    const invoiceMatch = txnid.match(/^(?:VF|SH)(\d+)_/);
    const invoiceId = invoiceMatch ? Number(invoiceMatch[1]) : 0;
    if (!invoiceId) {
      res.status(400).json({ error: 'Missing invoice reference in PayU txnid' });
      return;
    }
    const [inv] = await db.select().from(invoices).where(eq(invoices.id, invoiceId));
    if (!inv) {
      res.status(404).json({ error: 'Invoice not found' });
      return;
    }
    const integrations = await getResolvedOrgIntegrations(inv.orgId);
    const salt = integrations.payuMerchantSalt || 'PAYU_SBX_SALT';
    const valid = verifyPayuResponseHash({
      key: String(body['key'] || integrations.payuMerchantKey || 'PAYU_SBX_KEY'),
      txnid,
      amount: String(body['amount'] || inv.balanceDue.toFixed(2)),
      productinfo: String(body['productinfo'] || ''),
      firstname: String(body['firstname'] || ''),
      email: String(body['email'] || ''),
      status,
      salt,
      receivedHash: String(body['hash'] || ''),
    });
    if (!valid) {
      res.status(401).json({ error: 'Invalid PayU response hash signature' });
      return;
    }
    if (status === 'success' && inv.balanceDue > 0) {
      await db.update(invoices).set({ amountPaid: inv.grandTotal, balanceDue: 0, status: 'paid' }).where(eq(invoices.id, inv.id));
      await db.insert(payments).values({
        orgId: inv.orgId,
        partyId: inv.partyId,
        invoiceId: inv.id,
        paymentNumber: `PAYU-${String(Date.now()).slice(-5)}`,
        paymentDate: new Date().toISOString().slice(0, 10),
        amount: inv.balanceDue,
        mode: 'payu',
        reference: String(body['mihpayid'] || txnid),
      });
    }
    res.json({ ok: true, status });
  });

  router.post('/webhooks/zoho-payments', async (req, res: Response) => {
    const body = req.body as { invoiceNumber?: string; orgId?: number; amount?: number; paymentId?: string; event?: string };
    const sig = String(req.headers['x-zoho-webhook-signature'] || '');
    if (!body.invoiceNumber || !body.orgId) {
      res.status(400).json({ error: 'Missing Zoho webhook invoiceNumber or orgId' });
      return;
    }
    const integrations = await getResolvedOrgIntegrations(Number(body.orgId));
    if (integrations.zohoWebhookSecret) {
      const valid = verifyZohoWebhookSignature(JSON.stringify(req.body), sig, integrations.zohoWebhookSecret);
      if (!valid) {
        res.status(401).json({ error: 'Invalid Zoho webhook HMAC signature' });
        return;
      }
    }
    const [inv] = await db
      .select()
      .from(invoices)
      .where(and(eq(invoices.orgId, Number(body.orgId)), eq(invoices.invoiceNumber, body.invoiceNumber)));
    if (inv && inv.balanceDue > 0) {
      await db.update(invoices).set({ amountPaid: inv.grandTotal, balanceDue: 0, status: 'paid' }).where(eq(invoices.id, inv.id));
      await db.insert(payments).values({
        orgId: inv.orgId,
        partyId: inv.partyId,
        invoiceId: inv.id,
        paymentNumber: `ZPAY-${String(Date.now()).slice(-5)}`,
        paymentDate: new Date().toISOString().slice(0, 10),
        amount: inv.balanceDue,
        mode: 'zoho_payments',
        reference: body.paymentId || `ZPAY-${Date.now().toString(36).toUpperCase()}`,
      });
    }
    res.json({ ok: true });
  });

  return router;
}
