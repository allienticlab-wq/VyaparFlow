import crypto from 'crypto';
import { eq } from 'drizzle-orm';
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
  subscriptions,
  timeEntries,
  warehouses,
} from '../db/schema.ts';
import {
  calculateInvoiceTotals,
  computeGSTINChecksum,
  getIndianFinancialYear,
  validateGSTIN,
} from '../shared/gst.ts';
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
  includeDemoData?: boolean;
}

function validGstin(prefix14: string): string {
  return prefix14 + computeGSTINChecksum(prefix14);
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function isoDaysAhead(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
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

  // Link pre-invited team members by email before creating a new tenant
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
  const upiVpa = opts?.upiVpa?.trim() || 'billing@okicici';
  const planId: PlanId = opts?.planId ?? 'free';
  const billingCycle: BillingCycle = opts?.billingCycle ?? 'monthly';
  const includeDemoData = Boolean(opts?.includeDemoData);

  const gstCheck = opts?.gstin?.trim() ? validateGSTIN(opts.gstin.trim()) : null;
  const orgGstin = gstCheck?.valid ? gstCheck.normalized : '';
  const orgPan = gstCheck?.valid ? gstCheck.pan ?? '' : '';
  const orgStateCode = gstCheck?.valid ? gstCheck.stateCode ?? '29' : '29';

  const slugBase = tradeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'business';
  const slug = `${slugBase}-${dbUserId}-${crypto.randomBytes(2).toString('hex')}`;
  const prefix = makeSeriesPrefix(tradeName);

  // 1. Provision Customer Organization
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
      email: email || 'billing@company.in',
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

  // 2. Provision Free Forever or 14-Day Commercial Trial Subscription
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
    email: email || 'admin@company.in',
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

  // 5. Default Branch, Warehouse & Sequential FY Series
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

  const [mainWh] = await db
    .insert(warehouses)
    .values({
      orgId: org1.id,
      branchId: mainBranch.id,
      name: `${city} Primary Warehouse`,
      code: 'WH-01',
      address: city,
      isDefault: true,
    })
    .returning();

  await db.insert(numberSeries).values([
    { orgId: org1.id, docType: 'invoice', prefix, financialYear: fy, nextNumber: includeDemoData ? 7 : 1 },
    { orgId: org1.id, docType: 'quote', prefix: 'QT', financialYear: fy, nextNumber: includeDemoData ? 3 : 1 },
    { orgId: org1.id, docType: 'credit_note', prefix: 'CN', financialYear: fy, nextNumber: includeDemoData ? 2 : 1 },
    { orgId: org1.id, docType: 'purchase_bill', prefix: 'PB', financialYear: fy, nextNumber: includeDemoData ? 3 : 1 },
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

  // If the customer chose a clean production start, finish with a welcome notification & audit log
  if (!includeDemoData) {
    await db.insert(notifications).values({
      orgId: org1.id,
      userId: dbUserId,
      title: `Welcome to ${tradeName}`,
      message: `Your 14-day ${planId.toUpperCase()} trial is active. Connect PayU, Zoho Payments, or SMTP in the Admin Portal.`,
      category: 'success',
      linkView: 'admin',
    });

    await db.insert(auditLogs).values({
      orgId: org1.id,
      actorEmail: email || 'system',
      actorRole: 'Admin',
      action: 'COMMERCIAL_ORG_PROVISIONED',
      entityType: 'organization',
      entityId: String(org1.id),
      details: { planId, billingCycle, gstin: orgGstin || 'Unregistered' },
    });
    return;
  }

  // Optional Sample GST Dataset (when user opts to explore with sample data)
  const [cust1, cust2, cust3, cust4, _cust5, vend1, vend2] = await db
    .insert(parties)
    .values([
      {
        orgId: org1.id,
        kind: 'customer',
        name: 'Ananya Rao',
        companyName: 'Aether Robotics Pvt Ltd',
        gstin: validGstin('29AADCA9012K1Z'),
        pan: 'AADCA9012K',
        stateCode: '29',
        gstTreatment: 'regular',
        billingAddress: '12th Main, HAL 2nd Stage, Indiranagar, Bengaluru 560038',
        shippingAddress: 'Electronic City Phase 1, Bengaluru 560100',
        email: 'finance@aetherrobotics.in',
        phone: '+91 98450 11223',
        contacts: [{ name: 'Vikram Menon', role: 'Procurement Lead', email: 'vikram@aetherrobotics.in', phone: '+91 98450 11224' }],
        paymentTermsDays: 15,
        openingBalance: 0,
        portalToken: `portal-aether-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'customer',
        name: 'Siddharth Kulkarni',
        companyName: 'Sahyadri Auto Components Ltd',
        gstin: validGstin('27AAACS4421R1Z'),
        pan: 'AAACS4421R',
        stateCode: '27',
        gstTreatment: 'regular',
        billingAddress: 'Plot G-14, Chakan Industrial Area, Pune 410501',
        shippingAddress: 'Plot G-14, Chakan Industrial Area, Pune 410501',
        email: 'ap@sahyadriauto.com',
        phone: '+91 98220 55441',
        paymentTermsDays: 30,
        openingBalance: 25000,
        portalToken: `portal-sahyadri-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'customer',
        name: 'Neha Malhotra',
        companyName: 'Indraprastha Retail Mart',
        gstin: validGstin('07AABCI7731Q1Z'),
        pan: 'AABCI7731Q',
        stateCode: '07',
        gstTreatment: 'regular',
        billingAddress: 'B-24 Okhla Industrial Phase I, New Delhi 110020',
        shippingAddress: 'B-24 Okhla Industrial Phase I, New Delhi 110020',
        email: 'accounts@indraprasthamart.in',
        phone: '+91 98110 88990',
        paymentTermsDays: 15,
        portalToken: `portal-indraprastha-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'customer',
        name: 'Arvind Subramanian',
        companyName: 'Chennai SEZ MedTech Exports',
        gstin: validGstin('33AABCC9912E1Z'),
        pan: 'AABCC9912E',
        stateCode: '33',
        gstTreatment: 'sez',
        billingAddress: 'MEPZ Special Economic Zone, Tambaram, Chennai 600045',
        shippingAddress: 'MEPZ Special Economic Zone, Tambaram, Chennai 600045',
        email: 'treasury@chennaimedtech.in',
        phone: '+91 98400 77321',
        paymentTermsDays: 30,
        portalToken: `portal-sez-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'customer',
        name: 'Walk-In Retail Customer',
        companyName: 'Retail Counter Sales',
        gstin: '',
        stateCode: orgStateCode,
        gstTreatment: 'unregistered',
        billingAddress: `${city} Counter`,
        shippingAddress: `${city} Counter`,
        email: 'retail@company.in',
        phone: '+91 99001 00001',
        paymentTermsDays: 0,
        portalToken: `portal-retail-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'vendor',
        name: 'Rajeshwari Steels & Alloys',
        companyName: 'Rajeshwari Steels & Alloys Pvt Ltd',
        gstin: validGstin('29AABCR6611H1Z'),
        pan: 'AABCR6611H',
        stateCode: '29',
        gstTreatment: 'regular',
        billingAddress: 'Yeshwanthpur Industrial Suburb, Bengaluru 560022',
        email: 'dispatch@rajeshwaristeels.in',
        phone: '+91 98451 66778',
        paymentTermsDays: 30,
        portalToken: `portal-v1-${crypto.randomBytes(6).toString('hex')}`,
      },
      {
        orgId: org1.id,
        kind: 'vendor',
        name: 'Western Electronics Hub',
        companyName: 'Western Electronics Hub LLP',
        gstin: validGstin('27AABCW3310P1Z'),
        pan: 'AABCW3310P',
        stateCode: '27',
        gstTreatment: 'regular',
        billingAddress: 'Lamington Road, Grant Road East, Mumbai 400007',
        email: 'sales@westernelectronics.in',
        phone: '+91 98201 33445',
        paymentTermsDays: 15,
        portalToken: `portal-v2-${crypto.randomBytes(6).toString('hex')}`,
      },
    ])
    .returning();

  const seededItems = await db
    .insert(items)
    .values([
      {
        orgId: org1.id,
        type: 'goods',
        name: 'Axis-4D CNC Servo Controller',
        sku: 'CNC-AX4D-01',
        barcode: '8901425001011',
        hsnSac: '85371000',
        unit: 'PCS',
        salePrice: 28500,
        purchasePrice: 21000,
        gstRate: 18,
        stockQty: 24,
        reorderLevel: 8,
        batchNumber: 'B26-09',
        imageUrl: '/src/assets/images/catalog_servo_controller_1797538944937.jpg',
        warehouseId: mainWh.id,
      },
      {
        orgId: org1.id,
        type: 'goods',
        name: 'Zebra-Class 2D Industrial Barcode Scanner',
        sku: 'POS-SCN-2D',
        barcode: '8901425001028',
        hsnSac: '84716050',
        unit: 'PCS',
        salePrice: 7400,
        purchasePrice: 5200,
        gstRate: 18,
        stockQty: 42,
        reorderLevel: 10,
        batchNumber: 'B26-11',
        imageUrl: '/src/assets/images/catalog_barcode_scanner_1797538943841.jpg',
        warehouseId: mainWh.id,
      },
      {
        orgId: org1.id,
        type: 'goods',
        name: '80mm Thermal POS Receipt Printer',
        sku: 'POS-PRT-80',
        barcode: '8901425001035',
        hsnSac: '84433290',
        unit: 'PCS',
        salePrice: 6800,
        purchasePrice: 4600,
        gstRate: 18,
        stockQty: 6,
        reorderLevel: 10,
        batchNumber: 'B26-10',
        imageUrl: '/src/assets/images/catalog_thermal_printer_1797538943993.jpg',
        warehouseId: mainWh.id,
      },
      {
        orgId: org1.id,
        type: 'goods',
        name: 'Precision Helical Gear Assembly',
        sku: 'MCH-GR-440',
        barcode: '8901425001042',
        hsnSac: '84834000',
        unit: 'SET',
        salePrice: 12400,
        purchasePrice: 8900,
        gstRate: 18,
        stockQty: 35,
        reorderLevel: 12,
        warehouseId: mainWh.id,
      },
      {
        orgId: org1.id,
        type: 'goods',
        name: '58mm Thermal Paper Roll (Pack of 20)',
        sku: 'CON-TPR-58',
        barcode: '8901425001059',
        hsnSac: '48119099',
        unit: 'BOX',
        salePrice: 950,
        purchasePrice: 620,
        gstRate: 12,
        stockQty: 120,
        reorderLevel: 25,
        warehouseId: mainWh.id,
      },
      {
        orgId: org1.id,
        type: 'service',
        name: 'Annual CNC Calibration & AMC Support',
        sku: 'SRV-AMC-12M',
        barcode: '8901425001066',
        hsnSac: '998719',
        unit: 'YR',
        salePrice: 18000,
        purchasePrice: 0,
        gstRate: 18,
        trackInventory: false,
        stockQty: 0,
        reorderLevel: 0,
        showInStore: true,
      },
    ])
    .returning();

  await db.insert(stockMovements).values([
    {
      orgId: org1.id,
      itemId: seededItems[0].id,
      warehouseId: mainWh.id,
      qtyDelta: 24,
      reason: 'Opening Stock Batch B26-09',
      referenceType: 'opening',
      createdBy: 'system',
    },
    {
      orgId: org1.id,
      itemId: seededItems[2].id,
      warehouseId: mainWh.id,
      qtyDelta: 6,
      reason: 'Opening Stock (Low Inventory Alert Active)',
      referenceType: 'opening',
      createdBy: 'system',
    },
  ]);

  async function insertSeedInvoice(cfg: {
    num: string;
    partyId: number;
    posCode: string;
    supplyType?: 'regular' | 'sez_with_lut';
    status: string;
    issueDaysAgo: number;
    dueDaysOffset: number;
    paidRatio: number;
    lines: Array<{ itemIdx: number; qty: number }>;
    withEInvoice?: boolean;
    withEWayBill?: boolean;
  }) {
    const lineInputs = cfg.lines.map((l) => {
      const it = seededItems[l.itemIdx];
      return {
        itemId: it.id,
        name: it.name,
        hsnSac: it.hsnSac,
        quantity: l.qty,
        unit: it.unit,
        unitPrice: it.salePrice,
        gstRate: it.gstRate,
        cessRate: it.cessRate,
        taxTreatment: it.taxTreatment as 'taxable',
      };
    });
    const calc = calculateInvoiceTotals({
      supplierStateCode: orgStateCode,
      placeOfSupplyCode: cfg.posCode,
      supplyType: cfg.supplyType ?? 'regular',
      items: lineInputs,
    });
    const amountPaid = Math.round(calc.grandTotal * cfg.paidRatio * 100) / 100;
    const balanceDue = Math.max(0, Math.round((calc.grandTotal - amountPaid) * 100) / 100);
    const issueDate = isoDaysAgo(cfg.issueDaysAgo);
    const dueDate = cfg.dueDaysOffset >= 0 ? isoDaysAhead(cfg.dueDaysOffset) : isoDaysAgo(Math.abs(cfg.dueDaysOffset));

    const [inv] = await db
      .insert(invoices)
      .values({
        orgId: org1.id,
        branchId: mainBranch.id,
        partyId: cfg.partyId,
        invoiceNumber: cfg.num,
        seriesPrefix: prefix,
        financialYear: fy,
        docKind: 'invoice',
        status: cfg.status,
        issueDate,
        dueDate,
        placeOfSupplyCode: cfg.posCode,
        supplyType: cfg.supplyType ?? 'regular',
        taxableSubtotal: calc.taxableSubtotal,
        cgstTotal: calc.cgstTotal,
        sgstTotal: calc.sgstTotal,
        utgstTotal: calc.utgstTotal,
        igstTotal: calc.igstTotal,
        cessTotal: calc.cessTotal,
        totalTax: calc.totalTax,
        grandTotal: calc.grandTotal,
        amountPaid,
        balanceDue,
        templateId: 'indigo-executive',
        notes: org1.defaultNotes,
        terms: org1.defaultTerms,
        isFinalized: cfg.status !== 'draft',
        eInvoice: cfg.withEInvoice
          ? {
              irn: crypto.createHash('sha256').update(cfg.num).digest('hex'),
              ackNo: '112610048291042',
              ackDate: new Date().toISOString(),
              signedQr: `IRN:${cfg.num}|GSTIN:${orgGstin || 'URP'}|TOT:${calc.grandTotal}`,
              status: 'generated',
            }
          : null,
        eWayBill: cfg.withEWayBill
          ? {
              ewbNo: '341008942117',
              ewbDate: issueDate,
              validUpto: isoDaysAhead(3),
              transporterName: 'SafeExpress Logistics India',
              transporterId: '29AABCS9999K1Z5',
              vehicleNo: 'KA01MX8421',
              distanceKm: 840,
              transportMode: 'Road',
            }
          : null,
        createdBy: email || 'admin@company.in',
      })
      .returning();

    await db.insert(invoiceItems).values(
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
    );
    return inv;
  }

  const fyCode = fy.slice(2).replace('-', '');
  const inv1 = await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0001`,
    partyId: cust1.id,
    posCode: '29',
    status: 'paid',
    issueDaysAgo: 25,
    dueDaysOffset: -10,
    paidRatio: 1,
    lines: [{ itemIdx: 0, qty: 2 }, { itemIdx: 5, qty: 1 }],
    withEInvoice: true,
  });

  const inv2 = await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0002`,
    partyId: cust2.id,
    posCode: '27',
    status: 'partial',
    issueDaysAgo: 18,
    dueDaysOffset: -3,
    paidRatio: 0.5,
    lines: [{ itemIdx: 3, qty: 4 }, { itemIdx: 0, qty: 1 }],
    withEInvoice: true,
    withEWayBill: true,
  });

  const inv3 = await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0003`,
    partyId: cust3.id,
    posCode: '07',
    status: 'overdue',
    issueDaysAgo: 24,
    dueDaysOffset: -9,
    paidRatio: 0,
    lines: [{ itemIdx: 1, qty: 5 }, { itemIdx: 2, qty: 3 }],
  });

  const inv4 = await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0004`,
    partyId: cust1.id,
    posCode: '29',
    status: 'viewed',
    issueDaysAgo: 4,
    dueDaysOffset: 3,
    paidRatio: 0,
    lines: [{ itemIdx: 1, qty: 4 }, { itemIdx: 4, qty: 6 }],
  });

  await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0005`,
    partyId: cust4.id,
    posCode: '33',
    supplyType: 'sez_with_lut',
    status: 'sent',
    issueDaysAgo: 1,
    dueDaysOffset: 14,
    paidRatio: 0,
    lines: [{ itemIdx: 0, qty: 3 }],
  });

  await insertSeedInvoice({
    num: `${prefix}/${fyCode}/0006`,
    partyId: cust2.id,
    posCode: '27',
    status: 'draft',
    issueDaysAgo: 0,
    dueDaysOffset: 15,
    paidRatio: 0,
    lines: [{ itemIdx: 3, qty: 2 }],
  });

  await db.insert(payments).values([
    {
      orgId: org1.id,
      partyId: cust1.id,
      invoiceId: inv1.id,
      paymentNumber: 'PAY-0001',
      paymentDate: isoDaysAgo(12),
      amount: inv1.grandTotal,
      mode: 'upi',
      reference: 'UPI/432198012344',
      status: 'completed',
    },
    {
      orgId: org1.id,
      partyId: cust2.id,
      invoiceId: inv2.id,
      paymentNumber: 'PAY-0002',
      paymentDate: isoDaysAgo(5),
      amount: inv2.amountPaid,
      mode: 'bank_transfer',
      reference: 'NEFT-BANK20261210',
      status: 'completed',
    },
  ]);

  await db.insert(paymentLinks).values([
    {
      orgId: org1.id,
      invoiceId: inv3.id,
      token: `pay-${crypto.randomBytes(8).toString('hex')}`,
      provider: 'payu',
      amount: inv3.grandTotal,
      status: 'created',
    },
    {
      orgId: org1.id,
      invoiceId: inv4.id,
      token: `pay-${crypto.randomBytes(8).toString('hex')}`,
      provider: 'zoho_payments',
      amount: inv4.grandTotal,
      status: 'created',
    },
  ]);

  await db.insert(quotes).values([
    {
      orgId: org1.id,
      partyId: cust1.id,
      quoteNumber: 'QT-0001',
      kind: 'estimate',
      status: 'sent',
      issueDate: isoDaysAgo(3),
      expiryDate: isoDaysAhead(15),
      placeOfSupplyCode: '29',
      items: [
        { name: 'Axis-4D CNC Servo Controller', hsnSac: '85371000', quantity: 4, unit: 'PCS', unitPrice: 28500, gstRate: 18 },
      ],
      subtotal: 114000,
      totalTax: 20520,
      grandTotal: 134520,
      notes: `Valid for 15 days. Delivery ex-works ${city}.`,
    },
    {
      orgId: org1.id,
      partyId: cust3.id,
      quoteNumber: 'PI-0002',
      kind: 'proforma',
      status: 'accepted',
      issueDate: isoDaysAgo(6),
      expiryDate: isoDaysAhead(10),
      placeOfSupplyCode: '07',
      items: [
        { name: 'Zebra-Class 2D Industrial Barcode Scanner', hsnSac: '84716050', quantity: 10, unit: 'PCS', unitPrice: 7400, gstRate: 18 },
      ],
      subtotal: 74000,
      totalTax: 13320,
      grandTotal: 87320,
      notes: '50% advance against Proforma.',
    },
  ]);

  await db.insert(recurringRules).values([
    {
      orgId: org1.id,
      partyId: cust1.id,
      profileName: 'Aether Monthly AMC Retainer',
      frequency: 'monthly',
      intervalDays: 30,
      nextRunDate: isoDaysAhead(5),
      autoSend: true,
      status: 'active',
      templatePayload: {
        items: [{ itemId: seededItems[5].id, name: 'Annual CNC Calibration & AMC Support', hsnSac: '998719', quantity: 1, unitPrice: 18000, gstRate: 18 }],
      },
    },
  ]);

  await db.insert(creditDebitNotes).values({
    orgId: org1.id,
    partyId: cust2.id,
    invoiceId: inv2.id,
    noteNumber: 'CN-0001',
    kind: 'credit_note',
    reason: 'Returned 1 defective gear unit',
    issueDate: isoDaysAgo(4),
    placeOfSupplyCode: '27',
    items: [{ name: 'Precision Helical Gear Assembly', hsnSac: '84834000', quantity: 1, unitPrice: 12400, gstRate: 18 }],
    subtotal: 12400,
    totalTax: 2232,
    grandTotal: 14632,
    settlementType: 'adjust',
    status: 'issued',
  });

  await db.insert(purchases).values([
    {
      orgId: org1.id,
      vendorId: vend1.id,
      docNumber: 'PB-2627-001',
      kind: 'purchase_bill',
      status: 'received',
      issueDate: isoDaysAgo(14),
      dueDate: isoDaysAhead(16),
      placeOfSupplyCode: '29',
      itcEligible: true,
      items: [{ name: 'Precision Alloy Stock Lot', hsnSac: '7228', quantity: 10, unitPrice: 4500, gstRate: 18 }],
      subtotal: 45000,
      totalTax: 8100,
      grandTotal: 53100,
      amountPaid: 53100,
      notes: 'Input Tax Credit verified against GSTR-2B',
    },
    {
      orgId: org1.id,
      vendorId: vend2.id,
      docNumber: 'PO-2627-002',
      kind: 'purchase_order',
      status: 'ordered',
      issueDate: isoDaysAgo(2),
      dueDate: isoDaysAhead(12),
      placeOfSupplyCode: '27',
      itcEligible: true,
      items: [{ name: '80mm Thermal Print Heads', hsnSac: '8443', quantity: 20, unitPrice: 1800, gstRate: 18 }],
      subtotal: 36000,
      totalTax: 6480,
      grandTotal: 42480,
      amountPaid: 0,
    },
  ]);

  await db.insert(expenses).values([
    {
      orgId: org1.id,
      vendorId: vend1.id,
      partyId: cust1.id,
      category: 'On-site Installation Travel',
      expenseDate: isoDaysAgo(5),
      amount: 4200,
      gstAmount: 210,
      isBillable: true,
      receiptName: 'travel_receipt.pdf',
      notes: 'Engineer visit to client facility',
    },
  ]);

  const [proj] = await db
    .insert(projects)
    .values({
      orgId: org1.id,
      partyId: cust1.id,
      name: 'CNC Line Firmware Integration',
      hourlyRate: 2200,
      status: 'active',
    })
    .returning();

  await db.insert(timeEntries).values([
    {
      orgId: org1.id,
      projectId: proj.id,
      taskName: 'Modbus RTU PLC Commissioning',
      durationMinutes: 180,
      billable: true,
      notes: 'Completed safety interlock calibration',
    },
  ]);

  await db.insert(shareLinks).values([
    {
      orgId: org1.id,
      docType: 'invoice',
      docId: inv4.id,
      token: `inv-share-${crypto.randomBytes(6).toString('hex')}`,
      viewCount: 2,
      lastViewedAt: new Date(),
    },
  ]);

  await db.insert(emailLogs).values([
    {
      orgId: org1.id,
      invoiceId: inv4.id,
      partyId: cust1.id,
      templateEvent: 'invoice_sent',
      recipientEmail: cust1.email,
      subject: `Invoice ${inv4.invoiceNumber} from ${tradeName}`,
      status: 'opened',
      provider: 'sandbox',
      providerMessageId: `msg_${crypto.randomBytes(6).toString('hex')}`,
      trackingId: crypto.randomBytes(8).toString('hex'),
      openCount: 2,
      clickCount: 1,
      sentAt: new Date(Date.now() - 86400 * 1000 * 2),
      openedAt: new Date(Date.now() - 86400 * 1000 * 1),
    },
  ]);

  await db.insert(emailJobs).values([
    {
      orgId: org1.id,
      invoiceId: inv4.id,
      partyId: cust1.id,
      jobType: 'reminder',
      offsetDays: 0,
      scheduledFor: new Date(Date.now() + 86400 * 1000 * 3),
      status: 'pending',
    },
  ]);

  await db.insert(storeOrders).values({
    orgId: org1.id,
    orderNumber: 'ORD-1001',
    customerName: 'Prakash Electricals',
    customerPhone: '+91 97400 22311',
    customerEmail: 'orders@prakashelectricals.in',
    customerGstin: validGstin('29AABCP4122R1Z'),
    shippingAddress: `SP Road, ${city}`,
    items: [{ itemId: seededItems[1].id, name: seededItems[1].name, qty: 2, price: 7400, gstRate: 18 }],
    totalAmount: 17464,
    status: 'pending',
  });

  await db.insert(notifications).values([
    {
      orgId: org1.id,
      userId: dbUserId,
      title: 'Welcome to VyaparFlow Commercial Trial',
      message: `${planId.toUpperCase()} 14-day trial active with sample GST catalog loaded.`,
      category: 'success',
      linkView: 'billing',
    },
    {
      orgId: org1.id,
      userId: dbUserId,
      title: 'Low Stock Alert',
      message: '80mm Thermal POS Receipt Printer is down to 6 PCS (reorder level: 10).',
      category: 'warning',
      linkView: 'inventory',
    },
  ]);

  await db.insert(auditLogs).values({
    orgId: org1.id,
    actorEmail: email || 'system',
    actorRole: 'Admin',
    action: 'COMMERCIAL_ORG_PROVISIONED',
    entityType: 'organization',
    entityId: String(org1.id),
    details: { planId, billingCycle, gstin: orgGstin || 'Unregistered', sampleData: true },
  });
}
