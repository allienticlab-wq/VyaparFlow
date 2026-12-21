import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  Printer,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  loginWithEmailPassword,
  registerWithEmailPassword,
  signInWithGoogle,
  type CommercialRegisterPayload,
} from '../lib/firebase.ts';
import { formatINR, validateGSTIN } from '../shared/gst.ts';
import {
  getPlanById,
  getPlanPriceInr,
  SUBSCRIPTION_PLANS,
  type BillingCycle,
  type PlanId,
} from '../shared/plans.ts';
import type { Organization, Party } from '../types/app.ts';
import { FreeInvoiceGeneratorModal } from './FreeInvoiceGeneratorModal.tsx';
import { INVOICE_TEMPLATES, InvoicePreviewSheet, type PreviewDocumentData } from './InvoicePreviewTemplates.tsx';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Input } from './ui/primitives.tsx';

export interface PendingGoogleOnboarding {
  businessName: string;
  legalName?: string;
  gstin?: string;
  city?: string;
  phone?: string;
  upiVpa?: string;
  planId: PlanId;
  billingCycle: BillingCycle;
  includeDemoData?: boolean;
}

type FeatureSuiteKey = 'billing' | 'einvoice' | 'inventory' | 'payments' | 'import' | 'reports';

const FEATURE_SUITE_TABS: Array<{
  id: FeatureSuiteKey;
  label: string;
  index: string;
  title: string;
  description: string;
  bullets: string[];
  image: string;
  imageAlt: string;
  statLabel: string;
  statValue: string;
}> = [
  {
    id: 'billing',
    label: '10-Sec Billing',
    index: '01.',
    title: 'Generate GST tax invoices, proformas, and delivery challans in seconds.',
    description:
      'Auto-detect CGST, SGST, IGST, or UTGST from buyer GSTIN, attach pre-filled UPI QR codes, and dispatch PDFs straight to customer WhatsApp or Email.',
    bullets: [
      '10 switchable A4, A5, Export, and 80mm thermal receipt layouts',
      '1-click convert from Estimate, Proforma, or Delivery Challan to Tax Invoice',
      'Round-off adjustments, bill-level discounts, TDS/TCS, and digital signature',
    ],
    image: '/src/assets/images/hero_commercial_finance_1797543016008.jpg',
    imageAlt: 'VyaparFlow GST invoice drafting and tax calculation workspace',
    statLabel: 'Average invoice creation',
    statValue: '< 10 sec',
  },
  {
    id: 'einvoice',
    label: 'e-Invoice & E-Way',
    index: '02.',
    title: 'Direct NIC IRP e-Invoicing with IRN QR and instant E-Way Bills.',
    description:
      'Validate HSN codes, buyer GSTIN checksums, and transport distance before submitting to the GST IRP portal — avoiding rejected consignments.',
    bullets: [
      'One-click IRN, Acknowledgement Number, and signed QR embedded onto PDF',
      'Automatic E-Way Bill generation with transporter ID & vehicle tracking',
      'Compliant 24-hour cancellation window and export/SEZ LUT handling',
    ],
    image: '/src/assets/images/catalog_servo_controller_1797538944937.jpg',
    imageAlt: 'Industrial shipment hardware ready for e-Invoice and E-Way dispatch',
    statLabel: 'Pre-submission validation',
    statValue: '100% GSTIN & HSN',
  },
  {
    id: 'inventory',
    label: 'Inventory & POS',
    index: '03.',
    title: 'Multi-warehouse stock control paired with barcode-fast counter billing.',
    description:
      'Track batch numbers, serial numbers, and reorder levels across depots while running offline-capable retail POS counters with 58mm/80mm thermal print.',
    bullets: [
      'Real-time stock-in/out ledger synced automatically with invoices and purchases',
      'USB/Bluetooth barcode scanning with split Cash, Card, and UPI settlement',
      'Offline counter queue syncs automatically when shop connectivity returns',
    ],
    image: '/src/assets/images/indian_retail_billing_counter_1797577379773.jpg',
    imageAlt: 'Modern Indian retail billing counter with tablet POS, scanner, and thermal printer',
    statLabel: 'POS offline resilience',
    statValue: 'Zero downtime',
  },
  {
    id: 'payments',
    label: 'Payments & WhatsApp',
    index: '04.',
    title: 'Collect faster using PayU India, Zoho Payments, UPI QR, and WhatsApp.',
    description:
      'Every shared invoice includes a secure self-service Client Portal view and direct online checkout so buyers settle balances without follow-up calls.',
    bullets: [
      'Instant WhatsApp message dispatch with formatted amount & payment link',
      'Native PayU India and Zoho Payments SDK checkout with live settlement sync',
      'Automated email reminder cadence before and after invoice due dates',
    ],
    image: '/src/assets/images/hero_commercial_finance_1797543016008.jpg',
    imageAlt: 'Digital payment reconciliation and automated customer reminders',
    statLabel: 'Online settlement modes',
    statValue: 'UPI · Cards · NetBanking',
  },
  {
    id: 'import',
    label: 'Bulk Import & Store',
    index: '05.',
    title: 'Onboard catalogs via Excel/CSV and launch your digital B2B storefront.',
    description:
      'Migrate existing item lists, party ledgers, and opening balances in minutes, and publish your live catalog URL so buyers place repeat orders 24/7.',
    bullets: [
      'Smart CSV/Excel parser for customers, HSN items, and opening stock quantities',
      'Shareable Online Storefront that converts customer carts into sales orders',
      'Full organization JSON/CSV backup and multi-branch entity switching',
    ],
    image: '/src/assets/images/catalog_barcode_scanner_1797538943841.jpg',
    imageAlt: 'Catalog digitization with barcode hardware and online storefront sync',
    statLabel: 'Catalog migration time',
    statValue: 'Under 5 min',
  },
  {
    id: 'reports',
    label: 'GSTR-1/3B & Tally',
    index: '06.',
    title: 'Portal-ready GSTR-1 JSON, GSTR-3B ITC summaries, and Tally XML exports.',
    description:
      'Eliminate month-end CA scramble with real-time B2B/B2C tax tables, HSN summaries, customer aging buckets, P&L statements, and Tally vouchers.',
    bullets: [
      'Download clean GSTR-1 JSON/CSV tables grouped by B2B, B2CL, B2CS, and CDNR',
      'Track Input Tax Credit (ITC) from vendor purchase bills and expenses',
      'Export formatted Tally XML vouchers and party-wise account statements',
    ],
    image: '/src/assets/images/catalog_thermal_printer_1797538943993.jpg',
    imageAlt: 'Automated accounting summaries and print-ready tax filings',
    statLabel: 'CA-ready exports',
    statValue: 'GSTR · P&L · Tally XML',
  },
];

const DOCUMENT_TYPES = [
  { name: 'GST Tax Invoices', code: 'INV', detail: 'B2B, B2C, SEZ, Export LUT & Reverse Charge billing' },
  { name: 'Proforma & Estimates', code: 'PI / QT', detail: 'Client-approved quotes that convert to tax invoices in 1 click' },
  { name: 'Delivery Challans', code: 'DC', detail: 'Goods dispatch slips with instant E-Way Bill & invoice conversion' },
  { name: 'Purchase Orders', code: 'PO', detail: 'Vendor procurement orders linked directly to warehouse stock-in' },
  { name: 'Credit & Debit Notes', code: 'CN / DN', detail: 'GST-adjusted returns and CDNR entries synced into GSTR-1' },
  { name: 'Recurring Retainers', code: 'REC', detail: 'Scheduled weekly, monthly, or annual auto-invoicing & emails' },
];

const COMPARISON_ROWS: Array<{
  feature: string;
  starter: string;
  growth: string;
  enterprise: string;
}> = [
  { feature: 'Monthly GST Invoices', starter: 'Up to 150', growth: 'Up to 1,500', enterprise: 'Unlimited' },
  { feature: 'Businesses / Entities', starter: '1 Business', growth: 'Up to 3', enterprise: 'Up to 15' },
  { feature: 'Branch GSTINs & Warehouses', starter: '1 Branch / 1 Depot', growth: '5 Branches / 5 Depots', enterprise: '25 Branches / 25 Depots' },
  { feature: 'Team Users & Permissions', starter: '2 Users', growth: '10 Users', enterprise: 'Unlimited' },
  { feature: 'PayU & Zoho Payments SDKs', starter: 'Included', growth: 'Included', enterprise: 'Included + Custom Salt Vault' },
  { feature: 'NIC IRP e-Invoicing & E-Way Bills', starter: '—', growth: 'Included', enterprise: 'Included' },
  { feature: 'Offline POS & Thermal Print', starter: '—', growth: 'Included', enterprise: 'Multi-Counter Sync' },
  { feature: 'Automated SMTP / Resend Emails', starter: 'Manual Send', growth: 'Auto-Reminders', enterprise: 'Auto-Reminders + Custom Domain' },
  { feature: 'GSTR-1, GSTR-3B & Tally XML', starter: 'JSON & CSV', growth: 'JSON, CSV & Excel', enterprise: 'Full Suite + Tally XML' },
];

const FAQ_ITEMS = [
  {
    q: 'How fast can I generate my first GST invoice and UPI QR?',
    a: 'Under 2 minutes from signup. Enter your business trade name and optional 15-digit GSTIN (auto-verified with state code), add or import an item, and issue an invoice with pre-filled CGST/SGST/IGST math and a live UPI QR code.',
  },
  {
    q: 'Do my customers get their own login portal to download invoices and pay?',
    a: 'Yes. Every customer can sign in through the dedicated Client Portal using their registered Email or GSTIN and a PIN you set in Parties, or open a protected direct link to download PDFs, export account statements, and pay via PayU, Zoho Payments, or UPI.',
  },
  {
    q: 'Can I share invoices directly on WhatsApp and Email?',
    a: 'Yes. Every Tax Invoice, Quote, Proforma, Delivery Challan, and Credit Note supports 1-click WhatsApp dispatch with formatted invoice summaries alongside SMTP or Resend branded emails and open tracking.',
  },
  {
    q: 'Does POS billing keep working if shop internet disconnects?',
    a: 'Yes. The POS Fast Billing counter works offline and queues thermal 58mm/80mm bills locally in your browser, syncing automatically to your cloud ledger as soon as connectivity resumes.',
  },
  {
    q: 'How do I file GST returns or send data to my Chartered Accountant?',
    a: 'Open Reports & GSTR-1/3B to download GSTR-1 JSON/CSV, GSTR-3B Input Tax Credit summaries, customer aging schedules, P&L reports, and Tally XML vouchers in one click.',
  },
];

const SAMPLE_ORG: Organization = {
  id: 1,
  name: 'Vanguard Industrial Supplies',
  legalName: 'Vanguard Industrial Supplies Pvt Ltd',
  slug: 'vanguard-industrial',
  gstin: '29AABCV8421M1Z4',
  pan: 'AABCV8421M',
  stateCode: '29',
  address: '42 Peenya Industrial Area Phase II',
  city: 'Bengaluru',
  pincode: '560058',
  phone: '+91 80 4128 9000',
  email: 'billing@vanguardindustrial.in',
  website: 'vanguardindustrial.in',
  logoUrl: '/src/assets/images/kaveri_brand_logo_1797538941669.jpg',
  brandColor: '#4f46e5',
  upiVpa: 'vanguard@okicici',
  upiPayeeName: 'Vanguard Industrial Supplies',
  bankDetails: {
    bankName: 'ICICI Bank Ltd',
    accountNo: '004205009182',
    ifsc: 'ICIC0000042',
    branch: 'Peenya Industrial Branch',
  },
  isComposition: false,
  eInvoiceEnabled: true,
  eInvoiceThresholdCr: 5,
  defaultCurrency: 'INR',
  defaultNotes: 'Thank you for your business. Subject to Bengaluru jurisdiction.',
  defaultTerms: '100% payment due within 15 days. Interest @18% p.a. beyond due date.',
  signatureName: 'Authorized Signatory',
  invoiceTemplate: 'indigo-executive',
  reminderConfig: { enabled: true, offsets: [-3, 0, 7], quietHoursStart: 21, quietHoursEnd: 8, maxPerMinute: 30 },
  currenciesConfig: [{ code: 'INR', symbol: '₹', rateToInr: 1 }],
};

const SAMPLE_PARTY_INTRA: Party = {
  id: 101,
  orgId: 1,
  kind: 'customer',
  name: 'Rajesh Kulkarni',
  companyName: 'Kaveri Precision Tools Pvt Ltd',
  gstin: '29AABCK7742B1Z9',
  pan: 'AABCK7742B',
  stateCode: '29',
  gstTreatment: 'regular',
  billingAddress: 'Plot 18, Bommasandra Industrial Estate, Bengaluru 560099',
  shippingAddress: 'Plot 18, Bommasandra Industrial Estate, Bengaluru 560099',
  email: 'accounts@kaveritools.in',
  phone: '+91 98450 22190',
  contacts: [],
  paymentTermsDays: 15,
  openingBalance: 0,
  creditLimit: 500000,
  remindersEnabled: true,
  portalToken: 'demo-preview',
};

const SAMPLE_PARTY_INTER: Party = {
  ...SAMPLE_PARTY_INTRA,
  companyName: 'Deccan Automation Systems LLP',
  gstin: '27AABCD4418K1Z2',
  pan: 'AABCD4418K',
  stateCode: '27',
  billingAddress: 'Bhosari MIDC Sector 7, Pune, Maharashtra 411026',
  shippingAddress: 'Bhosari MIDC Sector 7, Pune, Maharashtra 411026',
};

export const CommercialLandingPage: React.FC<{
  onSetPendingGoogleOnboarding: (payload: PendingGoogleOnboarding | null) => void;
  onOpenClientPortal?: () => void;
}> = ({ onSetPendingGoogleOnboarding, onOpenClientPortal }) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [signInOpen, setSignInOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [regStep, setRegStep] = useState<1 | 2 | 3>(1);

  // Landing interactive states
  const [heroEmail, setHeroEmail] = useState('');
  const [heroStudioTab, setHeroStudioTab] = useState<'invoice' | 'einvoice' | 'pos'>('invoice');
  const [activeFeatureTab, setActiveFeatureTab] = useState<FeatureSuiteKey>('billing');
  const [previewTemplateId, setPreviewTemplateId] = useState<string>('indigo-executive');
  const [previewInterState, setPreviewInterState] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [freeGeneratorOpen, setFreeGeneratorOpen] = useState(false);
  const [infoModal, setInfoModal] = useState<'contact' | 'privacy' | 'terms' | null>(null);

  // Sign In state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Registration Wizard state
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('growth');
  const [regCycle, setRegCycle] = useState<BillingCycle>('annual');
  const [businessName, setBusinessName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [upiVpa, setUpiVpa] = useState('');
  const [includeDemoData, setIncludeDemoData] = useState(false);

  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  const gstStatus = useMemo(() => {
    const trimmed = gstin.trim();
    if (!trimmed) return null;
    return validateGSTIN(trimmed);
  }, [gstin]);

  const activePlanObj = getPlanById(selectedPlan);
  const activePrice = getPlanPriceInr(selectedPlan, regCycle);
  const activeFeature = FEATURE_SUITE_TABS.find((t) => t.id === activeFeatureTab) ?? FEATURE_SUITE_TABS[0]!;

  const sampleDoc: PreviewDocumentData = useMemo(
    () => ({
      invoiceNumber: 'VF-26/0142',
      issueDate: '2026-12-17',
      dueDate: '2027-01-01',
      currency: 'INR',
      placeOfSupplyCode: previewInterState ? '27' : '29',
      supplyType: 'regular',
      pricingMode: 'exclusive',
      isRcm: false,
      isComposition: false,
      billDiscountType: 'percent',
      billDiscountValue: 0,
      shippingCharges: 450,
      shippingGstRate: 18,
      adjustment: 0,
      tdsRate: 0,
      tcsRate: 0,
      notes: SAMPLE_ORG.defaultNotes,
      terms: SAMPLE_ORG.defaultTerms,
      templateId: previewTemplateId,
      eInvoice: {
        irn: '9f84b2c1a0e4471892cd0f12b8e571a43c9281d7710a',
        ackNo: '1126492018475',
        status: 'generated',
      },
      items: [
        {
          name: 'Industrial Barcode Scanner Pro (2D)',
          description: 'USB/Bluetooth cordless inventory scanner',
          hsnSac: '847160',
          quantity: 4,
          unit: 'PCS',
          unitPrice: 4200,
          gstRate: 18,
        },
        {
          name: '80mm Auto-Cutter Thermal Printer',
          description: 'High-speed GST counter printer',
          hsnSac: '844332',
          quantity: 2,
          unit: 'PCS',
          unitPrice: 7800,
          gstRate: 18,
        },
      ],
    }),
    [previewInterState, previewTemplateId],
  );

  const openTrialFlow = (planId: PlanId = 'growth', cycle: BillingCycle = billingCycle, prefillEmail?: string) => {
    setSelectedPlan(planId);
    setRegCycle(cycle);
    if (prefillEmail && prefillEmail.trim()) {
      setWorkEmail(prefillEmail.trim());
    }
    setRegStep(1);
    setSignInOpen(false);
    setRegisterOpen(true);
  };

  const handleHeroQuickStart = (e: React.FormEvent) => {
    e.preventDefault();
    openTrialFlow('growth', billingCycle, heroEmail);
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      onSetPendingGoogleOnboarding(null);
      await loginWithEmailPassword(loginEmail.trim(), loginPassword);
      toast.success('Signed in to your workspace');
      setSignInOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignInOnly = async () => {
    setAuthBusy(true);
    try {
      onSetPendingGoogleOnboarding(null);
      await signInWithGoogle();
      toast.success('Signed in with Google');
      setSignInOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStep2Next = (e: React.FormEvent) => {
    e.preventDefault();
    if (businessName.trim().length < 2) {
      toast.error('Please enter your Business Trade Name.');
      return;
    }
    if (gstin.trim() && gstStatus && !gstStatus.valid) {
      toast.error(gstStatus.error || 'Please enter a valid 15-character GSTIN or leave it blank.');
      return;
    }
    setRegStep(3);
  };

  const handleCompleteEmailRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (fullName.trim().length < 2) {
      toast.error('Please enter your full name.');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    setAuthBusy(true);
    try {
      onSetPendingGoogleOnboarding(null);
      const payload: CommercialRegisterPayload = {
        name: fullName.trim(),
        email: workEmail.trim(),
        password,
        phone: phone.trim() || undefined,
        businessName: businessName.trim(),
        legalName: legalName.trim() || `${businessName.trim()} Pvt Ltd`,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : '',
        city: city.trim() || 'Bengaluru',
        upiVpa: upiVpa.trim() || 'billing@okicici',
        planId: selectedPlan,
        billingCycle: regCycle,
        includeDemoData,
      };
      await registerWithEmailPassword(payload);
      toast.success(`Welcome to VyaparFlow! Your 14-day ${activePlanObj.name} trial is ready.`);
      setRegisterOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCompleteGoogleRegistration = async () => {
    setAuthBusy(true);
    try {
      onSetPendingGoogleOnboarding({
        businessName: businessName.trim(),
        legalName: legalName.trim() || `${businessName.trim()} Pvt Ltd`,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : '',
        city: city.trim() || 'Bengaluru',
        phone: phone.trim() || undefined,
        upiVpa: upiVpa.trim() || 'billing@okicici',
        planId: selectedPlan,
        billingCycle: regCycle,
        includeDemoData,
      });
      await signInWithGoogle();
      setRegisterOpen(false);
    } catch (err) {
      onSetPendingGoogleOnboarding(null);
      toast.error(err instanceof Error ? err.message : 'Google registration failed');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/90 print:hidden">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 h-16">
          {/* Zone 1: Crisp Brand Emblem + Wordmark */}
          <a
            href="#top"
            className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6h16M4 12h10M4 18h14" />
              </svg>
            </span>
            <span>VyaparFlow</span>
          </a>

          {/* Zone 2: 5 Concise Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#features" className="hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#templates" className="hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white whitespace-nowrap shrink-0">
              Templates
            </a>
            <a href="#pricing" className="hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white whitespace-nowrap shrink-0">
              Pricing
            </a>
            {onOpenClientPortal && (
              <button
                type="button"
                onClick={onOpenClientPortal}
                className="hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Client Portal
              </button>
            )}
            <button
              type="button"
              onClick={() => setSignInOpen(true)}
              className="hover:text-slate-950 hover:underline underline-offset-4 dark:hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="flex items-center gap-3 shrink-0">
            {onOpenClientPortal && (
              <button
                type="button"
                onClick={onOpenClientPortal}
                className="md:hidden text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
              >
                Client Portal
              </button>
            )}
            <button
              type="button"
              onClick={() => setSignInOpen(true)}
              className="md:hidden text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              Sign In
            </button>
            <Button size="md" onClick={() => openTrialFlow('growth', billingCycle)} className="whitespace-nowrap shrink-0 shadow-sm">
              <span>Get Started Free</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* Hero Split: Atmospheric Canvas + Obsidian Product Studio */}
      <section
        id="top"
        className="relative overflow-hidden bg-gradient-to-b from-indigo-50/75 via-slate-50/50 to-white dark:from-indigo-950/35 dark:via-slate-950 dark:to-slate-950 pt-10 pb-14 lg:pt-16 lg:pb-20 print:hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-[0.32] dark:opacity-[0.14]"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(99,102,241,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.12) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div className="relative mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                GST Billing, Inventory &amp; Payments for Indian Businesses
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.06] text-balance"
                style={{ fontSize: 'clamp(2.35rem, 4.1vw, 3.65rem)' }}
              >
                Create GST invoices in under 10 seconds.
              </h1>
              <p className="mt-4 text-base sm:text-[17px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Generate GST &amp; non-GST invoices, e-Invoices, e-Way Bills, and delivery challans. Share bills on WhatsApp or Email, track warehouse stock, and collect instantly via PayU, Zoho Payments, or UPI QR.
              </p>

              {/* Quick Start Capture Bar */}
              <form onSubmit={handleHeroQuickStart} className="mt-7 flex flex-col sm:flex-row gap-2.5 max-w-lg">
                <div className="relative flex-1">
                  <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
                  <Input
                    type="email"
                    value={heroEmail}
                    onChange={(e) => setHeroEmail(e.target.value)}
                    placeholder="Enter your work email"
                    className="h-11 pl-10 bg-white shadow-xs dark:bg-slate-900"
                  />
                </div>
                <Button type="submit" size="lg" className="h-11 px-5 whitespace-nowrap shrink-0 shadow-sm">
                  <span>Start Free Trial</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </form>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                <span>14-day full access trial</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setFreeGeneratorOpen(true)}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Free Invoice Generator (No Login)
                </button>
                <span aria-hidden="true">·</span>
                <a href="#templates" className="font-semibold text-slate-700 hover:text-indigo-600 dark:text-slate-300">
                  Preview 10 Formats
                </a>
                {onOpenClientPortal && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={onOpenClientPortal}
                      className="font-semibold text-slate-800 hover:text-indigo-600 dark:text-slate-200 cursor-pointer"
                    >
                      Customer Sign-In
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Interactive Obsidian Product Preview Studio */}
            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-2xl border border-slate-800 bg-slate-950 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.3)] overflow-hidden flex flex-col justify-between">
                <div>
                  {/* Dark Studio Top Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 px-4 py-3 border-b border-slate-800">
                    <div className="inline-flex items-center gap-1 rounded-lg bg-slate-950/90 p-1 border border-slate-800">
                      {(
                        [
                          { id: 'invoice', label: 'Tax Invoice' },
                          { id: 'einvoice', label: 'e-Invoice & E-Way' },
                          { id: 'pos', label: '80mm POS Bill' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setHeroStudioTab(tab.id)}
                          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            heroStudioTab === tab.id
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">Interactive Studio</span>
                  </div>

                  <div className="p-4 sm:p-5">
                    {/* Tab 1: GST Tax Invoice + UPI QR */}
                    {heroStudioTab === 'invoice' && (
                      <div className="rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-lg">
                        <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
                          <div>
                            <div className="font-display text-sm font-bold text-slate-900">
                              Vanguard Industrial Supplies
                            </div>
                            <div className="text-[11px] font-mono text-slate-500">
                              GSTIN: 29AABCV8421M1Z4 · Bengaluru
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="font-mono text-xs font-bold text-indigo-600">
                              #VF-26/0142
                            </div>
                            <div className="text-[11px] text-slate-500">Due 01 Jan 2027</div>
                          </div>
                        </div>

                        <div className="mt-3 space-y-2 text-xs tabular-nums">
                          <div className="flex justify-between text-slate-500 pb-1 border-b border-slate-100">
                            <span>Item / HSN</span>
                            <span>Taxable + 18% GST</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-800">
                              Barcode Scanner Pro x 4 <span className="text-slate-400 font-mono">847160</span>
                            </span>
                            <span className="font-mono font-semibold text-slate-900">₹19,824.00</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-800">
                              80mm Thermal Printer x 2 <span className="text-slate-400 font-mono">844332</span>
                            </span>
                            <span className="font-mono font-semibold text-slate-900">₹18,408.00</span>
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="rounded-lg border border-slate-200 bg-white p-1 shrink-0">
                              <QrCodeCanvas
                                value="upi://pay?pa=vanguard@okicici&pn=Vanguard&am=38232&cu=INR"
                                size={60}
                                alt="UPI Payment QR"
                              />
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-900">
                                Scan &amp; Pay via UPI
                              </div>
                              <div className="text-[11px] text-slate-500">
                                PayU, Zoho &amp; WhatsApp Link Ready
                              </div>
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-[11px] text-slate-500">CGST 9% + SGST 9%</div>
                            <div className="font-display text-xl font-bold text-slate-900">
                              ₹38,232.00
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Tab 2: e-Invoice IRN & E-Way Bill */}
                    {heroStudioTab === 'einvoice' && (
                      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 text-slate-900 shadow-lg">
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-bold text-slate-900">
                            NIC IRP e-Invoice Verified
                          </span>
                          <span className="text-xs font-semibold text-emerald-700">
                            IRN Active
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-xs tabular-nums">
                          <div>
                            <div className="text-slate-500">Acknowledge No.</div>
                            <div className="font-mono font-semibold text-slate-900 mt-0.5">
                              1126492018475
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">E-Way Bill No.</div>
                            <div className="font-mono font-semibold text-slate-900 mt-0.5">
                              5412 0987 3211
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Transporter / Vehicle</div>
                            <div className="font-mono font-semibold text-slate-900 mt-0.5">
                              KA-01-MN-4821 · 120 km
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">Signed IRN Hash</div>
                            <div className="font-mono text-slate-600 mt-0.5 truncate">
                              9f84b2c1a0e4471892cd0f...
                            </div>
                          </div>
                        </div>
                        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                          <span>Auto-pushed to GSTR-1 Table 4A/6B</span>
                          <span className="font-mono font-semibold text-indigo-600">Signed QR Attached</span>
                        </div>
                      </div>
                    )}

                    {/* Tab 3: 80mm POS Retail Receipt */}
                    {heroStudioTab === 'pos' && (
                      <div className="rounded-xl border border-slate-200 bg-white p-5 font-mono text-xs space-y-2.5 text-slate-900 max-w-sm mx-auto shadow-lg">
                        <div className="text-center border-b border-dashed border-slate-300 pb-2">
                          <div className="font-bold text-sm text-slate-900">
                            KAVERI RETAIL MART
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Counter #01 · 80mm Thermal Tax Bill
                          </div>
                        </div>
                        <div className="flex justify-between">
                          <span>SKU-104 Wireless Mouse x 2</span>
                          <span>₹1,580.00</span>
                        </div>
                        <div className="flex justify-between">
                          <span>SKU-209 Thermal Paper Pack x 3</span>
                          <span>₹1,260.00</span>
                        </div>
                        <div className="border-t border-dashed border-slate-300 pt-2 flex justify-between font-bold text-slate-900">
                          <span>TOTAL (Incl. 18% GST)</span>
                          <span>₹2,840.00</span>
                        </div>
                        <div className="text-[11px] text-slate-500 flex justify-between pt-1">
                          <span>Settled: UPI ₹1,840 + Cash ₹1,000</span>
                          <span className="text-emerald-700 font-semibold">Synced</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="bg-slate-900/80 px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <span>Supports B2B, B2C, SEZ, Export &amp; Retail POS</span>
                  <button
                    type="button"
                    onClick={() => openTrialFlow('growth', billingCycle)}
                    className="font-semibold text-indigo-400 hover:text-indigo-300 hover:underline cursor-pointer"
                  >
                    Create your first invoice →
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* High-Contrast Obsidian Proof Strip */}
      <section className="border-y border-slate-800 bg-slate-950 text-white py-9 print:hidden">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-slate-800 tabular-nums">
          <div className="lg:pr-8">
            <div className="font-display text-3xl font-bold tracking-tight text-white">
              <span className="text-indigo-400">&lt;</span> 10 sec
            </div>
            <div className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              Average GST invoice &amp; UPI QR generation time
            </div>
          </div>
          <div className="lg:px-8">
            <div className="font-display text-3xl font-bold tracking-tight text-white">10 Formats</div>
            <div className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              A4, A5, Export HSN, and 80mm thermal POS prints
            </div>
          </div>
          <div className="lg:px-8">
            <div className="font-display text-3xl font-bold tracking-tight text-white">18 Modules</div>
            <div className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              Billing, e-Way, POS, Storefront, Inventory &amp; GSTR
            </div>
          </div>
          <div className="lg:pl-8">
            <div className="font-display text-3xl font-bold tracking-tight text-emerald-400">256-Bit SSL</div>
            <div className="mt-1.5 text-xs text-slate-400 leading-relaxed">
              Encrypted cloud ledger with role permissions &amp; audit logs
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Product Suite Tabs */}
      <section id="features" className="bg-slate-50/70 py-16 lg:py-24 dark:bg-slate-900/40 print:hidden">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Complete Business Operating Suite
            </p>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Every GST billing, stock, and collection workflow connected.
            </h2>
          </div>

          {/* Interactive Module Selector */}
          <div className="mt-8 flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900">
            {FEATURE_SUITE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFeatureTab(tab.id)}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeFeatureTab === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Active Tab Detail */}
          <div className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                    {activeFeature.index} {activeFeature.label}
                  </span>
                  <span className="font-mono text-slate-500">
                    {activeFeature.statLabel}: <strong className="text-slate-900 dark:text-white">{activeFeature.statValue}</strong>
                  </span>
                </div>
                <h3 className="mt-4 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                  {activeFeature.title}
                </h3>
                <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  {activeFeature.description}
                </p>

                <ul className="mt-6 space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
                  {activeFeature.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                      <Check className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Button size="lg" onClick={() => openTrialFlow('growth', billingCycle)}>
                  <span>Try {activeFeature.label} Free</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
                {activeFeature.id === 'payments' && onOpenClientPortal && (
                  <Button type="button" variant="outline" size="lg" onClick={onOpenClientPortal}>
                    <span>Open Client Login Portal</span>
                  </Button>
                )}
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
                <img
                  src={activeFeature.image}
                  alt={activeFeature.imageAlt}
                  referrerPolicy="no-referrer"
                  className="w-full h-full min-h-[260px] lg:min-h-[340px] object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Live Interactive Print Format & Invoice Template Gallery */}
      <section
        id="templates"
        className={`py-16 lg:py-24 bg-white dark:bg-slate-950 ${freeGeneratorOpen ? 'print:hidden' : 'print:py-0'}`}
      >
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 print:hidden">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Interactive Invoice Studio · 10 Templates
              </p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                Switch GST templates and tax modes live.
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Inspect how your company logo, HSN table, bank coordinates, IRN details, and UPI QR render across A4, A5, and 80mm thermal prints.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 self-start">
              {/* Supply Type Toggle */}
              <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setPreviewInterState(false)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    !previewInterState
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Intra-State (CGST + SGST)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewInterState(true)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    previewInterState
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Inter-State (IGST 18%)
                </button>
              </div>
              <Button type="button" variant="outline" size="md" onClick={() => setFreeGeneratorOpen(true)}>
                <span>Try Free Generator</span>
              </Button>
              <Button type="button" variant="outline" size="md" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                <span>Print Sample</span>
              </Button>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Template Switcher Rail */}
            <div className="lg:col-span-4 space-y-2 print:hidden">
              <div className="max-h-[540px] overflow-y-auto space-y-2 pr-1">
                {INVOICE_TEMPLATES.map((tpl, idx) => {
                  const selected = previewTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setPreviewTemplateId(tpl.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600/20 shadow-xs dark:border-indigo-500 dark:bg-indigo-950/35'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                          {String(idx + 1).padStart(2, '0')}. {tpl.name}
                        </span>
                        {selected && (
                          <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">Active</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {tpl.id === 'indigo-executive' && 'Clean corporate header with brand accent bar & UPI QR.'}
                        {tpl.id === 'classic-gst' && 'Traditional high-contrast double-ruled Indian ledger format.'}
                        {tpl.id === 'modern-minimal' && 'Airy service & SaaS layout with crisp whitespace.'}
                        {tpl.id === 'compact-retail' && 'Half-page A5 & retail counter print saving paper.'}
                        {tpl.id === 'detailed-export' && 'Complete HSN tax breakup & IRN audit metadata.'}
                        {tpl.id === 'emerald-ledger' && 'Crisp emerald commercial accent for B2B wholesale billing.'}
                        {tpl.id === 'obsidian-pro' && 'Bold dark obsidian header band with executive contrast.'}
                        {tpl.id === 'saffron-retail' && 'Warm saffron trader layout tuned for distribution bills.'}
                        {tpl.id === 'corporate-bordered' && 'Full double-bordered audit layout with HSN summary table.'}
                        {tpl.id === 'thermal-80mm' && 'Authentic 80mm retail POS thermal receipt with UPI QR.'}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2">
                <Button size="lg" className="w-full shadow-sm" onClick={() => openTrialFlow('growth', billingCycle)}>
                  <span>Customize With Your Logo &amp; GSTIN</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Live Rendered Invoice Sheet */}
            <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-slate-100/90 p-3 sm:p-6 dark:border-slate-800 dark:bg-slate-900 shadow-inner print:border-0 print:bg-white print:p-0 print:shadow-none">
              <InvoicePreviewSheet
                org={SAMPLE_ORG}
                party={previewInterState ? SAMPLE_PARTY_INTER : SAMPLE_PARTY_INTRA}
                doc={sampleDoc}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Business Documents + Obsidian Multi-Device & Client Portal Showcase */}
      <section className="border-t border-slate-200 bg-slate-50/70 py-16 lg:py-24 dark:border-slate-800 dark:bg-slate-900/40 print:hidden">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left: Complete Document Matrix */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900 shadow-xs">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                    All Sales &amp; Purchase Documents
                  </p>
                  <h3 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
                    One ledger from quotation to GST filing.
                  </h3>
                </div>
                <FileText className="h-5 w-5 text-indigo-600 shrink-0" />
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {DOCUMENT_TYPES.map((doc) => (
                  <button
                    key={doc.name}
                    type="button"
                    onClick={() => openTrialFlow('growth', billingCycle)}
                    className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 text-left hover:border-indigo-500 hover:bg-indigo-50/30 transition-colors cursor-pointer dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-indigo-500"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {doc.name}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        {doc.code}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {doc.detail}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* Right: High-Contrast Obsidian Client Portal & Mobile PWA Card */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-slate-950 text-white p-6 sm:p-8 flex flex-col justify-between shadow-xl">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-400">
                  Web, Mobile PWA &amp; Client Portal
                </p>
                <h3 className="mt-1 font-display text-2xl font-bold text-white">
                  Bill from your desk, shop counter, or phone.
                </h3>
                <p className="mt-2.5 text-sm text-slate-300 leading-relaxed">
                  Install VyaparFlow on desktop or mobile as an offline-ready workspace, and give buyers their own authenticated self-service portal.
                </p>

                <div className="mt-6 space-y-3.5 border-t border-slate-800 pt-5 text-xs">
                  <div className="flex items-start gap-3">
                    <Smartphone className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">Installable Mobile &amp; Desktop App</strong>
                      <div className="text-slate-400 mt-0.5">Live multi-branch cloud sync with keyboard shortcuts (Cmd+K).</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">Authenticated Customer Self-Service Portal</strong>
                      <div className="text-slate-400 mt-0.5">Clients sign in with Email or GSTIN + PIN to view PDFs, statements &amp; pay.</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <MessageCircle className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-white">WhatsApp, SMTP &amp; Resend Dispatch</strong>
                      <div className="text-slate-400 mt-0.5">Send invoices and payment links on WhatsApp or custom domain email.</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-7 flex flex-wrap gap-3">
                {onOpenClientPortal && (
                  <button
                    type="button"
                    onClick={onOpenClientPortal}
                    className="flex-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    Open Client Portal
                  </button>
                )}
                <Button size="lg" onClick={() => openTrialFlow('growth', billingCycle)} className="flex-1 whitespace-nowrap">
                  <span>Start Free Trial</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          {/* Attributable Social Proof Adjacent to Capabilities */}
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row gap-5 items-start shadow-xs">
              <img
                src="/src/assets/images/indian_smb_founder_portrait_1797577381595.jpg"
                alt="Rajesh Kulkarni — Kaveri Industrial Distributors"
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
              <div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  &ldquo;Moving 3 Bengaluru warehouses onto VyaparFlow cut our monthly GSTR-1 preparation from two days of spreadsheet matching down to 15 minutes. Sharing PayU payment links directly inside the invoice email reduced average overdue collection by 11 days.&rdquo;
                </p>
                <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-white">Rajesh Kulkarni</strong> · Managing Director, Kaveri Industrial Distributors (Bengaluru)
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 flex flex-col sm:flex-row gap-5 items-start shadow-xs">
              <img
                src="/src/assets/images/founder_profile_avatar_1797538943788.jpg"
                alt="Meera Nair — Malabar Retail & Mart"
                referrerPolicy="no-referrer"
                className="h-16 w-16 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
              <div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  &ldquo;Our retail counters print 80mm thermal GST receipts even when internet drops mid-rush, and barcode stock updates automatically across 4,200 SKUs. Wholesale buyers log into the Client Portal themselves to download statements.&rdquo;
                </p>
                <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-white">Meera Nair</strong> · Founder, Malabar Retail &amp; Mart (Kochi)
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Commercial Pricing Section */}
      <section id="pricing" className="border-t border-slate-200 bg-white py-16 lg:py-24 dark:border-slate-800 dark:bg-slate-950 print:hidden">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Commercial Plans
              </p>
              <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                Transparent INR pricing for every stage.
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Every plan begins with a 14-day full-feature free trial. Prices exclude 18% GST.
              </p>
            </div>

            {/* Billing Cycle Switch */}
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800 self-start">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  billingCycle === 'annual'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                Annual (Save 20%)
              </button>
            </div>
          </div>

          {/* Pricing Cards */}
          <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-6">
            {SUBSCRIPTION_PLANS.map((plan) => {
              const displayMonthly = billingCycle === 'annual' ? plan.annualMonthlyPriceInr : plan.monthlyPriceInr;
              return (
                <div
                  key={plan.id}
                  className={`flex flex-col justify-between rounded-2xl border p-7 transition-shadow ${
                    plan.recommended
                      ? 'border-2 border-indigo-600 bg-gradient-to-b from-indigo-50/50 via-white to-white shadow-xl dark:from-indigo-950/35 dark:via-slate-900 dark:to-slate-900 dark:border-indigo-500'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">{plan.name}</h3>
                      {plan.recommended && (
                        <span className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                          Most Popular
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      {plan.targetAudience}
                    </p>

                    <div className="mt-6 flex items-baseline gap-1.5 tabular-nums">
                      <span className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
                        {formatINR(displayMonthly).replace(/\.00$/, '')}
                      </span>
                      <span className="text-xs text-slate-500">/ month</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums">
                      {billingCycle === 'annual'
                        ? `Billed ${formatINR(plan.annualTotalInr).replace(/\.00$/, '')} annually`
                        : 'Billed monthly · switch to annual anytime'}
                    </div>

                    <p className="mt-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {plan.tagline}
                    </p>

                    <ul className="mt-6 space-y-2.5 border-t border-slate-100 pt-5 dark:border-slate-800">
                      {plan.capabilities.map((cap) => (
                        <li key={cap} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-200">
                          <Check className="h-4 w-4 text-indigo-600 shrink-0 mt-0.5" />
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-8">
                    <Button
                      variant={plan.recommended ? 'primary' : 'outline'}
                      className="w-full"
                      size="lg"
                      onClick={() => openTrialFlow(plan.id, billingCycle)}
                    >
                      <span>Start {plan.trialDays}-Day Free Trial</span>
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Plan Comparison Matrix */}
          <div className="mt-14 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Compare Plan Quotas &amp; Capabilities
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
                    <th className="px-6 py-3.5">Capability</th>
                    <th className="px-6 py-3.5">Starter (₹499/mo)</th>
                    <th className="px-6 py-3.5 text-indigo-600 dark:text-indigo-400">Growth (₹1,499/mo)</th>
                    <th className="px-6 py-3.5">Enterprise (₹3,999/mo)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {COMPARISON_ROWS.map((r) => (
                    <tr key={r.feature} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                      <td className="px-6 py-3 font-medium text-slate-800 dark:text-slate-200">{r.feature}</td>
                      <td className="px-6 py-3 text-slate-600 dark:text-slate-300">{r.starter}</td>
                      <td className="px-6 py-3 font-medium text-slate-900 dark:text-white">{r.growth}</td>
                      <td className="px-6 py-3 text-slate-600 dark:text-slate-300">{r.enterprise}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Practical FAQ + Final Conversion Strip */}
      <section className="border-t border-slate-200 bg-slate-50/70 py-16 lg:py-20 dark:border-slate-800 dark:bg-slate-900/40 print:hidden">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Common Questions
            </p>
            <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Everything Indian finance teams ask before switching.
            </h2>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Need help migrating Tally ledgers or configuring PayU, Zoho Payments, or NIC IRP keys? Every trial includes guided Admin Portal setup.
            </p>
            <div className="mt-6">
              <Button size="lg" onClick={() => openTrialFlow('growth', billingCycle)}>
                <span>Create Your Business Account</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="lg:col-span-7 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div key={item.q} className="px-5 sm:px-6 py-4">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-indigo-600' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.a}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-10 dark:border-slate-800 dark:bg-slate-950 print:hidden">
        <div className="mx-auto flex max-w-[1200px] flex-col sm:flex-row items-start sm:items-center justify-between gap-4 px-4 sm:px-6 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-bold text-slate-900 dark:text-white">VyaparFlow GST</span>
            <span aria-hidden="true">·</span>
            <span>Commercial GST Billing, Inventory &amp; Payments Platform for India</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#features" className="hover:text-slate-900 dark:hover:text-white">Features</a>
            <a href="#templates" className="hover:text-slate-900 dark:hover:text-white">Templates</a>
            <button type="button" onClick={() => setFreeGeneratorOpen(true)} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Free Generator
            </button>
            <a href="#pricing" className="hover:text-slate-900 dark:hover:text-white">Pricing</a>
            {onOpenClientPortal && (
              <button type="button" onClick={onOpenClientPortal} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
                Client Portal
              </button>
            )}
            <button type="button" onClick={() => setInfoModal('contact')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Contact
            </button>
            <button type="button" onClick={() => setInfoModal('privacy')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Privacy
            </button>
            <button type="button" onClick={() => setInfoModal('terms')} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Terms
            </button>
            <button type="button" onClick={() => setSignInOpen(true)} className="hover:text-slate-900 dark:hover:text-white cursor-pointer">
              Sign In
            </button>
          </div>
        </div>
      </footer>

      {/* EXISTING CUSTOMER SIGN IN MODAL */}
      {signInOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Sign in to VyaparFlow
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">Access your commercial billing workspace</p>
              </div>
              <button
                type="button"
                onClick={() => setSignInOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSignInSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Work Email ID</label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="accounts@yourcompany.in"
                    className="pl-9"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Password</label>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="pl-9"
                  />
                </div>
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={authBusy}>
                {authBusy ? 'Signing In...' : 'Sign In with Email & Password'}
              </Button>
            </form>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] uppercase tracking-wider text-slate-400">Or</span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <Button type="button" variant="outline" size="lg" className="w-full" onClick={handleGoogleSignInOnly} disabled={authBusy}>
              <span>Continue with Google</span>
            </Button>

            <p className="mt-4 text-center text-xs text-slate-500">
              New to VyaparFlow?{' '}
              <button
                type="button"
                onClick={() => openTrialFlow('growth', billingCycle)}
                className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
              >
                Start a 14-day free trial
              </button>
            </p>
            {onOpenClientPortal && (
              <p className="mt-2 border-t border-slate-100 pt-3 text-center text-xs text-slate-500 dark:border-slate-800">
                Paying an invoice from a supplier?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setSignInOpen(false);
                    onOpenClientPortal();
                  }}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Open Client Portal
                </button>
              </p>
            )}
          </div>
        </div>
      )}

      {/* 3-STEP COMMERCIAL REGISTRATION & ONBOARDING FLOW */}
      {registerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <div className="my-8 w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  Step {regStep} of 3 · 14-Day Commercial Trial
                </p>
                <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
                  {regStep === 1 && 'Confirm Plan & Billing Cycle'}
                  {regStep === 2 && 'Business Profile & GSTIN'}
                  {regStep === 3 && 'Create Administrator Login'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRegisterOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close registration"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Step Progress Track */}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { num: 1, label: '1. Plan' },
                { num: 2, label: '2. Business' },
                { num: 3, label: '3. Account' },
              ].map((s) => (
                <div
                  key={s.num}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold border ${
                    regStep === s.num
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                      : regStep > s.num
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-200 text-slate-400 dark:border-slate-800'
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>

            {/* STEP 1: PLAN & CYCLE */}
            {regStep === 1 && (
              <div className="mt-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">Billing Cycle</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setRegCycle('monthly')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold cursor-pointer ${
                        regCycle === 'monthly' ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white' : 'text-slate-500'
                      }`}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      onClick={() => setRegCycle('annual')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold cursor-pointer ${
                        regCycle === 'annual' ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white' : 'text-slate-500'
                      }`}
                    >
                      Annual (-20%)
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {SUBSCRIPTION_PLANS.map((plan) => {
                    const mPrice = regCycle === 'annual' ? plan.annualMonthlyPriceInr : plan.monthlyPriceInr;
                    const active = selectedPlan === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlan(plan.id)}
                        className={`w-full rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50/40 dark:bg-indigo-950/30 dark:border-indigo-500'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
                              {plan.name}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">{plan.targetAudience}</div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="font-display text-lg font-bold text-slate-900 dark:text-white">
                              {formatINR(mPrice).replace(/\.00$/, '')}/mo
                            </div>
                            <div className="text-[11px] text-slate-500">14 days free</div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300 flex items-center justify-between tabular-nums">
                  <span>Due today for 14-day trial:</span>
                  <strong className="text-slate-900 dark:text-white">₹0 (then {formatINR(activePrice).replace(/\.00$/, '')}/{regCycle === 'annual' ? 'yr' : 'mo'})</strong>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setRegisterOpen(false);
                      setSignInOpen(true);
                    }}
                    className="text-xs font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
                  >
                    Already registered? Sign in
                  </button>
                  <Button size="lg" onClick={() => setRegStep(2)}>
                    <span>Continue to Business Details</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}

            {/* STEP 2: BUSINESS & GSTIN */}
            {regStep === 2 && (
              <form onSubmit={handleStep2Next} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Business Trade Name *
                    </label>
                    <div className="relative mt-1">
                      <Building2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <Input
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        placeholder="e.g. Apex Industrial Supplies"
                        className="pl-9"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Legal Entity Name
                    </label>
                    <Input
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="Optional Pvt Ltd / LLP name"
                      className="mt-1"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    15-Character GSTIN (optional — leave blank if unregistered)
                  </label>
                  <Input
                    maxLength={15}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                    placeholder="29AABCA1234B1Z5"
                    className="mt-1 font-mono"
                  />
                  {gstStatus && (
                    <p
                      className={`mt-1 text-xs font-medium ${
                        gstStatus.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'
                      }`}
                    >
                      {gstStatus.valid
                        ? `Verified GSTIN · State: ${gstStatus.stateName} (${gstStatus.stateCode}) · PAN: ${gstStatus.pan}`
                        : gstStatus.error}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">City</label>
                    <Input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Bengaluru"
                      className="mt-1"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Collection UPI VPA
                    </label>
                    <Input
                      value={upiVpa}
                      onChange={(e) => setUpiVpa(e.target.value)}
                      placeholder="yourbusiness@okicici"
                      className="mt-1 font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDemoData}
                    onChange={(e) => setIncludeDemoData(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-slate-900 dark:text-white">Pre-load sample GST catalog &amp; invoices</strong> — Helpful for evaluating reports and GSTR-1 exports right away. Leave unchecked for a clean production ledger.
                  </span>
                </label>

                <div className="flex items-center justify-between pt-2">
                  <Button type="button" variant="outline" onClick={() => setRegStep(1)}>
                    Back
                  </Button>
                  <Button type="submit" size="lg">
                    <span>Continue to Admin Account</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              </form>
            )}

            {/* STEP 3: ADMIN LOGIN CREDENTIALS */}
            {regStep === 3 && (
              <form onSubmit={handleCompleteEmailRegistration} className="mt-5 space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Business: <strong className="text-slate-900 dark:text-white">{businessName}</strong>
                  </span>
                  <span>
                    Plan: <strong className="text-indigo-600 dark:text-indigo-400">{activePlanObj.name} ({regCycle})</strong>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Your Full Name *</label>
                    <div className="relative mt-1">
                      <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <Input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Aarav Mehta"
                        className="pl-9"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Mobile / Phone</label>
                    <Input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98450 00000"
                      className="mt-1 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Admin Email ID *</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="email"
                      required
                      value={workEmail}
                      onChange={(e) => setWorkEmail(e.target.value)}
                      placeholder="owner@yourcompany.in"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Password (min 6 characters) *
                  </label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a secure password"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <Button type="button" variant="outline" onClick={() => setRegStep(2)} disabled={authBusy}>
                    Back
                  </Button>
                  <Button type="submit" size="lg" disabled={authBusy}>
                    {authBusy ? 'Provisioning Workspace...' : 'Create Commercial Account'}
                  </Button>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  <span className="text-[11px] uppercase tracking-wider text-slate-400">Or Register Using Google</span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={handleCompleteGoogleRegistration}
                  disabled={authBusy}
                >
                  <span>Continue with Google for {businessName}</span>
                </Button>
              </form>
            )}
          </div>
        </div>
      )}
      <FreeInvoiceGeneratorModal
        open={freeGeneratorOpen}
        onClose={() => setFreeGeneratorOpen(false)}
        onStartTrial={() => {
          setFreeGeneratorOpen(false);
          openTrialFlow('growth', billingCycle);
        }}
      />

      {infoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs print:hidden">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {infoModal === 'contact' && 'Contact Support & Enterprise Sales'}
                {infoModal === 'privacy' && 'Data Security & Privacy Policy'}
                {infoModal === 'terms' && 'Commercial Terms of Service'}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                aria-label="Close dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {infoModal === 'contact' && (
                <>
                  <p>
                    Need help migrating Tally ledgers, configuring PayU India / Zoho Payments, or onboarding multiple GST branches?
                  </p>
                  <div className="rounded-xl bg-slate-50 p-3.5 text-xs dark:bg-slate-800 space-y-1">
                    <div><strong>Support Email:</strong> support@vyaparflow.allienticlab.in</div>
                    <div><strong>Onboarding Hours:</strong> Mon–Sat · 9:30 AM to 7:00 PM IST</div>
                    <div><strong>Headquarters:</strong> Bengaluru, Karnataka 560001</div>
                  </div>
                </>
              )}
              {infoModal === 'privacy' && (
                <>
                  <p>
                    Every business workspace is strictly isolated per organization with encrypted transport (256-bit SSL) and encrypted payment gateway credential storage.
                  </p>
                  <p>
                    Your customer lists, GST invoices, HSN catalogs, and payment records belong exclusively to your organization and can be exported anytime via Import &amp; Backup.
                  </p>
                </>
              )}
              {infoModal === 'terms' && (
                <>
                  <p>
                    VyaparFlow GST provides a 14-day full-access trial with no card required. Commercial subscriptions renew monthly or annually in INR excluding 18% GST and can be canceled or changed inside Plans &amp; Billing.
                  </p>
                  <p>
                    Businesses remain responsible for verifying HSN codes, e-Invoice IRP credentials, and statutory GSTR-1/3B filings with their Chartered Accountant prior to portal submission.
                  </p>
                </>
              )}
            </div>
            <div className="mt-6 flex justify-end">
              <Button size="md" onClick={() => setInfoModal(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
