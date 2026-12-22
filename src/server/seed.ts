import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  branches,
  emailTemplates,
  notifications,
  numberSeries,
  orgIntegrations,
  orgMembers,
  organizations,
  subscriptions,
  warehouses,
} from '../db/schema.ts';
import { getIndianFinancialYear, validateGSTIN } from '../shared/gst.ts';
import { getPlanPriceInr, type BillingCycle, type PlanId } from '../shared/plans.ts';

export interface CommercialOnboardingOptions {
  businessName?: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  phone?: string;
  upiVpa?: string;
  upiPayeeName?: string;
  bankDetails?: { bankName?: string; accountNo?: string; ifsc?: string; branch?: string };
  planId?: PlanId;
  billingCycle?: BillingCycle;
  isPlatformAdmin?: boolean;
}

function makeSeriesPrefix(businessName: string): string {
  const letters = businessName.replace(/[^A-Za-z]/g, '').toUpperCase();
  if (letters.length >= 2) return letters.slice(0, 3);
  return 'VF';
}

export async function ensureUserSeeded(
  dbUserId: number,
  email: string,
  name: string,
  opts?: CommercialOnboardingOptions,
) {
  const existingMembers = await db
    .select()
    .from(orgMembers)
    .where(eq(orgMembers.userId, dbUserId));

  if (existingMembers.length > 0) {
    return;
  }

  // Link pre-invited team members by email before creating a new workspace
  if (email) {
    const byEmail = await db.select().from(orgMembers).where(eq(orgMembers.email, email));
    if (byEmail.length > 0) {
      await db.update(orgMembers).set({ userId: dbUserId }).where(eq(orgMembers.email, email));
      return;
    }
  }

  const fy = getIndianFinancialYear();
  const cleanName = name.trim() || email.split('@')[0] || 'Founder';
  const tradeName = opts?.businessName?.trim() || `${cleanName} Enterprises`;
  const legalName = opts?.legalName?.trim() || `${tradeName} Pvt Ltd`;
  const city = opts?.city?.trim() || 'Bengaluru';
  const phone = opts?.phone?.trim() || '';
  const upiVpa = opts?.upiVpa?.trim() || '';
  const planId: PlanId = opts?.planId ?? 'free';
  const billingCycle: BillingCycle = opts?.billingCycle ?? 'monthly';

  const gstCheck = opts?.gstin?.trim() ? validateGSTIN(opts.gstin.trim()) : null;
  const orgGstin = gstCheck?.valid ? gstCheck.normalized : '';
  const orgPan = gstCheck?.valid ? gstCheck.pan ?? '' : '';
  const orgStateCode = gstCheck?.valid ? gstCheck.stateCode ?? '29' : '29';

  const slugBase =
    tradeName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'business';
  const slug = `${slugBase}-${dbUserId}-${crypto.randomBytes(2).toString('hex')}`;
  const prefix = makeSeriesPrefix(tradeName);

  // 1. Provision Clean Organization Profile (no sample/demo records)
  const [org1] = await db
    .insert(organizations)
    .values({
      ownerUserId: dbUserId,
      name: tradeName,
      legalName,
      slug,
      gstin: orgGstin,
      pan: orgPan,
      stateCode: orgStateCode,
      address: '',
      city,
      pincode: '',
      phone,
      email: email || '',
      website: '',
      logoUrl: '',
      brandColor: '#4f46e5',
      upiVpa,
      upiPayeeName: opts?.upiPayeeName?.trim() || tradeName,
      bankDetails: {
        bankName: opts?.bankDetails?.bankName?.trim() || '',
        accountNo: opts?.bankDetails?.accountNo?.trim() || '',
        ifsc: opts?.bankDetails?.ifsc?.trim().toUpperCase() || '',
        branch: opts?.bankDetails?.branch?.trim() || '',
      },
      signatureName: cleanName,
    })
    .returning();

  // 2. Provision Plan Subscription
  const isFree = planId === 'free';
  const trialEndsAt = new Date(Date.now() + (isFree ? 3650 : 14) * 86400_000);
  await db.insert(subscriptions).values({
    orgId: org1.id,
    planId,
    billingCycle,
    status: isFree ? 'active' : 'trialing',
    priceInr: getPlanPriceInr(planId, billingCycle),
    trialEndsAt,
    currentPeriodStart: new Date(),
    currentPeriodEnd: trialEndsAt,
    autoRenew: !isFree,
    paymentProvider: 'none',
  });

  // 3. Provision Owner RBAC Membership
  await db.insert(orgMembers).values({
    orgId: org1.id,
    userId: dbUserId,
    email: email || '',
    displayName: cleanName,
    role: 'Admin',
    permissions: ['all'],
    status: 'active',
  });

  // 4. Provision Integration Vault Defaults
  await db.insert(orgIntegrations).values({
    orgId: org1.id,
    payuEnabled: true,
    payuMode: 'sandbox',
    zohoEnabled: true,
    zohoMode: 'sandbox',
    emailProvider: 'sandbox',
    irpEnabled: true,
    irpMode: 'sandbox',
  });

  // 5. Default Branch, Warehouse & Clean Sequential FY Series starting at 1
  const [mainBranch] = await db
    .insert(branches)
    .values({
      orgId: org1.id,
      name: `${city} Head Office`,
      gstin: orgGstin || 'URP',
      stateCode: orgStateCode,
      address: '',
      city,
      pincode: '',
      seriesPrefix: prefix,
      isDefault: true,
    })
    .returning();

  await db.insert(warehouses).values({
    orgId: org1.id,
    branchId: mainBranch.id,
    name: `${city} Primary Warehouse`,
    code: 'WH-01',
    address: city,
    isDefault: true,
  });

  await db.insert(numberSeries).values([
    { orgId: org1.id, docType: 'invoice', prefix, financialYear: fy, nextNumber: 1 },
    { orgId: org1.id, docType: 'quote', prefix: 'QT', financialYear: fy, nextNumber: 1 },
    { orgId: org1.id, docType: 'credit_note', prefix: 'CN', financialYear: fy, nextNumber: 1 },
    { orgId: org1.id, docType: 'purchase_bill', prefix: 'PB', financialYear: fy, nextNumber: 1 },
  ]);

  // 6. Standard GST Email Templates
  const templatesData = [
    {
      eventKey: 'invoice_sent',
      name: 'Invoice Sent',
      subject: 'Invoice {{invoice_no}} from {{business_name}} — {{amount}}',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>Please find attached Tax Invoice <strong>{{invoice_no}}</strong> for <strong>{{amount}}</strong>, due on <strong>{{due_date}}</strong>.</p><p><a href="{{pay_link}}">View & Pay Invoice Online</a></p><p>Regards,<br/>{{business_name}}</p>',
    },
    {
      eventKey: 'payment_received',
      name: 'Payment Receipt',
      subject: 'Payment Received for {{invoice_no}} — Thank you!',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>We have received your payment of <strong>{{amount}}</strong> against Invoice <strong>{{invoice_no}}</strong>.</p><p><a href="{{pay_link}}">Download Receipt</a></p><p>Warm regards,<br/>{{business_name}}</p>',
    },
    {
      eventKey: 'due_soon',
      name: 'Upcoming Due Reminder',
      subject: 'Friendly Reminder: Invoice {{invoice_no}} due on {{due_date}}',
      bodyHtml:
        '<p>Hi {{customer}},</p><p>This is a gentle reminder that Invoice <strong>{{invoice_no}}</strong> for <strong>{{amount}}</strong> is due on <strong>{{due_date}}</strong>.</p><p><a href="{{pay_link}}">Pay Now via UPI / Card</a></p><p>Thanks,<br/>{{business_name}}</p>',
    },
    {
      eventKey: 'overdue',
      name: 'Overdue Payment Follow-up',
      subject: 'Action Required: Invoice {{invoice_no}} ({{amount}}) is Overdue',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>Invoice <strong>{{invoice_no}}</strong> for <strong>{{amount}}</strong> was due on <strong>{{due_date}}</strong> and remains unpaid.</p><p><a href="{{pay_link}}">Pay Immediately</a></p><p>{{business_name}}</p>',
    },
    {
      eventKey: 'quote_sent',
      name: 'Estimate / Proforma Sent',
      subject: 'Quotation {{invoice_no}} from {{business_name}}',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>We have shared Quotation <strong>{{invoice_no}}</strong> totaling <strong>{{amount}}</strong>. You can review and accept it online.</p><p><a href="{{pay_link}}">Review Quotation</a></p>',
    },
    {
      eventKey: 'credit_note_issued',
      name: 'Credit Note Issued',
      subject: 'Credit Note {{invoice_no}} issued by {{business_name}}',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>Credit Note <strong>{{invoice_no}}</strong> for <strong>{{amount}}</strong> has been issued and adjusted against your ledger.</p>',
    },
    {
      eventKey: 'recurring_generated',
      name: 'Recurring Invoice Generated',
      subject: 'Auto-Generated Invoice {{invoice_no}} from {{business_name}}',
      bodyHtml:
        '<p>Dear {{customer}},</p><p>Your scheduled invoice <strong>{{invoice_no}}</strong> for <strong>{{amount}}</strong> (due {{due_date}}) is ready.</p><p><a href="{{pay_link}}">View & Pay</a></p>',
    },
  ];

  await db.insert(emailTemplates).values(
    templatesData.map((t) => ({
      orgId: org1.id,
      ...t,
      senderName: org1.name,
      replyTo: org1.email,
    })),
  );

  await db.insert(notifications).values({
    orgId: org1.id,
    userId: dbUserId,
    title: `Welcome to ${tradeName}`,
    message: opts?.isPlatformAdmin
      ? 'Platform Admin workspace initialized. Configure payment gateways, email delivery, and team access in the Admin Portal.'
      : isFree
        ? 'Your Free Forever workspace is ready. Add your first customer and create your first GST invoice.'
        : `Your 14-day ${planId.toUpperCase()} trial is active. Add your customers and catalog items to start billing.`,
    category: 'success',
    linkView: opts?.isPlatformAdmin ? 'admin' : 'dashboard',
  });

  await db.insert(auditLogs).values({
    orgId: org1.id,
    actorEmail: email || 'system',
    actorRole: 'Admin',
    action: opts?.isPlatformAdmin ? 'PLATFORM_ADMIN_PROVISIONED' : 'COMMERCIAL_ORG_PROVISIONED',
    entityType: 'organization',
    entityId: String(org1.id),
    details: { planId, billingCycle, gstin: orgGstin || 'Unregistered' },
  });
}
