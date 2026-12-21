export type PlanId = 'starter' | 'growth' | 'enterprise';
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
    id: 'starter',
    name: 'Starter',
    targetAudience: 'For solo founders & small traders',
    tagline: 'Essential GST billing, UPI collections, and GSTR filing exports.',
    monthlyPriceInr: 499,
    annualMonthlyPriceInr: 399,
    annualTotalInr: 4788,
    trialDays: 14,
    limits: {
      invoicesPerMonth: 150,
      teamUsers: 2,
      businesses: 1,
      branches: 1,
      warehouses: 1,
    },
    capabilities: [
      'Up to 150 GST tax invoices / month',
      '1 Business GSTIN & 2 Team Users',
      '10 PDF & thermal invoice templates with UPI QR',
      'PayU & Zoho Payments SDK links',
      'GSTR-1 & GSTR-3B JSON/CSV reports',
    ],
  },
  {
    id: 'growth',
    name: 'Growth',
    targetAudience: 'For growing SMBs, distributors & retailers',
    tagline: 'Full inventory, POS billing, e-Invoicing, and automated reminders.',
    monthlyPriceInr: 1499,
    annualMonthlyPriceInr: 1199,
    annualTotalInr: 14388,
    trialDays: 14,
    recommended: true,
    limits: {
      invoicesPerMonth: 1500,
      teamUsers: 10,
      businesses: 3,
      branches: 5,
      warehouses: 5,
    },
    capabilities: [
      'Up to 1,500 GST invoices / month',
      '3 Businesses, 5 Branches & 10 Team Users',
      'NIC IRP e-Invoicing (IRN) & E-Way Bills',
      'Offline-ready POS & 5 Warehouses',
      'Automated email reminders (SMTP / Resend)',
      'Customer Portal & Online Storefront link',
    ],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    targetAudience: 'For multi-branch enterprises & CA firms',
    tagline: 'Unlimited billing volume, multi-entity consolidation, and Tally sync.',
    monthlyPriceInr: 3999,
    annualMonthlyPriceInr: 3199,
    annualTotalInr: 38388,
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
      'Tally XML & Bulk Excel/CSV automation',
      'Encrypted PayU, Zoho & IRP API key vault',
      'Immutable audit logs & priority onboarding',
    ],
  },
];

export function getPlanById(planId: string | undefined | null): SubscriptionPlan {
  return SUBSCRIPTION_PLANS.find((p) => p.id === planId) ?? SUBSCRIPTION_PLANS[1]!;
}

export function getPlanPriceInr(planId: PlanId, cycle: BillingCycle): number {
  const plan = getPlanById(planId);
  return cycle === 'annual' ? plan.annualTotalInr : plan.monthlyPriceInr;
}
