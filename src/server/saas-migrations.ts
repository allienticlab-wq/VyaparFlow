import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { sql } from 'drizzle-orm';
import { db, pool } from '../db/index.ts';
import {
  featureRegistry,
  platformSettings,
  saasAddons,
  saasPlanFeatures,
  saasPlans,
  saasPlanVersions,
} from '../db/schema.ts';
import { SUBSCRIPTION_PLANS } from '../shared/plans.ts';

export interface SeedFeatureDef {
  key: string;
  name: string;
  description: string;
  category: 'core' | 'sales' | 'compliance' | 'operations' | 'channels' | 'platform';
  valueType: 'boolean' | 'limit';
  defaultLimit: number;
  limitPeriod: 'monthly' | 'daily' | 'yearly' | 'lifetime';
  dependsOn?: string[];
  isQuotaResource?: boolean;
  sortOrder: number;
}

export const INITIAL_FEATURE_REGISTRY: SeedFeatureDef[] = [
  { key: 'invoice_management', name: 'GST Tax Invoicing', description: 'Create, edit, finalize, print, and export GST tax invoices.', category: 'core', valueType: 'limit', defaultLimit: 25, limitPeriod: 'monthly', isQuotaResource: true, sortOrder: 10 },
  { key: 'quotation_management', name: 'Quotes & Proforma Invoices', description: 'Create estimates, proformas, and convert them to invoices.', category: 'sales', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 20 },
  { key: 'recurring_invoices', name: 'Recurring Invoices', description: 'Automated scheduled billing profiles (weekly/monthly/yearly).', category: 'sales', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['invoice_management'], sortOrder: 30 },
  { key: 'credit_notes', name: 'Credit & Debit Notes', description: 'Issue sales returns, adjustments, and refund notes.', category: 'sales', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['invoice_management'], sortOrder: 40 },
  { key: 'delivery_challans', name: 'Delivery Challans', description: 'Create dispatch challans and convert to tax bills.', category: 'sales', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 50 },
  { key: 'customer_management', name: 'Customers & Vendors', description: 'Maintain GSTIN, billing/shipping addresses, credit limits, and contacts.', category: 'core', valueType: 'limit', defaultLimit: -1, limitPeriod: 'lifetime', isQuotaResource: true, sortOrder: 60 },
  { key: 'product_management', name: 'Items & HSN Catalog', description: 'Manage goods/services, HSN/SAC codes, pricing, and GST slabs.', category: 'operations', valueType: 'limit', defaultLimit: -1, limitPeriod: 'lifetime', isQuotaResource: true, sortOrder: 70 },
  { key: 'inventory_management', name: 'Multi-Warehouse Inventory', description: 'Track stock quantities, movements, low-stock alerts, and warehouses.', category: 'operations', valueType: 'limit', defaultLimit: 1, limitPeriod: 'lifetime', isQuotaResource: true, sortOrder: 80 },
  { key: 'purchase_orders', name: 'Purchases & ITC', description: 'Record purchase orders, vendor bills, and input tax credit eligibility.', category: 'operations', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 90 },
  { key: 'expense_management', name: 'Expenses & Billables', description: 'Track operating expenses, GST paid, receipts, and billable rebilling.', category: 'operations', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 100 },
  { key: 'time_tracking', name: 'Projects & Time Tracking', description: 'Log client hours and convert billable tasks to invoices.', category: 'operations', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 110 },
  { key: 'payment_management', name: 'Payments & UPI QR Links', description: 'Record split payments, TDS deductions, refunds, and UPI QR codes.', category: 'core', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 120 },
  { key: 'payment_gateway', name: 'Online Payment Gateways', description: 'Accept card/UPI/netbanking payments via PayU, Zoho Payments, or PayGlocal.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['payment_management'], sortOrder: 130 },
  { key: 'gst_invoicing', name: 'GSTR-1 & GSTR-3B Reports', description: 'Generate GST return summaries in JSON, CSV, and Excel formats.', category: 'compliance', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 140 },
  { key: 'einvoice_irn', name: 'e-Invoicing (IRN)', description: 'Generate and cancel NIC IRP e-Invoice IRN and signed QR codes.', category: 'compliance', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['gst_invoicing'], sortOrder: 150 },
  { key: 'eway_bill', name: 'E-Way Bill Generation', description: 'Generate and manage Part-A/Part-B GST E-Way Bills.', category: 'compliance', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['gst_invoicing'], sortOrder: 160 },
  { key: 'gstn_sync', name: 'Direct GSTN Portal Sync', description: 'Connect to GSTN GSP sandbox/live API for OTP auth and filing sync.', category: 'compliance', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['gst_invoicing'], sortOrder: 170 },
  { key: 'advanced_reports', name: 'Advanced Analytics & Tally XML', description: 'Tally XML export, ageing reports, P&L summaries, and CA packs.', category: 'compliance', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 180 },
  { key: 'pos_billing', name: 'POS Fast Billing (Offline)', description: 'High-speed retail counter billing with offline queue sync.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 190 },
  { key: 'online_storefront', name: 'Online Catalog & Storefront', description: 'Shareable public catalog link with order capture to invoices.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 200 },
  { key: 'customer_portal', name: 'Client Self-Service Portal', description: 'Password-protected portal for customers to view and pay bills.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 210 },
  { key: 'invoice_customization', name: '14 Invoice Templates & Vector PDF', description: 'Visual template gallery, accent colors, A4/A5/thermal vector PDFs.', category: 'core', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 220 },
  { key: 'custom_branding', name: 'White-Label Branding', description: 'Custom logo, brand palette, and remove platform watermark.', category: 'platform', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 230 },
  { key: 'email_integration', name: 'Custom SMTP & Auto-Reminders', description: 'Own SMTP/Resend setup, quiet-hours reminders, and open tracking.', category: 'channels', valueType: 'limit', defaultLimit: 200, limitPeriod: 'monthly', isQuotaResource: true, sortOrder: 240 },
  { key: 'whatsapp_integration', name: 'WhatsApp Invoice Sharing', description: 'Direct WhatsApp share links and automated notification credits.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 250 },
  { key: 'multi_currency', name: 'Multi-Currency & Exports', description: 'Issue export/LUT invoices in USD, EUR, GBP, AED with FX rates.', category: 'sales', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 260 },
  { key: 'multi_branch', name: 'Multi-Branch GSTINs', description: 'Manage multiple state GSTIN branches and invoice number series.', category: 'platform', valueType: 'limit', defaultLimit: 1, limitPeriod: 'lifetime', isQuotaResource: true, sortOrder: 270 },
  { key: 'team_management', name: 'Team Logins & Roles', description: 'Invite team members with Admin/Accountant/Sales/Staff/Viewer roles.', category: 'platform', valueType: 'limit', defaultLimit: 1, limitPeriod: 'lifetime', isQuotaResource: true, sortOrder: 280 },
  { key: 'custom_brand_fonts', name: 'Custom Brand Fonts (PDF)', description: 'Choose from 6 font presets or load custom Google Fonts for invoice PDFs.', category: 'core', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', dependsOn: ['invoice_customization'], sortOrder: 222 },
  { key: 'thermal_receipts', name: 'Thermal 80mm/58mm Headers', description: 'Standard, Compact, and Ultra-Compact thermal receipt layouts & print.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 224 },
  { key: 'share_links', name: 'Public Invoice Share Links', description: 'Generate live customer-facing links with optional passcode & expiry.', category: 'channels', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 226 },
  { key: 'upi_qr_deep_link', name: 'One-Tap UPI App & QR Pay', description: 'Direct GPay/PhonePe/Paytm deep-link button & scannable QR on invoices.', category: 'core', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 228 },
  { key: 'api_access', name: 'API & Webhook Access', description: 'Programmatic integration keys and outbound webhook events.', category: 'platform', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 290 },
  { key: 'data_export', name: 'Bulk Import & Full Backup', description: 'CSV/Excel export, item bulk import, and workspace JSON snapshots.', category: 'platform', valueType: 'boolean', defaultLimit: -1, limitPeriod: 'monthly', sortOrder: 300 },
];

const PLAN_FEATURE_MATRIX: Record<string, Record<string, { enabled: boolean; limit?: number }>> = {
  free: {
    invoice_management: { enabled: true, limit: 25 },
    quotation_management: { enabled: true },
    recurring_invoices: { enabled: false },
    credit_notes: { enabled: false },
    delivery_challans: { enabled: true },
    customer_management: { enabled: true, limit: 100 },
    product_management: { enabled: true, limit: 100 },
    inventory_management: { enabled: true, limit: 1 },
    purchase_orders: { enabled: false },
    expense_management: { enabled: true },
    time_tracking: { enabled: false },
    payment_management: { enabled: true },
    payment_gateway: { enabled: false },
    gst_invoicing: { enabled: true },
    einvoice_irn: { enabled: false },
    eway_bill: { enabled: false },
    gstn_sync: { enabled: false },
    advanced_reports: { enabled: false },
    pos_billing: { enabled: false },
    online_storefront: { enabled: false },
    customer_portal: { enabled: false },
    invoice_customization: { enabled: true },
    custom_branding: { enabled: false },
    custom_brand_fonts: { enabled: true },
    thermal_receipts: { enabled: true },
    share_links: { enabled: true },
    upi_qr_deep_link: { enabled: true },
    email_integration: { enabled: true, limit: 50 },
    whatsapp_integration: { enabled: true },
    multi_currency: { enabled: false },
    multi_branch: { enabled: true, limit: 1 },
    team_management: { enabled: true, limit: 1 },
    api_access: { enabled: false },
    data_export: { enabled: true },
  },
  starter: {
    invoice_management: { enabled: true, limit: 250 },
    quotation_management: { enabled: true },
    recurring_invoices: { enabled: true },
    credit_notes: { enabled: true },
    delivery_challans: { enabled: true },
    customer_management: { enabled: true, limit: 1000 },
    product_management: { enabled: true, limit: 1000 },
    inventory_management: { enabled: true, limit: 2 },
    purchase_orders: { enabled: true },
    expense_management: { enabled: true },
    time_tracking: { enabled: false },
    payment_management: { enabled: true },
    payment_gateway: { enabled: false },
    gst_invoicing: { enabled: true },
    einvoice_irn: { enabled: false },
    eway_bill: { enabled: false },
    gstn_sync: { enabled: false },
    advanced_reports: { enabled: true },
    pos_billing: { enabled: true },
    online_storefront: { enabled: false },
    customer_portal: { enabled: true },
    invoice_customization: { enabled: true },
    custom_branding: { enabled: false },
    custom_brand_fonts: { enabled: true },
    thermal_receipts: { enabled: true },
    share_links: { enabled: true },
    upi_qr_deep_link: { enabled: true },
    email_integration: { enabled: true, limit: 500 },
    whatsapp_integration: { enabled: true },
    multi_currency: { enabled: false },
    multi_branch: { enabled: true, limit: 2 },
    team_management: { enabled: true, limit: 3 },
    api_access: { enabled: false },
    data_export: { enabled: true },
  },
  growth: {
    invoice_management: { enabled: true, limit: 2500 },
    quotation_management: { enabled: true },
    recurring_invoices: { enabled: true },
    credit_notes: { enabled: true },
    delivery_challans: { enabled: true },
    customer_management: { enabled: true, limit: -1 },
    product_management: { enabled: true, limit: -1 },
    inventory_management: { enabled: true, limit: 5 },
    purchase_orders: { enabled: true },
    expense_management: { enabled: true },
    time_tracking: { enabled: true },
    payment_management: { enabled: true },
    payment_gateway: { enabled: true },
    gst_invoicing: { enabled: true },
    einvoice_irn: { enabled: true },
    eway_bill: { enabled: true },
    gstn_sync: { enabled: true },
    advanced_reports: { enabled: true },
    pos_billing: { enabled: true },
    online_storefront: { enabled: true },
    customer_portal: { enabled: true },
    invoice_customization: { enabled: true },
    custom_branding: { enabled: true },
    custom_brand_fonts: { enabled: true },
    thermal_receipts: { enabled: true },
    share_links: { enabled: true },
    upi_qr_deep_link: { enabled: true },
    email_integration: { enabled: true, limit: 2500 },
    whatsapp_integration: { enabled: true },
    multi_currency: { enabled: true },
    multi_branch: { enabled: true, limit: 5 },
    team_management: { enabled: true, limit: 10 },
    api_access: { enabled: false },
    data_export: { enabled: true },
  },
  enterprise: {
    invoice_management: { enabled: true, limit: -1 },
    quotation_management: { enabled: true },
    recurring_invoices: { enabled: true },
    credit_notes: { enabled: true },
    delivery_challans: { enabled: true },
    customer_management: { enabled: true, limit: -1 },
    product_management: { enabled: true, limit: -1 },
    inventory_management: { enabled: true, limit: 25 },
    purchase_orders: { enabled: true },
    expense_management: { enabled: true },
    time_tracking: { enabled: true },
    payment_management: { enabled: true },
    payment_gateway: { enabled: true },
    gst_invoicing: { enabled: true },
    einvoice_irn: { enabled: true },
    eway_bill: { enabled: true },
    gstn_sync: { enabled: true },
    advanced_reports: { enabled: true },
    pos_billing: { enabled: true },
    online_storefront: { enabled: true },
    customer_portal: { enabled: true },
    invoice_customization: { enabled: true },
    custom_branding: { enabled: true },
    custom_brand_fonts: { enabled: true },
    thermal_receipts: { enabled: true },
    share_links: { enabled: true },
    upi_qr_deep_link: { enabled: true },
    email_integration: { enabled: true, limit: -1 },
    whatsapp_integration: { enabled: true },
    multi_currency: { enabled: true },
    multi_branch: { enabled: true, limit: 25 },
    team_management: { enabled: true, limit: -1 },
    api_access: { enabled: true },
    data_export: { enabled: true },
  },
};

const INITIAL_ADDONS = [
  { slug: 'extra-invoices-500', name: '+500 Monthly Invoices', description: 'Add 500 extra GST invoices per billing month.', resourceKey: 'invoicesPerMonth', quotaDelta: 500, billingType: 'recurring', priceInr: 149 },
  { slug: 'extra-team-5', name: '+5 Team Users', description: 'Add 5 extra staff or accountant seats.', resourceKey: 'teamUsers', quotaDelta: 5, billingType: 'recurring', priceInr: 199 },
  { slug: 'extra-branch-2', name: '+2 Branch GSTINs', description: 'Add 2 additional state GSTIN branch profiles.', resourceKey: 'branches', quotaDelta: 2, billingType: 'recurring', priceInr: 249 },
  { slug: 'extra-warehouse-2', name: '+2 Warehouses', description: 'Track inventory across 2 additional warehouse locations.', resourceKey: 'warehouses', quotaDelta: 2, billingType: 'recurring', priceInr: 149 },
  { slug: 'white-label-branding', name: 'White-Label Branding', description: 'Remove platform attribution from PDFs and portals.', resourceKey: 'custom_branding', quotaDelta: 1, billingType: 'recurring', priceInr: 299 },
  { slug: 'api-access-pack', name: 'API & Webhook Access', description: 'Enable programmatic API integration for your workspace.', resourceKey: 'api_access', quotaDelta: 1, billingType: 'recurring', priceInr: 399 },
];

let migrationPromise: Promise<void> | null = null;

/**
 * Non-destructive, idempotent schema creation & baseline SaaS seeding.
 * Safe to invoke on every server start without altering or dropping existing data.
 */
export async function ensureSaasSchemaAndSeed(): Promise<void> {
  if (migrationPromise) return migrationPromise;
  migrationPromise = (async () => {
    // 0. Ensure all core application tables exist (handles fresh EasyPanel/Docker DBs even if drizzle-kit push is skipped)
    try {
      const schemaDir = path.dirname(fileURLToPath(import.meta.url));
      const bootstrapSqlPath = path.resolve(schemaDir, '../db/bootstrap.sql');
      if (fs.existsSync(bootstrapSqlPath)) {
        const bootstrapSql = fs.readFileSync(bootstrapSqlPath, 'utf8');
        await pool.query(bootstrapSql);
        console.log('[Schema Bootstrap] Verified all base PostgreSQL tables.');
      }
    } catch (bootErr) {
      const pgErr = bootErr as { code?: string; cause?: { code?: string }; message?: string };
      const code = pgErr?.cause?.code ?? pgErr?.code;
      if (code === '42501') {
        console.log('[Schema Bootstrap] Runtime DB role lacks CREATE privilege; skipping auto-DDL.');
      } else {
        console.error('[Schema Bootstrap] Error applying bootstrap.sql:', {
          code: code || 'UNKNOWN',
          message: pgErr?.message || String(bootErr),
        });
        throw bootErr;
      }
    }

    // 1. Additive columns on existing tables (skipped when runtime DB role is not table owner, e.g. Cloud SQL managed app user)
    try {
      await db.execute(sql`
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS suspended_reason text NOT NULL DEFAULT '';
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS archived_at timestamp;
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS deletion_requested_at timestamp;
        ALTER TABLE organizations ADD COLUMN IF NOT EXISTS custom_limits jsonb NOT NULL DEFAULT '{}'::jsonb;

        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_version integer NOT NULL DEFAULT 1;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS grace_ends_at timestamp;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancelled_at timestamp;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS cancel_at_period_end boolean NOT NULL DEFAULT false;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS scheduled_plan_id text;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS scheduled_cycle text;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS is_complimentary boolean NOT NULL DEFAULT false;
        ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS coupon_code text NOT NULL DEFAULT '';

        ALTER TABLE subscription_invoices ADD COLUMN IF NOT EXISTS discount_inr double precision NOT NULL DEFAULT 0;
        ALTER TABLE subscription_invoices ADD COLUMN IF NOT EXISTS coupon_code text NOT NULL DEFAULT '';
        ALTER TABLE subscription_invoices ADD COLUMN IF NOT EXISTS refunded_inr double precision NOT NULL DEFAULT 0;

        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS payglocal_enabled boolean NOT NULL DEFAULT true;
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS payglocal_mode text NOT NULL DEFAULT 'sandbox';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS payglocal_merchant_id text NOT NULL DEFAULT '';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS payglocal_api_key_enc text NOT NULL DEFAULT '';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS payglocal_webhook_secret_enc text NOT NULL DEFAULT '';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS zoho_cpaas_region text NOT NULL DEFAULT 'in';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS zoho_cpaas_api_key_enc text NOT NULL DEFAULT '';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS zoho_cpaas_from_email text NOT NULL DEFAULT '';
        ALTER TABLE org_integrations ADD COLUMN IF NOT EXISTS zoho_cpaas_from_name text NOT NULL DEFAULT '';
      `);
    } catch (ddlErr) {
      const code = (ddlErr as { code?: string; cause?: { code?: string } })?.cause?.code ?? (ddlErr as { code?: string })?.code;
      if (code !== '42501' && code !== '42P01') throw ddlErr;
      if (code === '42P01') {
        console.warn('[SaaS Schema] Base tables not found yet; run drizzle-kit push to initialize schema.');
      }
    }

    // 2. Create normalized SaaS tables if they do not already exist
    try {
      await db.execute(sql`
      CREATE TABLE IF NOT EXISTS platform_settings (
        id serial PRIMARY KEY,
        singleton_key text NOT NULL UNIQUE DEFAULT 'default',
        platform_name text NOT NULL DEFAULT 'VyaparFlow GST',
        tagline text NOT NULL DEFAULT 'GST Billing, Inventory & Compliance SaaS',
        logo_url text NOT NULL DEFAULT '',
        favicon_url text NOT NULL DEFAULT '',
        primary_color text NOT NULL DEFAULT '#4f46e5',
        default_currency text NOT NULL DEFAULT 'INR',
        default_timezone text NOT NULL DEFAULT 'Asia/Kolkata',
        gst_rate_percent double precision NOT NULL DEFAULT 18,
        platform_gstin text NOT NULL DEFAULT '',
        legal_entity_name text NOT NULL DEFAULT 'Allientic Lab Technologies',
        support_email text NOT NULL DEFAULT 'support@vyaparflow.in',
        support_phone text NOT NULL DEFAULT '',
        registration_enabled boolean NOT NULL DEFAULT true,
        require_email_verification boolean NOT NULL DEFAULT false,
        default_plan_id text NOT NULL DEFAULT 'free',
        default_trial_days integer NOT NULL DEFAULT 14,
        default_grace_days integer NOT NULL DEFAULT 7,
        maintenance_mode boolean NOT NULL DEFAULT false,
        maintenance_message text NOT NULL DEFAULT 'Scheduled maintenance in progress. Please check back shortly.',
        terms_url text NOT NULL DEFAULT '',
        privacy_url text NOT NULL DEFAULT '',
        data_retention_days integer NOT NULL DEFAULT 2555,
        email_provider text NOT NULL DEFAULT 'sandbox',
        smtp_host text NOT NULL DEFAULT '',
        smtp_port integer NOT NULL DEFAULT 587,
        smtp_user text NOT NULL DEFAULT '',
        smtp_pass_enc text NOT NULL DEFAULT '',
        smtp_from text NOT NULL DEFAULT '',
        resend_api_key_enc text NOT NULL DEFAULT '',
        razorpay_key_id text NOT NULL DEFAULT '',
        razorpay_key_secret_enc text NOT NULL DEFAULT '',
        stripe_publishable_key text NOT NULL DEFAULT '',
        stripe_secret_key_enc text NOT NULL DEFAULT '',
        cashfree_app_id text NOT NULL DEFAULT '',
        cashfree_secret_key_enc text NOT NULL DEFAULT '',
        whatsapp_provider text NOT NULL DEFAULT 'none',
        whatsapp_api_key_enc text NOT NULL DEFAULT '',
        sms_provider text NOT NULL DEFAULT 'none',
        sms_api_key_enc text NOT NULL DEFAULT '',
        payglocal_enabled boolean NOT NULL DEFAULT false,
        payglocal_mode text NOT NULL DEFAULT 'sandbox',
        payglocal_merchant_id text NOT NULL DEFAULT '',
        payglocal_api_key_enc text NOT NULL DEFAULT '',
        payglocal_webhook_secret_enc text NOT NULL DEFAULT '',
        updated_at timestamp NOT NULL DEFAULT now()
      );

      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS payglocal_enabled boolean NOT NULL DEFAULT false;
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS payglocal_mode text NOT NULL DEFAULT 'sandbox';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS payglocal_merchant_id text NOT NULL DEFAULT '';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS payglocal_api_key_enc text NOT NULL DEFAULT '';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS payglocal_webhook_secret_enc text NOT NULL DEFAULT '';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS zoho_cpaas_region text NOT NULL DEFAULT 'in';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS zoho_cpaas_api_key_enc text NOT NULL DEFAULT '';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS zoho_cpaas_from_email text NOT NULL DEFAULT '';
      ALTER TABLE platform_settings ADD COLUMN IF NOT EXISTS zoho_cpaas_from_name text NOT NULL DEFAULT '';

      CREATE TABLE IF NOT EXISTS feature_registry (
        id serial PRIMARY KEY,
        key text NOT NULL UNIQUE,
        name text NOT NULL,
        description text NOT NULL DEFAULT '',
        category text NOT NULL DEFAULT 'core',
        value_type text NOT NULL DEFAULT 'boolean',
        default_limit integer NOT NULL DEFAULT -1,
        limit_period text NOT NULL DEFAULT 'monthly',
        depends_on jsonb NOT NULL DEFAULT '[]'::jsonb,
        global_enabled boolean NOT NULL DEFAULT true,
        is_quota_resource boolean NOT NULL DEFAULT false,
        sort_order integer NOT NULL DEFAULT 0,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS saas_plans (
        id serial PRIMARY KEY,
        slug text NOT NULL UNIQUE,
        name text NOT NULL,
        target_audience text NOT NULL DEFAULT '',
        tagline text NOT NULL DEFAULT '',
        description text NOT NULL DEFAULT '',
        currency text NOT NULL DEFAULT 'INR',
        monthly_price_inr double precision NOT NULL DEFAULT 0,
        quarterly_price_inr double precision NOT NULL DEFAULT 0,
        half_yearly_price_inr double precision NOT NULL DEFAULT 0,
        annual_price_inr double precision NOT NULL DEFAULT 0,
        lifetime_price_inr double precision NOT NULL DEFAULT 0,
        setup_fee_inr double precision NOT NULL DEFAULT 0,
        tax_rate_percent double precision NOT NULL DEFAULT 18,
        trial_days integer NOT NULL DEFAULT 14,
        grace_days integer NOT NULL DEFAULT 7,
        support_level text NOT NULL DEFAULT 'email',
        is_free boolean NOT NULL DEFAULT false,
        is_recommended boolean NOT NULL DEFAULT false,
        is_public boolean NOT NULL DEFAULT true,
        status text NOT NULL DEFAULT 'active',
        display_order integer NOT NULL DEFAULT 0,
        version integer NOT NULL DEFAULT 1,
        capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
        limits_json jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS saas_plan_versions (
        id serial PRIMARY KEY,
        plan_id integer NOT NULL REFERENCES saas_plans(id) ON DELETE CASCADE,
        version integer NOT NULL,
        snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_by text NOT NULL DEFAULT 'system',
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS saas_plan_features (
        id serial PRIMARY KEY,
        plan_id integer NOT NULL REFERENCES saas_plans(id) ON DELETE CASCADE,
        feature_key text NOT NULL,
        enabled boolean NOT NULL DEFAULT true,
        limit_value integer NOT NULL DEFAULT -1,
        limit_period text NOT NULL DEFAULT 'monthly'
      );
      CREATE UNIQUE INDEX IF NOT EXISTS saas_plan_features_plan_key_idx ON saas_plan_features (plan_id, feature_key);

      CREATE TABLE IF NOT EXISTS tenant_feature_overrides (
        id serial PRIMARY KEY,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        feature_key text NOT NULL,
        enabled boolean NOT NULL DEFAULT true,
        limit_value integer,
        expires_at timestamp,
        reason text NOT NULL DEFAULT '',
        updated_by text NOT NULL DEFAULT '',
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS tenant_feature_overrides_org_key_idx ON tenant_feature_overrides (org_id, feature_key);

      CREATE TABLE IF NOT EXISTS subscription_history (
        id serial PRIMARY KEY,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        subscription_id integer,
        event_type text NOT NULL,
        from_plan_id text NOT NULL DEFAULT '',
        to_plan_id text NOT NULL DEFAULT '',
        from_status text NOT NULL DEFAULT '',
        to_status text NOT NULL DEFAULT '',
        actor_email text NOT NULL DEFAULT 'system',
        notes text NOT NULL DEFAULT '',
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS subscription_history_org_idx ON subscription_history (org_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS saas_addons (
        id serial PRIMARY KEY,
        slug text NOT NULL UNIQUE,
        name text NOT NULL,
        description text NOT NULL DEFAULT '',
        resource_key text NOT NULL DEFAULT '',
        quota_delta integer NOT NULL DEFAULT 0,
        billing_type text NOT NULL DEFAULT 'recurring',
        price_inr double precision NOT NULL DEFAULT 0,
        currency text NOT NULL DEFAULT 'INR',
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS subscription_addons (
        id serial PRIMARY KEY,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        addon_id integer NOT NULL REFERENCES saas_addons(id) ON DELETE CASCADE,
        quantity integer NOT NULL DEFAULT 1,
        status text NOT NULL DEFAULT 'active',
        amount_inr double precision NOT NULL DEFAULT 0,
        purchased_at timestamp NOT NULL DEFAULT now(),
        expires_at timestamp
      );

      CREATE TABLE IF NOT EXISTS coupons (
        id serial PRIMARY KEY,
        code text NOT NULL UNIQUE,
        description text NOT NULL DEFAULT '',
        discount_type text NOT NULL DEFAULT 'percent',
        discount_value double precision NOT NULL DEFAULT 0,
        duration text NOT NULL DEFAULT 'once',
        applicable_plan_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        min_purchase_inr double precision NOT NULL DEFAULT 0,
        max_redemptions integer NOT NULL DEFAULT 0,
        redeemed_count integer NOT NULL DEFAULT 0,
        valid_from timestamp,
        valid_until timestamp,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS coupon_redemptions (
        id serial PRIMARY KEY,
        coupon_id integer NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id integer REFERENCES users(id),
        invoice_id integer,
        discount_applied_inr double precision NOT NULL DEFAULT 0,
        redeemed_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS announcements (
        id serial PRIMARY KEY,
        title text NOT NULL,
        message text NOT NULL,
        severity text NOT NULL DEFAULT 'info',
        target_audience text NOT NULL DEFAULT 'all',
        target_plan_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        target_org_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        cta_label text NOT NULL DEFAULT '',
        cta_url text NOT NULL DEFAULT '',
        starts_at timestamp NOT NULL DEFAULT now(),
        ends_at timestamp,
        is_active boolean NOT NULL DEFAULT true,
        created_by text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id serial PRIMARY KEY,
        ticket_number text NOT NULL UNIQUE,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        created_by_user_id integer REFERENCES users(id),
        assigned_agent_id integer REFERENCES users(id),
        subject text NOT NULL,
        category text NOT NULL DEFAULT 'billing',
        priority text NOT NULL DEFAULT 'medium',
        status text NOT NULL DEFAULT 'open',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS support_messages (
        id serial PRIMARY KEY,
        ticket_id integer NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
        sender_user_id integer REFERENCES users(id),
        sender_email text NOT NULL,
        sender_role text NOT NULL DEFAULT 'customer',
        body text NOT NULL,
        is_internal_note boolean NOT NULL DEFAULT false,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS admin_notes (
        id serial PRIMARY KEY,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        author_email text NOT NULL,
        note text NOT NULL,
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE TABLE IF NOT EXISTS platform_audit_logs (
        id serial PRIMARY KEY,
        org_id integer,
        actor_user_id integer,
        actor_email text NOT NULL,
        actor_role text NOT NULL DEFAULT 'Platform Admin',
        action text NOT NULL,
        entity_type text NOT NULL,
        entity_id text NOT NULL DEFAULT '',
        ip_address text NOT NULL DEFAULT '',
        details jsonb NOT NULL DEFAULT '{}'::jsonb,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS platform_audit_logs_created_idx ON platform_audit_logs (created_at DESC);

      CREATE TABLE IF NOT EXISTS error_logs (
        id serial PRIMARY KEY,
        level text NOT NULL DEFAULT 'error',
        source text NOT NULL DEFAULT 'api',
        method text NOT NULL DEFAULT '',
        path text NOT NULL DEFAULT '',
        status_code integer NOT NULL DEFAULT 500,
        message text NOT NULL,
        user_id integer,
        org_id integer,
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS error_logs_created_idx ON error_logs (created_at DESC);

      CREATE TABLE IF NOT EXISTS user_sessions (
        id serial PRIMARY KEY,
        session_id text NOT NULL UNIQUE,
        user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        ip_address text NOT NULL DEFAULT '',
        user_agent text NOT NULL DEFAULT '',
        impersonated_by_user_id integer,
        impersonated_org_id integer,
        expires_at timestamp NOT NULL,
        revoked_at timestamp,
        last_seen_at timestamp NOT NULL DEFAULT now(),
        created_at timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions (user_id);

      CREATE TABLE IF NOT EXISTS usage_records (
        id serial PRIMARY KEY,
        org_id integer NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        resource_key text NOT NULL,
        period_key text NOT NULL,
        used_count integer NOT NULL DEFAULT 0,
        warned_80 boolean NOT NULL DEFAULT false,
        warned_90 boolean NOT NULL DEFAULT false,
        warned_100 boolean NOT NULL DEFAULT false,
        updated_at timestamp NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS usage_records_unique_idx ON usage_records (org_id, resource_key, period_key);

      CREATE TABLE IF NOT EXISTS webhook_events (
        id serial PRIMARY KEY,
        provider text NOT NULL,
        event_id text NOT NULL UNIQUE,
        event_type text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'processed',
        payload_hash text NOT NULL DEFAULT '',
        created_at timestamp NOT NULL DEFAULT now()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS invoices_org_number_fy_idx ON invoices (org_id, invoice_number, financial_year);
    `);
    } catch (ddlErr) {
      const code = (ddlErr as { code?: string; cause?: { code?: string } })?.cause?.code ?? (ddlErr as { code?: string })?.code;
      if (code !== '42501') throw ddlErr;
    }

    // 3. Seed singleton platform settings (idempotent)
    await db
      .insert(platformSettings)
      .values({ singletonKey: 'default' })
      .onConflictDoNothing({ target: platformSettings.singletonKey });

    // 4. Seed feature registry (idempotent — preserves admin overrides)
    for (const f of INITIAL_FEATURE_REGISTRY) {
      await db
        .insert(featureRegistry)
        .values({
          key: f.key,
          name: f.name,
          description: f.description,
          category: f.category,
          valueType: f.valueType,
          defaultLimit: f.defaultLimit,
          limitPeriod: f.limitPeriod,
          dependsOn: f.dependsOn ?? [],
          isQuotaResource: Boolean(f.isQuotaResource),
          sortOrder: f.sortOrder,
          globalEnabled: true,
        })
        .onConflictDoNothing({ target: featureRegistry.key });
    }

    // 5. Seed DB-driven plans from baseline if empty (never overwrites admin-edited plans)
    const existingPlans = await db.select().from(saasPlans);
    if (existingPlans.length === 0) {
      for (let i = 0; i < SUBSCRIPTION_PLANS.length; i++) {
        const p = SUBSCRIPTION_PLANS[i]!;
        const [inserted] = await db
          .insert(saasPlans)
          .values({
            slug: p.id,
            name: p.name,
            targetAudience: p.targetAudience,
            tagline: p.tagline,
            description: p.tagline,
            currency: 'INR',
            monthlyPriceInr: p.monthlyPriceInr,
            quarterlyPriceInr: Math.round(p.monthlyPriceInr * 3 * 0.95),
            halfYearlyPriceInr: Math.round(p.monthlyPriceInr * 6 * 0.9),
            annualPriceInr: p.annualTotalInr,
            lifetimePriceInr: 0,
            setupFeeInr: 0,
            taxRatePercent: 18,
            trialDays: p.trialDays,
            graceDays: 7,
            supportLevel: p.id === 'enterprise' ? 'dedicated' : p.id === 'growth' ? 'priority' : p.id === 'starter' ? 'email' : 'community',
            isFree: Boolean(p.isFree),
            isRecommended: Boolean(p.recommended),
            isPublic: true,
            status: 'active',
            displayOrder: i,
            version: 1,
            capabilities: p.capabilities,
            limitsJson: p.limits,
          })
          .onConflictDoNothing({ target: saasPlans.slug })
          .returning();

        if (inserted) {
          await db.insert(saasPlanVersions).values({
            planId: inserted.id,
            version: 1,
            snapshot: { ...p },
            createdBy: 'system',
          });
          const matrix = PLAN_FEATURE_MATRIX[p.id] ?? {};
          for (const f of INITIAL_FEATURE_REGISTRY) {
            const cfg = matrix[f.key] ?? { enabled: true, limit: f.defaultLimit };
            await db
              .insert(saasPlanFeatures)
              .values({
                planId: inserted.id,
                featureKey: f.key,
                enabled: cfg.enabled,
                limitValue: cfg.limit ?? -1,
                limitPeriod: f.limitPeriod,
              })
              .onConflictDoNothing();
          }
        }
      }
    } else {
      // Idempotently add missing feature rows for existing plans without overwriting admin edits
      for (const existingPlan of existingPlans) {
        const matrix = PLAN_FEATURE_MATRIX[existingPlan.slug] ?? {};
        for (const f of INITIAL_FEATURE_REGISTRY) {
          const cfg = matrix[f.key] ?? { enabled: true, limit: f.defaultLimit };
          await db
            .insert(saasPlanFeatures)
            .values({
              planId: existingPlan.id,
              featureKey: f.key,
              enabled: cfg.enabled,
              limitValue: cfg.limit ?? -1,
              limitPeriod: f.limitPeriod,
            })
            .onConflictDoNothing();
        }
      }
    }

    // 6. Seed default SaaS add-on catalog (idempotent)
    for (const addon of INITIAL_ADDONS) {
      await db
        .insert(saasAddons)
        .values(addon)
        .onConflictDoNothing({ target: saasAddons.slug });
    }
  })().catch((err) => {
    migrationPromise = null;
    throw err;
  });

  return migrationPromise;
}
