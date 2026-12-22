import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Lock,
  Mail,
  MessageCircle,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  User,
  Zap,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  loginWithEmailPassword,
  registerWithEmailPassword,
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
import { Button, Input, Modal } from './ui/primitives.tsx';

const COMPARISON_ROWS: Array<{
  feature: string;
  free: string;
  starter: string;
  growth: string;
  enterprise: string;
}> = [
  { feature: 'Monthly GST Invoices', free: '25 / month', starter: '250 / month', growth: '2,500 / month', enterprise: 'Unlimited' },
  { feature: 'Businesses / Entities', free: '1 Business', starter: '1 Business', growth: 'Up to 3', enterprise: 'Up to 15' },
  { feature: 'Team Users & Roles', free: '1 User', starter: '3 Users', growth: '10 Users', enterprise: 'Unlimited' },
  { feature: 'Bank Details & Direct UPI QR', free: 'Included', starter: 'Included', growth: 'Included', enterprise: 'Included' },
  { feature: 'GSTR-1 B2B / B2C / HSN Export', free: 'Excel & CSV', starter: 'Excel, CSV & JSON', growth: 'Excel, CSV & JSON', enterprise: 'Full Suite + Tally XML' },
  { feature: 'Branch GSTINs & Warehouses', free: '1 / 1', starter: '2 / 2', growth: '5 / 5', enterprise: '25 / 25' },
  { feature: 'e-Invoice (IRN) & E-Way Bills', free: '—', starter: '—', growth: 'Included', enterprise: 'Included' },
  { feature: 'Automated Customer Email Reminders', free: '—', starter: 'Manual Send', growth: 'Auto-Reminders', enterprise: 'Auto + Priority Support' },
  { feature: 'Customer Self-Service Portal', free: 'Share Link', starter: 'Included', growth: 'Included + PIN', enterprise: 'Included + Branding' },
];

const FAQ_ITEMS = [
  {
    q: 'Is the Free Forever plan really ₹0 with no hidden fees?',
    a: 'Yes. You can start immediately at ₹0 with up to 25 GST invoices every month, direct bank transfer details and UPI QR codes on every bill, PDF sharing, and GSTR-1 Excel/CSV exports — no card required.',
  },
  {
    q: 'How do my customers pay my invoices?',
    a: 'You enter your own Bank Account (Account Number, IFSC, Branch) and UPI ID during account setup. Every invoice automatically displays your bank details and a scannable UPI QR pre-filled with the exact amount, so customers pay straight into your bank account with zero deduction.',
  },
  {
    q: 'Can I prepare and share GSTR-1 reports with my Chartered Accountant?',
    a: 'Yes. Open Reports to preview and download cleanly grouped B2B (Table 4), B2C (Table 7), and HSN Summary (Table 12) data in Excel or CSV format, ready for your accountant or GST return filing.',
  },
  {
    q: 'Who owns my business invoices and customer data?',
    a: 'You retain 100% ownership of all invoices, customer lists, stock records, and financial reports. Allientic Lab Technologies stores your records securely with encryption and never sells or shares your customer information with third parties.',
  },
  {
    q: 'Can I upgrade, downgrade, or cancel my plan anytime?',
    a: 'Yes. Move seamlessly between Free (₹0), Starter (₹199/mo), Growth (₹499/mo), and Enterprise (₹999/mo) whenever your business needs change. Annual billing saves you 2 months every year, and you can switch back to Free anytime.',
  },
  {
    q: 'Does VyaparFlow GST work for retail shops, wholesalers, and service businesses?',
    a: 'Yes. Service providers can bill retainers and SAC codes with PDF/WhatsApp links, while retail counters and distributors can manage inventory, warehouses, barcodes, quotes, delivery challans, and thermal receipts.',
  },
];

type LegalModalKey = 'terms' | 'privacy' | 'refund' | 'contact' | null;

const SAMPLE_ORG: Organization = {
  id: 1,
  name: 'Astra Precision Systems',
  legalName: 'Astra Precision Systems Pvt Ltd',
  slug: 'astra-precision',
  gstin: '29AABCA8421M1Z4',
  pan: 'AABCA8421M',
  stateCode: '29',
  address: '14 Electronic City Phase I',
  city: 'Bengaluru',
  pincode: '560100',
  phone: '+91 80 4128 9000',
  email: 'billing@astraprecision.in',
  website: 'astraprecision.in',
  logoUrl: '',
  brandColor: '#4f46e5',
  upiVpa: 'astraprecision@okicici',
  upiPayeeName: 'Astra Precision Systems',
  bankDetails: {
    bankName: 'HDFC Bank Ltd',
    accountNo: '50200084912340',
    ifsc: 'HDFC0000142',
    branch: 'Electronic City Branch',
  },
  isComposition: false,
  eInvoiceEnabled: true,
  eInvoiceThresholdCr: 5,
  defaultCurrency: 'INR',
  defaultNotes: 'Thank you for your business. Pay directly using the UPI QR or bank details above.',
  defaultTerms: 'Payment due within 15 days from invoice date.',
  signatureName: 'Authorized Signatory',
  invoiceTemplate: 'modern-blue-banner',
  reminderConfig: { enabled: true, offsets: [-3, 0, 7], quietHoursStart: 21, quietHoursEnd: 8, maxPerMinute: 30 },
  currenciesConfig: [{ code: 'INR', symbol: '₹', rateToInr: 1 }],
};

const SAMPLE_PARTY_INTRA: Party = {
  id: 101,
  orgId: 1,
  kind: 'customer',
  name: 'Meera Nair',
  companyName: 'Orion Retail Labs Pvt Ltd',
  gstin: '29AABCO7742B1Z9',
  pan: 'AABCO7742B',
  stateCode: '29',
  gstTreatment: 'regular',
  billingAddress: 'Indiranagar 100 Feet Road, Bengaluru 560038',
  shippingAddress: 'Indiranagar 100 Feet Road, Bengaluru 560038',
  email: 'accounts@orionretail.in',
  phone: '+91 98450 11223',
  contacts: [],
  paymentTermsDays: 15,
  openingBalance: 0,
  creditLimit: 500000,
  remindersEnabled: true,
  portalToken: 'demo-portal-token',
};

const SAMPLE_PARTY_INTER: Party = {
  ...SAMPLE_PARTY_INTRA,
  id: 102,
  name: 'Rohan Deshmukh',
  companyName: 'Helios Industrial Pune LLP',
  gstin: '27AABCH8812K1Z3',
  pan: 'AABCH8812K',
  stateCode: '27',
  billingAddress: 'Hinjewadi Phase 2, Pune, Maharashtra 411057',
  shippingAddress: 'Hinjewadi Phase 2, Pune, Maharashtra 411057',
};

export const CommercialLandingPage: React.FC<{
  onOpenSignIn?: () => void;
  onOpenSignup?: (prefillEmail?: string) => void;
  onOpenClientPortal?: () => void;
}> = ({ onOpenSignIn, onOpenSignup, onOpenClientPortal }) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [heroEmail, setHeroEmail] = useState('');
  const [freeGeneratorOpen, setFreeGeneratorOpen] = useState(false);

  // Interactive Hero Live GST + UPI QR Simulator
  const [simAmount, setSimAmount] = useState(12500);
  const [simGstRate, setSimGstRate] = useState<5 | 12 | 18 | 28>(18);
  const [simInterState, setSimInterState] = useState(false);
  const [simUpiId, setSimUpiId] = useState('yourshop@okicici');

  // Interactive Invoice Template Studio
  const [previewTemplateId, setPreviewTemplateId] = useState<string>('modern-blue-banner');
  const [previewInterState, setPreviewInterState] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [legalModal, setLegalModal] = useState<LegalModalKey>(null);

  // Fallback auth modals (when rendered without external page handlers)
  const [signInOpen, setSignInOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [regForm, setRegForm] = useState({
    name: '',
    email: '',
    password: '',
    businessName: '',
    gstin: '',
    planId: 'free' as PlanId,
  });

  const simTotals = useMemo(() => {
    const taxable = Math.max(0, Number(simAmount) || 0);
    const totalTax = Math.round(taxable * (simGstRate / 100) * 100) / 100;
    const grandTotal = Math.round((taxable + totalTax) * 100) / 100;
    const cgst = simInterState ? 0 : Math.round((totalTax / 2) * 100) / 100;
    const sgst = simInterState ? 0 : Math.round((totalTax - cgst) * 100) / 100;
    const igst = simInterState ? totalTax : 0;
    const safeVpa = (simUpiId.trim() || 'merchant@upi').replace(/\s+/g, '');
    const upiUri = `upi://pay?pa=${encodeURIComponent(safeVpa)}&pn=${encodeURIComponent('VyaparFlow Business')}&am=${grandTotal.toFixed(2)}&cu=INR&tn=${encodeURIComponent('GST Invoice')}`;
    return { taxable, totalTax, grandTotal, cgst, sgst, igst, upiUri };
  }, [simAmount, simGstRate, simInterState, simUpiId]);

  const sampleDoc: PreviewDocumentData = useMemo(
    () => ({
      invoiceNumber: 'VF-26/0184',
      issueDate: '2026-12-21',
      dueDate: '2027-01-05',
      currency: 'INR',
      placeOfSupplyCode: previewInterState ? '27' : '29',
      supplyType: 'regular',
      pricingMode: 'exclusive',
      isRcm: false,
      isComposition: false,
      billDiscountType: 'percent',
      billDiscountValue: 0,
      shippingCharges: 0,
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
          name: 'Smart 2D Barcode Scanner',
          description: 'Cordless retail & warehouse counter scanner',
          hsnSac: '847160',
          quantity: 3,
          unit: 'PCS',
          unitPrice: 3800,
          gstRate: 18,
        },
        {
          name: 'Cloud GST Annual Workspace',
          description: 'Multi-user invoicing & GSTR-1 export suite',
          hsnSac: '998314',
          quantity: 1,
          unit: 'YR',
          unitPrice: 4990,
          gstRate: 18,
        },
      ],
    }),
    [previewInterState, previewTemplateId],
  );

  const openSignupFlow = (planId: PlanId = 'free', prefill?: string) => {
    if (onOpenSignup) {
      onOpenSignup(prefill?.trim() || undefined);
      return;
    }
    setRegForm((prev) => ({
      ...prev,
      planId,
      email: prefill?.trim() || prev.email,
    }));
    setSignInOpen(false);
    setRegisterOpen(true);
  };

  const openSignInFlow = () => {
    if (onOpenSignIn) {
      onOpenSignIn();
      return;
    }
    setSignInOpen(true);
  };

  const handleHeroSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    openSignupFlow('free', heroEmail);
  };

  const handleFallbackSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      await loginWithEmailPassword(loginEmail.trim(), loginPassword);
      toast.success('Signed in');
      setSignInOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleFallbackRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (regForm.gstin.trim()) {
      const check = validateGSTIN(regForm.gstin.trim());
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }
    setAuthBusy(true);
    try {
      await registerWithEmailPassword({
        name: regForm.name.trim(),
        email: regForm.email.trim(),
        password: regForm.password,
        businessName: regForm.businessName.trim() || `${regForm.name.trim()} Enterprises`,
        gstin: regForm.gstin.trim() || undefined,
        planId: regForm.planId,
        billingCycle,
      });
      toast.success('Workspace created! Check your email for your welcome checklist.');
      setRegisterOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 selection:bg-indigo-500/40 selection:text-white overflow-x-hidden">
      {/* Subtle architectural background grid & atmospheric light */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
            backgroundSize: '56px 56px',
          }}
        />
        <div className="absolute -top-48 left-1/2 h-[540px] w-[960px] -translate-x-1/2 rounded-full bg-indigo-600/20 blur-[120px]" />
        <div className="absolute top-[42%] -right-48 h-[420px] w-[520px] rounded-full bg-cyan-500/10 blur-[120px]" />
      </div>

      {/* Strict 3-Zone Top Bar */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#060913]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <a href="#top" className="flex items-center gap-2.5 shrink-0 whitespace-nowrap">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 text-slate-950 font-display font-bold text-sm">
              V
            </div>
            <span className="font-display text-base font-bold tracking-tight text-white">
              VyaparFlow <span className="text-indigo-400">GST</span>
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300">
            <a href="#features" className="hover:text-white transition-colors whitespace-nowrap shrink-0">Features</a>
            <a href="#studio" className="hover:text-white transition-colors whitespace-nowrap shrink-0">Templates</a>
            <a href="#pricing" className="hover:text-white transition-colors whitespace-nowrap shrink-0">Pricing</a>
            <a href="#faq" className="hover:text-white transition-colors whitespace-nowrap shrink-0">FAQ</a>
            {onOpenClientPortal && (
              <button
                type="button"
                onClick={onOpenClientPortal}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Client Portal
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openSignInFlow}
              className="px-3 py-1.5 text-sm font-medium text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => openSignupFlow('free')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Start Free</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="relative z-10">
        {/* HERO SECTION */}
        <section className="mx-auto max-w-7xl px-4 pt-14 pb-16 sm:px-6 lg:px-8 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Copy Column */}
            <div className="lg:col-span-6 space-y-6">
              <div className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
                Free Forever Plan · GST Billing · Direct UPI QR
              </div>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-bold leading-[1.06] tracking-tight text-white text-balance">
                Precision GST invoicing built for the future of Indian trade.
              </h1>
              <p className="max-w-xl text-base sm:text-lg leading-relaxed text-slate-300">
                Create compliant tax invoices in seconds, embed instant UPI QR codes linked directly to your bank account, and export GSTR-1 B2B, B2C &amp; HSN Excel workbooks with one click.
              </p>

              <form onSubmit={handleHeroSubmit} className="flex flex-col sm:flex-row gap-3 max-w-lg pt-1">
                <input
                  type="email"
                  value={heroEmail}
                  onChange={(e) => setHeroEmail(e.target.value)}
                  placeholder="Enter your work email"
                  className="h-12 flex-1 rounded-xl border border-white/15 bg-white/5 px-4 text-sm text-white placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
                <button
                  type="submit"
                  className="h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-6 text-sm font-semibold text-slate-950 hover:from-indigo-400 hover:to-cyan-400 transition-all whitespace-nowrap cursor-pointer"
                >
                  <span>Create Free Account</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-cyan-400" />
                  ₹0 Free Forever (25 invoices/mo)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-cyan-400" />
                  Paid plans start at ₹199/mo
                </span>
                <button
                  type="button"
                  onClick={() => setFreeGeneratorOpen(true)}
                  className="inline-flex items-center gap-1 text-indigo-300 hover:text-indigo-200 underline underline-offset-4 cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Try Instant Invoice Maker
                </button>
              </div>
            </div>

            {/* Right Interactive Glass GST + UPI QR Simulator */}
            <div className="lg:col-span-6">
              <div className="relative rounded-2xl border border-white/15 bg-[#0c1222]/85 p-5 sm:p-6 shadow-2xl shadow-indigo-950/50 backdrop-blur-xl">
                <div className="absolute -inset-px -z-10 rounded-2xl bg-gradient-to-br from-indigo-500/30 via-transparent to-cyan-400/20 blur-sm" />
                <div className="flex items-center justify-between border-b border-white/10 pb-3.5 mb-5">
                  <div>
                    <div className="font-display text-sm font-semibold text-white flex items-center gap-2">
                      <Zap className="h-4 w-4 text-cyan-400" />
                      <span>Interactive GST &amp; UPI QR Simulator</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Adjust values to preview instant tax split and live scannable payment QR.
                    </p>
                  </div>
                  <div className="hidden sm:flex items-center rounded-lg border border-white/10 bg-white/5 p-0.5 text-[11px] font-medium">
                    <button
                      type="button"
                      onClick={() => setSimInterState(false)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${!simInterState ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Intra-State
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimInterState(true)}
                      className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${simInterState ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'}`}
                    >
                      Inter-State
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center">
                  <div className="sm:col-span-7 space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-slate-300">Taxable Invoice Value</span>
                        <span className="font-mono font-semibold text-white tabular-nums">{formatINR(simTotals.taxable)}</span>
                      </div>
                      <input
                        type="range"
                        min={500}
                        max={250000}
                        step={500}
                        value={simAmount}
                        onChange={(e) => setSimAmount(Number(e.target.value))}
                        className="w-full accent-indigo-400 cursor-pointer"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">GST Slab</label>
                        <div className="grid grid-cols-4 gap-1">
                          {([5, 12, 18, 28] as const).map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => setSimGstRate(rate)}
                              className={`rounded-md py-1.5 text-xs font-mono font-semibold cursor-pointer border transition-colors ${
                                simGstRate === rate
                                  ? 'border-cyan-400 bg-cyan-400/15 text-cyan-200'
                                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                              }`}
                            >
                              {rate}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">Your UPI ID</label>
                        <input
                          type="text"
                          value={simUpiId}
                          onChange={(e) => setSimUpiId(e.target.value)}
                          placeholder="name@okicici"
                          className="w-full h-[34px] rounded-md border border-white/10 bg-white/5 px-2.5 text-xs font-mono text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-1.5 text-xs tabular-nums">
                      {simInterState ? (
                        <div className="flex justify-between text-slate-300">
                          <span>IGST ({simGstRate}%)</span>
                          <span className="font-mono">{formatINR(simTotals.igst)}</span>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between text-slate-300">
                            <span>CGST ({simGstRate / 2}%)</span>
                            <span className="font-mono">{formatINR(simTotals.cgst)}</span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>SGST ({simGstRate / 2}%)</span>
                            <span className="font-mono">{formatINR(simTotals.sgst)}</span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between border-t border-white/10 pt-2 text-sm font-bold text-white">
                        <span>Total Receivable</span>
                        <span className="font-mono text-cyan-300">{formatINR(simTotals.grandTotal)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Live UPI QR Preview */}
                  <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl border border-white/10 bg-white p-4 text-slate-900">
                    <QrCodeCanvas value={simTotals.upiUri} size={136} />
                    <div className="mt-2.5 text-center">
                      <div className="text-[11px] font-bold text-slate-900">Scan to Pay via UPI</div>
                      <div className="font-mono text-[10px] text-slate-500 truncate max-w-[140px]">{simUpiId || 'merchant@upi'}</div>
                      <div className="mt-1 font-mono text-xs font-bold text-indigo-600 tabular-nums">
                        {formatINR(simTotals.grandTotal)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Wide Cinematic Showcase Banner */}
          <div className="mt-14 relative overflow-hidden rounded-2xl border border-white/10 bg-[#0a0f1d]">
            <img
              src="/src/assets/images/hero_futuristic_fintech_1797847392414.jpg"
              alt="VyaparFlow GST futuristic financial ledger interface"
              className="h-56 sm:h-72 lg:h-80 w-full object-cover object-center opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#060913] via-[#060913]/30 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 grid grid-cols-2 md:grid-cols-4 gap-4 p-5 sm:p-7">
              {[
                { label: 'Free Forever Entry', value: '₹0 / month' },
                { label: 'Paid Plans From', value: '₹199 / month' },
                { label: 'GSTR-1 Export Formats', value: 'Excel · CSV · JSON' },
                { label: 'Direct Customer Collection', value: 'Bank + UPI QR' },
              ].map((m) => (
                <div key={m.label} className="tabular-nums">
                  <div className="font-display text-lg sm:text-xl font-bold text-white">{m.value}</div>
                  <div className="text-xs text-slate-300">{m.label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ASYMMETRIC BENTO CAPABILITIES */}
        <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="max-w-2xl mb-12">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-400">
              Allientic Lab Technologies Platform
            </div>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Everything your business needs — explained simply.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
              VyaparFlow GST brings billing, direct payments, stock control, customer follow-ups, and GST tax reporting into one fast, easy-to-use workspace.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
            {/* Large Left Feature with Terminal Visual */}
            <div className="md:col-span-7 overflow-hidden rounded-2xl border border-white/10 bg-[#0b1020] flex flex-col">
              <div className="p-6 sm:p-8 flex-1">
                <QrCode className="h-6 w-6 text-cyan-400 mb-4" />
                <h3 className="font-display text-xl sm:text-2xl font-bold text-white">
                  Direct Bank &amp; UPI QR Collection
                </h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed max-w-lg">
                  Enter your bank account details and UPI ID once when you set up your business. Every tax invoice, WhatsApp link, and customer portal page displays a scannable QR code pre-filled with the exact bill amount — money settles directly into your bank account with zero commission.
                </p>
              </div>
              <div className="relative h-56 sm:h-64 w-full overflow-hidden border-t border-white/10">
                <img
                  src="/src/assets/images/bento_upi_terminal_1797847392945.jpg"
                  alt="Digital UPI QR invoice payment terminal"
                  className="h-full w-full object-cover object-center opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#060913]/60 via-transparent to-transparent" />
              </div>
            </div>

            {/* Right Stacked Bento Tiles */}
            <div className="md:col-span-5 grid grid-cols-1 gap-5">
              <div className="rounded-2xl border border-white/10 bg-[#0b1020] p-6">
                <FileSpreadsheet className="h-6 w-6 text-indigo-400 mb-4" />
                <h3 className="font-display text-lg font-bold text-white">
                  GSTR-1 Ready Excel &amp; CSV Reports
                </h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Automatically groups your sales into B2B (Table 4), B2C (Table 7), and HSN Summary (Table 12). Download clean spreadsheets anytime and send them straight to your Chartered Accountant.
                </p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-[#0b1020] p-6">
                <Mail className="h-6 w-6 text-cyan-400 mb-4" />
                <h3 className="font-display text-lg font-bold text-white">
                  Welcome Emails &amp; Automatic Reminders
                </h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                  Keep every customer informed automatically with professional welcome notes, branded invoice PDFs, polite due-date reminders, and clear renewal notices.
                </p>
              </div>
            </div>

            {/* Bottom 3-Column Bento Row */}
            {[
              {
                icon: Store,
                title: 'Retail Counter & Stock Control',
                body: 'Track items, HSN codes, purchase bills, and warehouse quantities in real time. Bill customers fast with barcode scanning and 58mm/80mm thermal receipt printing.',
              },
              {
                icon: MessageCircle,
                title: 'WhatsApp Sharing & Client Portal',
                body: 'Send invoice summaries and payment links on WhatsApp in one tap. Give regular clients their own portal to view statements and download past bills anytime.',
              },
              {
                icon: ShieldCheck,
                title: 'e-Invoicing, Quotes & Multi-Branch',
                body: 'Create estimates, proforma invoices, delivery challans, and credit notes that convert into GST tax invoices in one click — with e-Invoice and E-Way Bill support as you grow.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="md:col-span-4 rounded-2xl border border-white/10 bg-[#0b1020] p-6">
                  <Icon className="h-5 w-5 text-indigo-400 mb-3.5" />
                  <h3 className="font-display text-base font-bold text-white">{item.title}</h3>
                  <p className="mt-2 text-sm text-slate-300 leading-relaxed">{item.body}</p>
                </div>
              );
            })}
          </div>

          {/* 3-Step Getting Started Strip */}
          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5 rounded-2xl border border-white/10 bg-[#080d1a] p-6 sm:p-8">
            {[
              {
                step: '01',
                title: 'Create Your Free Account',
                desc: 'Sign up in under a minute with your business name and optional GSTIN. No card needed to start.',
              },
              {
                step: '02',
                title: 'Add Bank Details & UPI QR',
                desc: 'Enter your preferred bank account and UPI ID once so every bill automatically displays direct payment options.',
              },
              {
                step: '03',
                title: 'Bill, Share & Export Returns',
                desc: 'Issue professional GST invoices, collect payments straight to your bank, and download tax-ready Excel reports.',
              },
            ].map((s) => (
              <div key={s.step} className="space-y-1.5">
                <div className="font-mono text-xs font-semibold text-cyan-400">{s.step}</div>
                <div className="font-display text-base font-bold text-white">{s.title}</div>
                <p className="text-sm text-slate-400 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* INTERACTIVE INVOICE STUDIO */}
        <section id="studio" className="border-y border-white/10 bg-[#080d1a] py-16 lg:py-24">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-6 mb-10">
              <div className="max-w-xl">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-400">
                  Interactive Invoice Studio
                </div>
                <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-white tracking-tight">
                  Switch templates &amp; tax modes live.
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-white/10 bg-white/5 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setPreviewInterState(false)}
                    className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${!previewInterState ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'}`}
                  >
                    Intra-State (CGST/SGST)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewInterState(true)}
                    className={`rounded-md px-3 py-1.5 font-medium cursor-pointer ${previewInterState ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'}`}
                  >
                    Inter-State (IGST)
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-2">
                {INVOICE_TEMPLATES.slice(0, 6).map((tpl) => {
                  const active = previewTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setPreviewTemplateId(tpl.id)}
                      className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        active
                          ? 'border-indigo-400 bg-indigo-500/15 text-white'
                          : 'border-white/10 bg-white/[0.02] text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      <div>
                        <div className="font-display text-sm font-semibold">{tpl.name}</div>
                        <div className="text-xs text-slate-400 mt-0.5">Print &amp; PDF ready GST layout</div>
                      </div>
                      <ArrowUpRight className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-500'}`} />
                    </button>
                  );
                })}
                <div className="pt-3">
                  <button
                    type="button"
                    onClick={() => setFreeGeneratorOpen(true)}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <Printer className="h-4 w-4 text-cyan-300" />
                    <span>Open Full Free PDF Generator</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-8 rounded-2xl border border-white/15 bg-slate-100 p-2 sm:p-4 overflow-x-auto shadow-2xl">
                <div className="min-w-[600px]">
                  <InvoicePreviewSheet
                    org={SAMPLE_ORG}
                    party={previewInterState ? SAMPLE_PARTY_INTER : SAMPLE_PARTY_INTRA}
                    doc={sampleDoc}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PRICING: FREE FOREVER + AFFORDABLE PLANS */}
        <section id="pricing" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="flex flex-col items-center text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-400">
              Honest, Affordable Pricing
            </div>
            <h2 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance">
              Start free forever. Upgrade only when you scale.
            </h2>
            <p className="mt-3 text-sm text-slate-300">
              Transparent Indian SaaS pricing built for kirana shops, freelancers, distributors, and growing GST enterprises.
            </p>

            <div className="mt-6 inline-flex rounded-xl border border-white/15 bg-white/5 p-1">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                  billingCycle === 'monthly' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer transition-colors ${
                  billingCycle === 'annual' ? 'bg-indigo-500 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                Annual (2 Months Free)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
            {SUBSCRIPTION_PLANS.map((plan) => {
              const isFree = plan.id === 'free';
              const displayMonthly = billingCycle === 'annual' ? plan.annualMonthlyPriceInr : plan.monthlyPriceInr;
              return (
                <div
                  key={plan.id}
                  className={`rounded-2xl border p-6 flex flex-col justify-between transition-transform hover:-translate-y-0.5 ${
                    plan.recommended
                      ? 'border-indigo-400 bg-gradient-to-b from-indigo-500/15 to-[#0b1020] shadow-lg shadow-indigo-950/60'
                      : 'border-white/10 bg-[#0b1020]'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-white">{plan.name}</h3>
                      {plan.recommended && (
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                          Best Value
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-400 min-h-[32px]">{plan.targetAudience}</p>

                    <div className="mt-5 flex items-baseline gap-1 tabular-nums">
                      <span className="font-display text-4xl font-bold text-white">
                        {isFree ? '₹0' : formatINR(displayMonthly).replace(/\.00$/, '')}
                      </span>
                      <span className="text-xs text-slate-400">{isFree ? '/ forever' : '/ mo'}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400 tabular-nums">
                      {isFree
                        ? 'No credit card required'
                        : billingCycle === 'annual'
                          ? `Billed ${formatINR(plan.annualTotalInr).replace(/\.00$/, '')}/year + 18% GST`
                          : 'Billed monthly + 18% GST'}
                    </div>

                    <ul className="mt-5 space-y-2.5 border-t border-white/10 pt-5">
                      {plan.capabilities.map((c) => (
                        <li key={c} className="flex items-start gap-2 text-xs text-slate-200">
                          <Check className="h-3.5 w-3.5 text-cyan-400 shrink-0 mt-0.5" />
                          <span>{c}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => openSignupFlow(plan.id)}
                    className={`mt-7 w-full h-11 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      plan.recommended
                        ? 'bg-indigo-500 text-white hover:bg-indigo-400'
                        : isFree
                          ? 'bg-white text-slate-950 hover:bg-slate-200'
                          : 'border border-white/15 bg-white/5 text-white hover:bg-white/10'
                    }`}
                  >
                    <span>{isFree ? 'Start Free Forever' : `Start ${plan.name} Trial`}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* 4-Plan Comparison Matrix */}
          <div className="mt-14 overflow-hidden rounded-2xl border border-white/10 bg-[#0b1020]">
            <div className="px-6 py-4 border-b border-white/10 font-display text-sm font-bold text-white">
              Plan Feature Comparison
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="px-5 py-3.5 font-medium">Capability</th>
                    <th className="px-4 py-3.5 font-semibold text-white">Free (₹0)</th>
                    <th className="px-4 py-3.5 font-semibold text-white">Starter (₹199)</th>
                    <th className="px-4 py-3.5 font-semibold text-cyan-300">Growth (₹499)</th>
                    <th className="px-4 py-3.5 font-semibold text-white">Enterprise (₹999)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {COMPARISON_ROWS.map((row) => (
                    <tr key={row.feature} className="hover:bg-white/[0.02]">
                      <td className="px-5 py-3 font-medium text-slate-200 whitespace-nowrap">{row.feature}</td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{row.free}</td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{row.starter}</td>
                      <td className="px-4 py-3 text-cyan-200 font-medium whitespace-nowrap">{row.growth}</td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">{row.enterprise}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* FAQ ACCORDION */}
        <section id="faq" className="mx-auto max-w-4xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="text-center mb-10">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-400">Questions</div>
            <h2 className="mt-2 font-display text-3xl font-bold text-white tracking-tight">Frequently Asked Questions</h2>
          </div>
          <div className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#0b1020]">
            {FAQ_ITEMS.map((item, idx) => {
              const open = openFaqIdx === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(open ? null : idx)}
                    className="w-full flex items-center justify-between gap-4 px-6 py-4 text-left cursor-pointer hover:bg-white/[0.02]"
                  >
                    <span className="font-display text-sm font-semibold text-white">{item.q}</span>
                    <ChevronDown className={`h-4 w-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180 text-cyan-300' : ''}`} />
                  </button>
                  {open && (
                    <div className="px-6 pb-5 text-sm leading-relaxed text-slate-300">{item.a}</div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* CLOSING CTA */}
        <section className="mx-auto max-w-7xl px-4 pb-20 pt-8 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-3xl border border-indigo-400/30 bg-gradient-to-br from-indigo-950/90 via-[#0d1428] to-cyan-950/60 p-8 sm:p-14 text-center">
            <Sparkles className="h-7 w-7 text-cyan-300 mx-auto mb-4" />
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-white tracking-tight text-balance max-w-2xl mx-auto">
              Launch your GST billing workspace in under 60 seconds.
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
              Start on the ₹0 Free Forever plan with instant UPI QR invoicing, automated welcome emails, and GSTR-1 exports.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => openSignupFlow('free')}
                className="h-12 inline-flex items-center gap-2 rounded-xl bg-white px-7 text-sm font-semibold text-slate-950 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                <span>Create Free Account</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={openSignInFlow}
                className="h-12 inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-7 text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                <span>Sign In to Workspace</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="relative z-10 border-t border-white/10 bg-[#050811] py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            <div className="md:col-span-5 space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-cyan-400 text-slate-950 font-display font-bold text-xs">
                  V
                </div>
                <span className="font-display text-sm font-bold text-white">VyaparFlow GST</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400 max-w-sm">
                A cloud GST invoicing, direct UPI QR collection, inventory, and tax-reporting platform built and operated by <strong className="text-slate-200">Allientic Lab Technologies</strong> for Indian businesses.
              </p>
              <div className="text-xs text-slate-400">
                Support: <a href="mailto:support@allienticlab.in" className="text-indigo-300 hover:underline">support@allienticlab.in</a>
              </div>
            </div>

            <div className="md:col-span-3 space-y-2.5 text-xs">
              <div className="font-display font-semibold text-white">Product</div>
              <div className="flex flex-col gap-2 text-slate-400">
                <a href="#features" className="hover:text-white transition-colors">Features Overview</a>
                <a href="#studio" className="hover:text-white transition-colors">Invoice Templates</a>
                <a href="#pricing" className="hover:text-white transition-colors">Plans &amp; Pricing</a>
                <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
              </div>
            </div>

            <div className="md:col-span-4 space-y-2.5 text-xs">
              <div className="font-display font-semibold text-white">Allientic Lab Technologies · Legal</div>
              <div className="flex flex-col items-start gap-2 text-slate-400">
                <button type="button" onClick={() => setLegalModal('terms')} className="hover:text-white transition-colors cursor-pointer">
                  Terms of Service &amp; Conditions
                </button>
                <button type="button" onClick={() => setLegalModal('privacy')} className="hover:text-white transition-colors cursor-pointer">
                  Privacy Policy
                </button>
                <button type="button" onClick={() => setLegalModal('refund')} className="hover:text-white transition-colors cursor-pointer">
                  Refund &amp; Cancellation Policy
                </button>
                <button type="button" onClick={() => setLegalModal('contact')} className="hover:text-white transition-colors cursor-pointer">
                  About &amp; Contact Us
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-slate-500">
            <div>© {new Date().getFullYear()} Allientic Lab Technologies. All rights reserved.</div>
            <div className="flex flex-wrap items-center gap-5 text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Smartphone className="h-3.5 w-3.5" />
                Direct UPI QR
              </span>
              <span className="inline-flex items-center gap-1">
                <Building2 className="h-3.5 w-3.5" />
                Multi-GSTIN Ready
              </span>
              <span className="inline-flex items-center gap-1">
                <User className="h-3.5 w-3.5" />
                Client Portal
              </span>
            </div>
          </div>
        </div>
      </footer>

      {/* Legal & Company Info Modals (Allientic Lab Technologies) */}
      <Modal
        open={Boolean(legalModal)}
        onOpenChange={(o) => !o && setLegalModal(null)}
        title={
          legalModal === 'terms'
            ? 'Terms of Service & Conditions'
            : legalModal === 'privacy'
              ? 'Privacy Policy'
              : legalModal === 'refund'
                ? 'Refund & Cancellation Policy'
                : 'Allientic Lab Technologies — About & Contact'
        }
        description="Effective Date: December 2026 · Operated by Allientic Lab Technologies"
        maxWidth="max-w-2xl"
      >
        {legalModal === 'terms' && (
          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-h-[65vh] overflow-y-auto pr-1">
            <p>
              Welcome to <strong>VyaparFlow GST</strong>, a software product owned and operated by <strong>Allientic Lab Technologies</strong>. By creating an account or using this service, you agree to the following Terms of Service and Conditions.
            </p>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">1. Account Registration &amp; Security</h4>
              <p className="mt-1">
                You agree to provide accurate business and contact information when registering and to keep your login password confidential. You are responsible for all activity carried out under your account and any team members you invite.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">2. Free Forever &amp; Paid Subscription Plans</h4>
              <p className="mt-1">
                VyaparFlow GST offers a ₹0 Free Forever plan subject to monthly usage limits and optional paid plans (Starter, Growth, Enterprise) billed monthly or annually plus applicable GST (18%). Allientic Lab Technologies may send renewal invoices and reminders before a paid cycle expires.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">3. Direct Customer Payments</h4>
              <p className="mt-1">
                When you display your Bank Account details or UPI ID on customer invoices, payments from your buyers go directly to you. Allientic Lab Technologies is not a party to transactions between you and your customers and charges zero commission on your invoice collections.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">4. GST Filing &amp; Tax Compliance Responsibility</h4>
              <p className="mt-1">
                VyaparFlow GST provides calculation tools, templates, and report exports to simplify accounting. You and your Chartered Accountant remain solely responsible for verifying invoice accuracy, HSN/SAC codes, tax rates, and final returns filed with government tax authorities.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">5. Acceptable Use</h4>
              <p className="mt-1">
                You must not use the service for fraudulent invoicing, unlawful goods/services, unauthorized access attempts, or distributing harmful content. Accounts violating these terms may be suspended without notice.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">6. Data Ownership &amp; Intellectual Property</h4>
              <p className="mt-1">
                You retain full ownership of all business records, invoices, and customer data you enter. The VyaparFlow GST name, design, templates, and software remain the exclusive intellectual property of Allientic Lab Technologies.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">7. Service Availability &amp; Limitation of Liability</h4>
              <p className="mt-1">
                Allientic Lab Technologies works to maintain reliable uptime and secure backups, though uninterrupted access cannot be guaranteed during maintenance or unforeseen outages. To the maximum extent permitted by Indian law, total liability is limited to the subscription fees paid by you in the preceding 3 months.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">8. Governing Law &amp; Changes</h4>
              <p className="mt-1">
                These Terms are governed by the laws of India. Allientic Lab Technologies may update these Terms periodically; continued use of VyaparFlow GST constitutes acceptance of the revised Terms.
              </p>
            </div>
          </div>
        )}

        {legalModal === 'privacy' && (
          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-h-[65vh] overflow-y-auto pr-1">
            <p>
              <strong>Allientic Lab Technologies</strong> respects your privacy and safeguards your business and customer data.
            </p>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">Information We Collect</h4>
              <p className="mt-1">
                We store only the information needed to run your workspace: your name, business email, trade name, GSTIN (optional), bank/UPI details you choose to display on invoices, customer/vendor records, items, invoices, and billing history.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">How We Use Your Data</h4>
              <p className="mt-1">
                Your data is used strictly to generate invoices, render your payment QR codes, prepare GST summary reports, send account welcome/renewal messages, and provide customer support. We never sell or rent your data to advertisers or third parties.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">Data Security &amp; Your Rights</h4>
              <p className="mt-1">
                Passwords are stored securely using industry-standard cryptographic hashing, and workspace access is strictly separated per business. You may export your records or request account deletion anytime by emailing{' '}
                <a href="mailto:support@allienticlab.in" className="text-indigo-600 dark:text-indigo-400 underline">
                  support@allienticlab.in
                </a>.
              </p>
            </div>
          </div>
        )}

        {legalModal === 'refund' && (
          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-h-[65vh] overflow-y-auto pr-1">
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">Free Forever Plan</h4>
              <p className="mt-1">
                The Free Forever plan costs ₹0 and carries no billing commitment or cancellation fee.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">Plan Cancellation</h4>
              <p className="mt-1">
                You may switch back to the Free plan or cancel a paid subscription anytime from your billing screen. Your paid access remains active through the end of your current paid billing period.
              </p>
            </div>
            <div>
              <h4 className="font-display font-semibold text-slate-900 dark:text-white">Refund Eligibility</h4>
              <p className="mt-1">
                Duplicate charges or verified accidental payments reported within 7 days of billing are eligible for a full refund to the original payment method. Please contact{' '}
                <a href="mailto:support@allienticlab.in" className="text-indigo-600 dark:text-indigo-400 underline">
                  support@allienticlab.in
                </a>{' '}
                with your invoice number for fast resolution.
              </p>
            </div>
          </div>
        )}

        {legalModal === 'contact' && (
          <div className="space-y-4 text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              <strong>Allientic Lab Technologies</strong> builds modern, reliable business and compliance software crafted specifically for Indian entrepreneurs, retailers, and growing teams.
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Company</span>
                <span className="font-semibold text-slate-900 dark:text-white">Allientic Lab Technologies</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Product</span>
                <span className="font-semibold text-slate-900 dark:text-white">VyaparFlow GST</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Email Support</span>
                <a href="mailto:support@allienticlab.in" className="font-mono text-indigo-600 dark:text-indigo-400 hover:underline">
                  support@allienticlab.in
                </a>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Website</span>
                <span className="font-mono text-slate-900 dark:text-white">vyaparflow.allienticlab.in</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Support Hours</span>
                <span className="text-slate-900 dark:text-white">Mon – Sat, 9:30 AM – 6:30 PM IST</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Free Instant PDF Invoice Generator Modal */}
      <FreeInvoiceGeneratorModal
        open={freeGeneratorOpen}
        onClose={() => setFreeGeneratorOpen(false)}
        onStartTrial={() => {
          setFreeGeneratorOpen(false);
          openSignupFlow('free');
        }}
      />

      {/* Fallback Sign-In Modal */}
      <Modal open={signInOpen} onOpenChange={setSignInOpen} title="Sign in to VyaparFlow GST" maxWidth="max-w-md">
        <form onSubmit={handleFallbackSignIn} className="space-y-3">
          <Input
            required
            type="email"
            placeholder="Work Email"
            value={loginEmail}
            onChange={(e) => setLoginEmail(e.target.value)}
          />
          <Input
            required
            type="password"
            placeholder="Password"
            value={loginPassword}
            onChange={(e) => setLoginPassword(e.target.value)}
          />
          <Button type="submit" className="w-full" disabled={authBusy}>
            {authBusy ? 'Signing in...' : 'Sign In'}
          </Button>
        </form>
      </Modal>

      {/* Fallback Quick Signup Modal */}
      <Modal
        open={registerOpen}
        onOpenChange={setRegisterOpen}
        title={`Create Account — ${getPlanById(regForm.planId).name} Plan`}
        description={
          regForm.planId === 'free'
            ? 'Free Forever (₹0/mo). No card required.'
            : `Includes 14-day free trial, then ${formatINR(getPlanPriceInr(regForm.planId, billingCycle)).replace(/\.00$/, '')}/${billingCycle === 'annual' ? 'yr' : 'mo'}.`
        }
        maxWidth="max-w-md"
      >
        <form onSubmit={handleFallbackRegister} className="space-y-3">
          <Input
            required
            placeholder="Full Name"
            value={regForm.name}
            onChange={(e) => setRegForm({ ...regForm, name: e.target.value })}
          />
          <Input
            required
            type="email"
            placeholder="Work Email"
            value={regForm.email}
            onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
          />
          <Input
            required
            type="password"
            minLength={6}
            placeholder="Password (min 6 characters)"
            value={regForm.password}
            onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
          />
          <Input
            placeholder="Business Name"
            value={regForm.businessName}
            onChange={(e) => setRegForm({ ...regForm, businessName: e.target.value })}
          />
          <Input
            maxLength={15}
            placeholder="GSTIN (Optional)"
            value={regForm.gstin}
            onChange={(e) => setRegForm({ ...regForm, gstin: e.target.value.toUpperCase() })}
            className="font-mono"
          />
          <Button type="submit" className="w-full" disabled={authBusy}>
            {authBusy ? 'Creating Workspace...' : 'Create Account'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
