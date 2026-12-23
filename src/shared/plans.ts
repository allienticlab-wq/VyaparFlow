export type PlanId = 'free' | 'starter' | 'growth' | 'enterprise';
export type BillingCycle = 'monthly' | 'annual';

export interface SubscriptionPlan {
  id: PlanId;
  name: string;
  targetAudience: string;
  tagline: string;
  monthlyPriceInr: number;
  annualMonthlyPriceInr: number;
  annualTotalInr: number;
  trialDays: number;
  isFree?: boolean;
  recommended?: boolean;
  limits: {
    invoicesPerMonth: number; // -1 = unlimited
    teamUsers: number; // -1 = unlimited
    businesses: number;
    branches: number;
    warehouses: number;
  };
  capabilities: string[];
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: 'free',
    name: 'Free',
    targetAudience: 'For freelancers, new shops & solo billing',
    tagline: 'Free forever GST invoicing with your own Bank Details & UPI QR.',
    monthlyPriceInr: 0,
    annualMonthlyPriceInr: 0,
    annualTotalInr: 0,
    trialDays: 0,
    isFree: true,
    limits: {
      invoicesPerMonth: 25,
      teamUsers: 1,
      businesses: 1,
      branches: 1,
      warehouses: 1,
    },
    capabilities: [
      'Up to 25 GST tax invoices / month',
      '1 Business GSTIN & 1 User login',
      'Bank Details & customizable UPI QR collection',
      'Standard PDF & WhatsApp invoice share links',
      'GSTR-1 B2B, B2C & HSN Excel/CSV export',
      'Includes subtle "Powered by VyaparFlow" invoice footer',
    ],
  },
  {
    id: 'starter',
    name: 'Starter',
    targetAudience: 'For solo founders & small traders',
    tagline: 'Affordable GST billing, quotes, POS receipts, and GSTR exports.',
    monthlyPriceInr: 199,
    annualMonthlyPriceInr: 166,
    annualTotalInr: 1990,
    trialDays: 14,
    limits: {
      invoicesPerMonth: 250,
      teamUsers: 3,
      businesses: 1,
      branches: 2,
      warehouses: 2,
    },
    capabilities: [
      'Up to 250 GST tax invoices / month',
      '1 Business, 2 Branch GSTINs & 3 Team Users',
      '10 PDF & thermal invoice templates with UPI QR',
      'Quotes, Proformas & Delivery Challans',
      'GSTR-1 & GSTR-3B JSON, CSV & Excel exports',
      'Includes subtle "Powered by VyaparFlow" invoice footer',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    targetAudience: 'For growing SMBs, distributors & retailers',
    tagline: 'Full inventory, POS billing, e-Invoicing, and automated reminders.',
    monthlyPriceInr: 499,
    annualMonthlyPriceInr: 416,
    annualTotalInr: 4990,
    trialDays: 14,
    recommended: true,
    limits: {
      invoicesPerMonth: 2500,
      teamUsers: 10,
      businesses: 3,
      branches: 5,
      warehouses: 5,
    },
    capabilities: [
      'Up to 2,500 GST invoices / month',
      '3 Businesses, 5 Branches & 10 Team Users',
      'e-Invoicing (IRN) & E-Way Bill generation',
      'Offline-ready retail counter & 5 Warehouses',
      'Automated invoice & due-date email reminders',
      'Customer Portal & Online Catalog link',
      'White-label invoices (no VyaparFlow branding)',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    targetAudience: 'For multi-branch enterprises & CA firms',
    tagline: 'Unlimited billing volume, multi-entity consolidation, and Tally sync.',
    monthlyPriceInr: 999,
    annualMonthlyPriceInr: 833,
    annualTotalInr: 9990,
    trialDays: 14,
    limits: {
      invoicesPerMonth: -1,
      teamUsers: -1,
      businesses: 15,
      branches: 25,
      warehouses: 25,
    },
    capabilities: [
      'Unlimited GST invoices, quotes & POS bills',
      'Up to 15 Businesses & 25 Branch GSTINs',
      'Unlimited team logins with granular role permissions',
      'Tally XML & Bulk Excel/CSV data import',
      'Complete GST return preparation & compliance tools',
      'Full activity history & priority onboarding',
      'White-label invoices (no VyaparFlow branding)',
    ],
  },
];

export function isFreePlan(planId: string | undefined | null): boolean {
  return planId === 'free';
}

export function getPlanById(planId: string | undefined | null): SubscriptionPlan {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) ?? SUBSCRIPTION_PLANS[0]!;
}

export function getPlanPriceInr(planId: PlanId, cycle: BillingCycle): number {
  const plan = getPlanById(planId);
  return cycle === 'annual' ? plan.annualTotalInr : plan.monthlyPriceInr;
}

/**
 * Determines whether invoices, PDFs, thermal receipts, and shared portals
 * should show the "Powered by VyaparFlow" footer.
 * When the server provides the resolved `custom_branding` feature entitlement
 * (which respects plan matrix, tenant overrides, and white-label add-ons),
 * that value is authoritative; otherwise Free and Starter show branding.
 */
export function shouldShowPlatformBranding(
  planId?: string | null,
  customBrandingEnabled?: boolean | null,
): boolean {
  if (typeof customBrandingEnabled === 'boolean') {
    return !customBrandingEnabled;
  }
  const normalized = (planId || 'free').trim().toLowerCase();
  return normalized === 'free' || normalized === 'starter';
}
