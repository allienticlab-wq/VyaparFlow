-- Auto-generated idempotent schema bootstrap for fresh PostgreSQL deployments
CREATE TABLE IF NOT EXISTS "admin_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"author_email" text NOT NULL,
	"note" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "announcements" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"severity" text DEFAULT 'info' NOT NULL,
	"target_audience" text DEFAULT 'all' NOT NULL,
	"target_plan_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"target_org_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cta_label" text DEFAULT '' NOT NULL,
	"cta_url" text DEFAULT '' NOT NULL,
	"starts_at" timestamp DEFAULT now() NOT NULL,
	"ends_at" timestamp,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"actor_email" text NOT NULL,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "branches" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"name" text NOT NULL,
	"gstin" text NOT NULL,
	"state_code" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"pincode" text DEFAULT '' NOT NULL,
	"series_prefix" text DEFAULT 'INV' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL
);

CREATE TABLE IF NOT EXISTS "coupon_redemptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"coupon_id" integer NOT NULL,
	"org_id" integer NOT NULL,
	"user_id" integer,
	"invoice_id" integer,
	"discount_applied_inr" double precision DEFAULT 0 NOT NULL,
	"redeemed_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "coupons" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"discount_type" text DEFAULT 'percent' NOT NULL,
	"discount_value" double precision DEFAULT 0 NOT NULL,
	"duration" text DEFAULT 'once' NOT NULL,
	"applicable_plan_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"min_purchase_inr" double precision DEFAULT 0 NOT NULL,
	"max_redemptions" integer DEFAULT 0 NOT NULL,
	"redeemed_count" integer DEFAULT 0 NOT NULL,
	"valid_from" timestamp,
	"valid_until" timestamp,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code")
);

CREATE TABLE IF NOT EXISTS "credit_debit_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"party_id" integer NOT NULL,
	"invoice_id" integer,
	"note_number" text NOT NULL,
	"kind" text DEFAULT 'credit_note' NOT NULL,
	"reason" text DEFAULT 'Sales Return' NOT NULL,
	"issue_date" text NOT NULL,
	"place_of_supply_code" text DEFAULT '29' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal" double precision DEFAULT 0 NOT NULL,
	"total_tax" double precision DEFAULT 0 NOT NULL,
	"grand_total" double precision DEFAULT 0 NOT NULL,
	"settlement_type" text DEFAULT 'adjust' NOT NULL,
	"status" text DEFAULT 'issued' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"invoice_id" integer,
	"party_id" integer,
	"job_type" text DEFAULT 'reminder' NOT NULL,
	"offset_days" integer DEFAULT 0 NOT NULL,
	"scheduled_for" timestamp NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"last_error" text DEFAULT '' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"invoice_id" integer,
	"party_id" integer,
	"template_event" text NOT NULL,
	"recipient_email" text NOT NULL,
	"subject" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"provider" text DEFAULT 'sandbox' NOT NULL,
	"provider_message_id" text DEFAULT '' NOT NULL,
	"tracking_id" text DEFAULT '' NOT NULL,
	"open_count" integer DEFAULT 0 NOT NULL,
	"click_count" integer DEFAULT 0 NOT NULL,
	"error_message" text DEFAULT '' NOT NULL,
	"sent_at" timestamp,
	"opened_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"event_key" text NOT NULL,
	"name" text NOT NULL,
	"subject" text NOT NULL,
	"body_html" text NOT NULL,
	"sender_name" text DEFAULT '' NOT NULL,
	"reply_to" text DEFAULT '' NOT NULL,
	"cc" text DEFAULT '' NOT NULL,
	"bcc" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "error_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"level" text DEFAULT 'error' NOT NULL,
	"source" text DEFAULT 'api' NOT NULL,
	"method" text DEFAULT '' NOT NULL,
	"path" text DEFAULT '' NOT NULL,
	"status_code" integer DEFAULT 500 NOT NULL,
	"message" text NOT NULL,
	"user_id" integer,
	"org_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"vendor_id" integer,
	"party_id" integer,
	"category" text NOT NULL,
	"expense_date" text NOT NULL,
	"amount" double precision DEFAULT 0 NOT NULL,
	"gst_amount" double precision DEFAULT 0 NOT NULL,
	"is_billable" boolean DEFAULT false NOT NULL,
	"billed_invoice_id" integer,
	"receipt_name" text DEFAULT '' NOT NULL,
	"receipt_data_url" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "feature_registry" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'core' NOT NULL,
	"value_type" text DEFAULT 'boolean' NOT NULL,
	"default_limit" integer DEFAULT -1 NOT NULL,
	"limit_period" text DEFAULT 'monthly' NOT NULL,
	"depends_on" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"global_enabled" boolean DEFAULT true NOT NULL,
	"is_quota_resource" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "feature_registry_key_unique" UNIQUE("key")
);

CREATE TABLE IF NOT EXISTS "invoice_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"invoice_id" integer NOT NULL,
	"item_id" integer,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"hsn_sac" text DEFAULT '8483' NOT NULL,
	"quantity" double precision DEFAULT 1 NOT NULL,
	"unit" text DEFAULT 'PCS' NOT NULL,
	"unit_price" double precision DEFAULT 0 NOT NULL,
	"discount_type" text DEFAULT 'percent' NOT NULL,
	"discount_value" double precision DEFAULT 0 NOT NULL,
	"gst_rate" double precision DEFAULT 18 NOT NULL,
	"cess_rate" double precision DEFAULT 0 NOT NULL,
	"tax_treatment" text DEFAULT 'taxable' NOT NULL,
	"taxable_value" double precision DEFAULT 0 NOT NULL,
	"cgst_amount" double precision DEFAULT 0 NOT NULL,
	"sgst_amount" double precision DEFAULT 0 NOT NULL,
	"utgst_amount" double precision DEFAULT 0 NOT NULL,
	"igst_amount" double precision DEFAULT 0 NOT NULL,
	"cess_amount" double precision DEFAULT 0 NOT NULL,
	"total_tax" double precision DEFAULT 0 NOT NULL,
	"line_total" double precision DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"branch_id" integer,
	"party_id" integer NOT NULL,
	"invoice_number" text NOT NULL,
	"series_prefix" text DEFAULT 'INV' NOT NULL,
	"financial_year" text DEFAULT '2026-27' NOT NULL,
	"doc_kind" text DEFAULT 'invoice' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"issue_date" text NOT NULL,
	"due_date" text NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"exchange_rate" double precision DEFAULT 1 NOT NULL,
	"place_of_supply_code" text DEFAULT '29' NOT NULL,
	"supply_type" text DEFAULT 'regular' NOT NULL,
	"pricing_mode" text DEFAULT 'exclusive' NOT NULL,
	"is_rcm" boolean DEFAULT false NOT NULL,
	"is_composition" boolean DEFAULT false NOT NULL,
	"bill_discount_type" text DEFAULT 'percent' NOT NULL,
	"bill_discount_value" double precision DEFAULT 0 NOT NULL,
	"shipping_charges" double precision DEFAULT 0 NOT NULL,
	"shipping_gst_rate" double precision DEFAULT 18 NOT NULL,
	"adjustment" double precision DEFAULT 0 NOT NULL,
	"tds_rate" double precision DEFAULT 0 NOT NULL,
	"tcs_rate" double precision DEFAULT 0 NOT NULL,
	"taxable_subtotal" double precision DEFAULT 0 NOT NULL,
	"cgst_total" double precision DEFAULT 0 NOT NULL,
	"sgst_total" double precision DEFAULT 0 NOT NULL,
	"utgst_total" double precision DEFAULT 0 NOT NULL,
	"igst_total" double precision DEFAULT 0 NOT NULL,
	"cess_total" double precision DEFAULT 0 NOT NULL,
	"total_tax" double precision DEFAULT 0 NOT NULL,
	"tds_amount" double precision DEFAULT 0 NOT NULL,
	"tcs_amount" double precision DEFAULT 0 NOT NULL,
	"grand_total" double precision DEFAULT 0 NOT NULL,
	"amount_paid" double precision DEFAULT 0 NOT NULL,
	"balance_due" double precision DEFAULT 0 NOT NULL,
	"template_id" text DEFAULT 'indigo-executive' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"terms" text DEFAULT '' NOT NULL,
	"custom_fields" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"e_invoice" jsonb DEFAULT 'null'::jsonb,
	"e_way_bill" jsonb DEFAULT 'null'::jsonb,
	"is_finalized" boolean DEFAULT false NOT NULL,
	"viewed_at" timestamp,
	"created_by" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "items" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"type" text DEFAULT 'goods' NOT NULL,
	"name" text NOT NULL,
	"sku" text DEFAULT '' NOT NULL,
	"barcode" text DEFAULT '' NOT NULL,
	"hsn_sac" text DEFAULT '8483' NOT NULL,
	"unit" text DEFAULT 'PCS' NOT NULL,
	"sale_price" double precision DEFAULT 0 NOT NULL,
	"purchase_price" double precision DEFAULT 0 NOT NULL,
	"gst_rate" double precision DEFAULT 18 NOT NULL,
	"cess_rate" double precision DEFAULT 0 NOT NULL,
	"tax_treatment" text DEFAULT 'taxable' NOT NULL,
	"track_inventory" boolean DEFAULT true NOT NULL,
	"stock_qty" double precision DEFAULT 0 NOT NULL,
	"reorder_level" double precision DEFAULT 10 NOT NULL,
	"batch_number" text DEFAULT '' NOT NULL,
	"serial_number" text DEFAULT '' NOT NULL,
	"image_url" text DEFAULT '' NOT NULL,
	"show_in_store" boolean DEFAULT true NOT NULL,
	"warehouse_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "notifications" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"user_id" integer,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"category" text DEFAULT 'info' NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"link_view" text DEFAULT 'dashboard' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "number_series" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"doc_type" text NOT NULL,
	"prefix" text NOT NULL,
	"financial_year" text NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "org_integrations" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"payu_enabled" boolean DEFAULT true NOT NULL,
	"payu_mode" text DEFAULT 'sandbox' NOT NULL,
	"payu_merchant_key" text DEFAULT '' NOT NULL,
	"payu_merchant_salt_enc" text DEFAULT '' NOT NULL,
	"zoho_enabled" boolean DEFAULT true NOT NULL,
	"zoho_mode" text DEFAULT 'sandbox' NOT NULL,
	"zoho_account_id" text DEFAULT '' NOT NULL,
	"zoho_api_key_enc" text DEFAULT '' NOT NULL,
	"zoho_webhook_secret_enc" text DEFAULT '' NOT NULL,
	"payglocal_enabled" boolean DEFAULT true NOT NULL,
	"payglocal_mode" text DEFAULT 'sandbox' NOT NULL,
	"payglocal_merchant_id" text DEFAULT '' NOT NULL,
	"payglocal_api_key_enc" text DEFAULT '' NOT NULL,
	"payglocal_webhook_secret_enc" text DEFAULT '' NOT NULL,
	"email_provider" text DEFAULT 'sandbox' NOT NULL,
	"smtp_host" text DEFAULT '' NOT NULL,
	"smtp_port" integer DEFAULT 587 NOT NULL,
	"smtp_user" text DEFAULT '' NOT NULL,
	"smtp_pass_enc" text DEFAULT '' NOT NULL,
	"smtp_from" text DEFAULT '' NOT NULL,
	"resend_api_key_enc" text DEFAULT '' NOT NULL,
	"irp_enabled" boolean DEFAULT true NOT NULL,
	"irp_mode" text DEFAULT 'sandbox' NOT NULL,
	"irp_client_id" text DEFAULT '' NOT NULL,
	"irp_client_secret_enc" text DEFAULT '' NOT NULL,
	"gstn_enabled" boolean DEFAULT true NOT NULL,
	"gstn_mode" text DEFAULT 'sandbox' NOT NULL,
	"gstn_base_url" text DEFAULT '' NOT NULL,
	"gstn_username" text DEFAULT '' NOT NULL,
	"gstn_client_id" text DEFAULT '' NOT NULL,
	"gstn_client_secret_enc" text DEFAULT '' NOT NULL,
	"gstn_app_key_enc" text DEFAULT '' NOT NULL,
	"gstn_auth_token_enc" text DEFAULT '' NOT NULL,
	"gstn_token_expires_at" timestamp,
	"gstn_last_auth_status" text DEFAULT '' NOT NULL,
	"gstn_last_auth_at" timestamp,
	"gstn_last_auth_message" text DEFAULT '' NOT NULL,
	"gstn_last_auth_latency_ms" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "org_integrations_org_id_unique" UNIQUE("org_id")
);

CREATE TABLE IF NOT EXISTS "org_members" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"user_id" integer,
	"email" text NOT NULL,
	"display_name" text NOT NULL,
	"role" text DEFAULT 'Admin' NOT NULL,
	"permissions" jsonb DEFAULT '["all"]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "organizations" (
	"id" serial PRIMARY KEY NOT NULL,
	"owner_user_id" integer NOT NULL,
	"name" text NOT NULL,
	"legal_name" text NOT NULL,
	"slug" text NOT NULL,
	"gstin" text NOT NULL,
	"pan" text DEFAULT '' NOT NULL,
	"state_code" text DEFAULT '29' NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"city" text DEFAULT 'Bengaluru' NOT NULL,
	"pincode" text DEFAULT '560001' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"website" text DEFAULT '' NOT NULL,
	"logo_url" text DEFAULT '' NOT NULL,
	"brand_color" text DEFAULT '#4f46e5' NOT NULL,
	"upi_vpa" text DEFAULT 'billing@okicici' NOT NULL,
	"upi_payee_name" text DEFAULT 'Business Account' NOT NULL,
	"bank_details" jsonb DEFAULT '{"bankName":"","accountNo":"","ifsc":"","branch":""}'::jsonb NOT NULL,
	"is_composition" boolean DEFAULT false NOT NULL,
	"e_invoice_enabled" boolean DEFAULT true NOT NULL,
	"e_invoice_threshold_cr" double precision DEFAULT 5 NOT NULL,
	"default_currency" text DEFAULT 'INR' NOT NULL,
	"default_notes" text DEFAULT 'Thank you for your business.' NOT NULL,
	"default_terms" text DEFAULT 'Payment due within 15 days. Interest @ 18% p.a. charged on overdue bills.' NOT NULL,
	"signature_name" text DEFAULT 'Authorised Signatory' NOT NULL,
	"invoice_template" text DEFAULT 'indigo-executive' NOT NULL,
	"reminder_config" jsonb DEFAULT '{"enabled":true,"offsets":[-3,0,1,7,15],"quietHoursStart":21,"quietHoursEnd":8,"maxPerMinute":20}'::jsonb NOT NULL,
	"currencies_config" jsonb DEFAULT '[{"code":"INR","symbol":"₹","rateToInr":1},{"code":"USD","symbol":"$","rateToInr":84.5},{"code":"EUR","symbol":"€","rateToInr":91.2},{"code":"GBP","symbol":"£","rateToInr":107.4},{"code":"AED","symbol":"AED","rateToInr":23}]'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"suspended_reason" text DEFAULT '' NOT NULL,
	"archived_at" timestamp,
	"deletion_requested_at" timestamp,
	"custom_limits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);

CREATE TABLE IF NOT EXISTS "parties" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"kind" text DEFAULT 'customer' NOT NULL,
	"name" text NOT NULL,
	"company_name" text DEFAULT '' NOT NULL,
	"gstin" text DEFAULT '' NOT NULL,
	"pan" text DEFAULT '' NOT NULL,
	"state_code" text DEFAULT '29' NOT NULL,
	"gst_treatment" text DEFAULT 'regular' NOT NULL,
	"billing_address" text DEFAULT '' NOT NULL,
	"shipping_address" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"contacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"payment_terms_days" integer DEFAULT 15 NOT NULL,
	"opening_balance" double precision DEFAULT 0 NOT NULL,
	"credit_limit" double precision DEFAULT 500000 NOT NULL,
	"reminders_enabled" boolean DEFAULT true NOT NULL,
	"portal_token" text DEFAULT '' NOT NULL,
	"portal_enabled" boolean DEFAULT true NOT NULL,
	"portal_passcode_hash" text DEFAULT '' NOT NULL,
	"email_prefs" jsonb DEFAULT '{"attachPdf":true,"ccAccounting":false}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "payment_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"invoice_id" integer NOT NULL,
	"token" text NOT NULL,
	"provider" text DEFAULT 'payu' NOT NULL,
	"amount" double precision DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'created' NOT NULL,
	"gateway_ref" text DEFAULT '' NOT NULL,
	"paid_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "payment_links_token_unique" UNIQUE("token")
);

CREATE TABLE IF NOT EXISTS "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"party_id" integer NOT NULL,
	"invoice_id" integer,
	"payment_number" text NOT NULL,
	"payment_date" text NOT NULL,
	"amount" double precision DEFAULT 0 NOT NULL,
	"excess_amount" double precision DEFAULT 0 NOT NULL,
	"mode" text DEFAULT 'upi' NOT NULL,
	"split_breakdown" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reference" text DEFAULT '' NOT NULL,
	"tds_deducted" double precision DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'completed' NOT NULL,
	"gateway_order_id" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "platform_audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer,
	"actor_user_id" integer,
	"actor_email" text NOT NULL,
	"actor_role" text DEFAULT 'Platform Admin' NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text DEFAULT '' NOT NULL,
	"ip_address" text DEFAULT '' NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "platform_settings" (
	"id" serial PRIMARY KEY NOT NULL,
	"singleton_key" text DEFAULT 'default' NOT NULL,
	"platform_name" text DEFAULT 'VyaparFlow GST' NOT NULL,
	"tagline" text DEFAULT 'GST Billing, Inventory & Compliance SaaS' NOT NULL,
	"logo_url" text DEFAULT '' NOT NULL,
	"favicon_url" text DEFAULT '' NOT NULL,
	"primary_color" text DEFAULT '#4f46e5' NOT NULL,
	"default_currency" text DEFAULT 'INR' NOT NULL,
	"default_timezone" text DEFAULT 'Asia/Kolkata' NOT NULL,
	"gst_rate_percent" double precision DEFAULT 18 NOT NULL,
	"platform_gstin" text DEFAULT '' NOT NULL,
	"legal_entity_name" text DEFAULT 'Allientic Lab Technologies' NOT NULL,
	"support_email" text DEFAULT 'support@vyaparflow.in' NOT NULL,
	"support_phone" text DEFAULT '' NOT NULL,
	"registration_enabled" boolean DEFAULT true NOT NULL,
	"require_email_verification" boolean DEFAULT false NOT NULL,
	"default_plan_id" text DEFAULT 'free' NOT NULL,
	"default_trial_days" integer DEFAULT 14 NOT NULL,
	"default_grace_days" integer DEFAULT 7 NOT NULL,
	"maintenance_mode" boolean DEFAULT false NOT NULL,
	"maintenance_message" text DEFAULT 'Scheduled maintenance in progress. Please check back shortly.' NOT NULL,
	"terms_url" text DEFAULT '' NOT NULL,
	"privacy_url" text DEFAULT '' NOT NULL,
	"data_retention_days" integer DEFAULT 2555 NOT NULL,
	"email_provider" text DEFAULT 'sandbox' NOT NULL,
	"smtp_host" text DEFAULT '' NOT NULL,
	"smtp_port" integer DEFAULT 587 NOT NULL,
	"smtp_user" text DEFAULT '' NOT NULL,
	"smtp_pass_enc" text DEFAULT '' NOT NULL,
	"smtp_from" text DEFAULT '' NOT NULL,
	"resend_api_key_enc" text DEFAULT '' NOT NULL,
	"payu_enabled" boolean DEFAULT false NOT NULL,
	"payu_mode" text DEFAULT 'sandbox' NOT NULL,
	"payu_merchant_key" text DEFAULT '' NOT NULL,
	"payu_merchant_salt_enc" text DEFAULT '' NOT NULL,
	"zoho_enabled" boolean DEFAULT false NOT NULL,
	"zoho_mode" text DEFAULT 'sandbox' NOT NULL,
	"zoho_account_id" text DEFAULT '' NOT NULL,
	"zoho_api_key_enc" text DEFAULT '' NOT NULL,
	"zoho_webhook_secret_enc" text DEFAULT '' NOT NULL,
	"payglocal_enabled" boolean DEFAULT false NOT NULL,
	"payglocal_mode" text DEFAULT 'sandbox' NOT NULL,
	"payglocal_merchant_id" text DEFAULT '' NOT NULL,
	"payglocal_api_key_enc" text DEFAULT '' NOT NULL,
	"payglocal_webhook_secret_enc" text DEFAULT '' NOT NULL,
	"whatsapp_provider" text DEFAULT 'none' NOT NULL,
	"whatsapp_api_key_enc" text DEFAULT '' NOT NULL,
	"sms_provider" text DEFAULT 'none' NOT NULL,
	"sms_api_key_enc" text DEFAULT '' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "platform_settings_singleton_key_unique" UNIQUE("singleton_key")
);

CREATE TABLE IF NOT EXISTS "projects" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"party_id" integer NOT NULL,
	"name" text NOT NULL,
	"hourly_rate" double precision DEFAULT 1500 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "purchases" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"vendor_id" integer NOT NULL,
	"doc_number" text NOT NULL,
	"kind" text DEFAULT 'purchase_bill' NOT NULL,
	"status" text DEFAULT 'received' NOT NULL,
	"issue_date" text NOT NULL,
	"due_date" text NOT NULL,
	"place_of_supply_code" text DEFAULT '29' NOT NULL,
	"itc_eligible" boolean DEFAULT true NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal" double precision DEFAULT 0 NOT NULL,
	"total_tax" double precision DEFAULT 0 NOT NULL,
	"grand_total" double precision DEFAULT 0 NOT NULL,
	"amount_paid" double precision DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"party_id" integer NOT NULL,
	"quote_number" text NOT NULL,
	"kind" text DEFAULT 'estimate' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"issue_date" text NOT NULL,
	"expiry_date" text NOT NULL,
	"place_of_supply_code" text DEFAULT '29' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"subtotal" double precision DEFAULT 0 NOT NULL,
	"total_tax" double precision DEFAULT 0 NOT NULL,
	"grand_total" double precision DEFAULT 0 NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"terms" text DEFAULT '' NOT NULL,
	"converted_invoice_id" integer,
	"portal_comments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "recurring_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"party_id" integer NOT NULL,
	"profile_name" text NOT NULL,
	"frequency" text DEFAULT 'monthly' NOT NULL,
	"interval_days" integer DEFAULT 30 NOT NULL,
	"next_run_date" text NOT NULL,
	"auto_send" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"template_payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_run_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "saas_addons" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"resource_key" text DEFAULT '' NOT NULL,
	"quota_delta" integer DEFAULT 0 NOT NULL,
	"billing_type" text DEFAULT 'recurring' NOT NULL,
	"price_inr" double precision DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "saas_addons_slug_unique" UNIQUE("slug")
);

CREATE TABLE IF NOT EXISTS "saas_plan_features" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"feature_key" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"limit_value" integer DEFAULT -1 NOT NULL,
	"limit_period" text DEFAULT 'monthly' NOT NULL
);

CREATE TABLE IF NOT EXISTS "saas_plan_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"plan_id" integer NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "saas_plans" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"target_audience" text DEFAULT '' NOT NULL,
	"tagline" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"monthly_price_inr" double precision DEFAULT 0 NOT NULL,
	"quarterly_price_inr" double precision DEFAULT 0 NOT NULL,
	"half_yearly_price_inr" double precision DEFAULT 0 NOT NULL,
	"annual_price_inr" double precision DEFAULT 0 NOT NULL,
	"lifetime_price_inr" double precision DEFAULT 0 NOT NULL,
	"setup_fee_inr" double precision DEFAULT 0 NOT NULL,
	"tax_rate_percent" double precision DEFAULT 18 NOT NULL,
	"trial_days" integer DEFAULT 14 NOT NULL,
	"grace_days" integer DEFAULT 7 NOT NULL,
	"support_level" text DEFAULT 'email' NOT NULL,
	"is_free" boolean DEFAULT false NOT NULL,
	"is_recommended" boolean DEFAULT false NOT NULL,
	"is_public" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"limits_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "saas_plans_slug_unique" UNIQUE("slug")
);

CREATE TABLE IF NOT EXISTS "share_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"doc_type" text DEFAULT 'invoice' NOT NULL,
	"doc_id" integer NOT NULL,
	"token" text NOT NULL,
	"passcode_hash" text DEFAULT '' NOT NULL,
	"expires_at" timestamp,
	"revoked" boolean DEFAULT false NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"last_viewed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "share_links_token_unique" UNIQUE("token")
);

CREATE TABLE IF NOT EXISTS "stock_movements" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"warehouse_id" integer,
	"qty_delta" double precision NOT NULL,
	"reason" text NOT NULL,
	"reference_type" text DEFAULT 'manual' NOT NULL,
	"reference_id" integer,
	"created_by" text DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "store_orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"order_number" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_email" text DEFAULT '' NOT NULL,
	"customer_gstin" text DEFAULT '' NOT NULL,
	"shipping_address" text NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"total_amount" double precision DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"invoice_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "subscription_addons" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"addon_id" integer NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"amount_inr" double precision DEFAULT 0 NOT NULL,
	"purchased_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp
);

CREATE TABLE IF NOT EXISTS "subscription_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"subscription_id" integer,
	"event_type" text NOT NULL,
	"from_plan_id" text DEFAULT '' NOT NULL,
	"to_plan_id" text DEFAULT '' NOT NULL,
	"from_status" text DEFAULT '' NOT NULL,
	"to_status" text DEFAULT '' NOT NULL,
	"actor_email" text DEFAULT 'system' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "subscription_invoices" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"subscription_id" integer NOT NULL,
	"receipt_number" text NOT NULL,
	"plan_id" text NOT NULL,
	"billing_cycle" text NOT NULL,
	"subtotal_inr" double precision NOT NULL,
	"discount_inr" double precision DEFAULT 0 NOT NULL,
	"coupon_code" text DEFAULT '' NOT NULL,
	"gst_inr" double precision NOT NULL,
	"total_inr" double precision NOT NULL,
	"refunded_inr" double precision DEFAULT 0 NOT NULL,
	"payment_provider" text NOT NULL,
	"gateway_ref" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'paid' NOT NULL,
	"due_date" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"emailed_at" timestamp,
	"paid_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "subscriptions" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"plan_id" text DEFAULT 'free' NOT NULL,
	"billing_cycle" text DEFAULT 'monthly' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"price_inr" double precision DEFAULT 0 NOT NULL,
	"trial_ends_at" timestamp NOT NULL,
	"current_period_start" timestamp DEFAULT now() NOT NULL,
	"current_period_end" timestamp NOT NULL,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"payment_provider" text DEFAULT 'none' NOT NULL,
	"last_payment_ref" text DEFAULT '' NOT NULL,
	"plan_version" integer DEFAULT 1 NOT NULL,
	"grace_ends_at" timestamp,
	"cancelled_at" timestamp,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"scheduled_plan_id" text,
	"scheduled_cycle" text,
	"is_complimentary" boolean DEFAULT false NOT NULL,
	"coupon_code" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "subscriptions_org_id_unique" UNIQUE("org_id")
);

CREATE TABLE IF NOT EXISTS "support_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_id" integer NOT NULL,
	"sender_user_id" integer,
	"sender_email" text NOT NULL,
	"sender_role" text DEFAULT 'customer' NOT NULL,
	"body" text NOT NULL,
	"is_internal_note" boolean DEFAULT false NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "support_tickets" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticket_number" text NOT NULL,
	"org_id" integer NOT NULL,
	"created_by_user_id" integer,
	"assigned_agent_id" integer,
	"subject" text NOT NULL,
	"category" text DEFAULT 'billing' NOT NULL,
	"priority" text DEFAULT 'medium' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "support_tickets_ticket_number_unique" UNIQUE("ticket_number")
);

CREATE TABLE IF NOT EXISTS "tenant_feature_overrides" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"feature_key" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"limit_value" integer,
	"expires_at" timestamp,
	"reason" text DEFAULT '' NOT NULL,
	"updated_by" text DEFAULT '' NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "time_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"project_id" integer NOT NULL,
	"task_name" text NOT NULL,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"billable" boolean DEFAULT true NOT NULL,
	"billed_invoice_id" integer,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "usage_records" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"resource_key" text NOT NULL,
	"period_key" text NOT NULL,
	"used_count" integer DEFAULT 0 NOT NULL,
	"warned_80" boolean DEFAULT false NOT NULL,
	"warned_90" boolean DEFAULT false NOT NULL,
	"warned_100" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "user_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"user_id" integer NOT NULL,
	"ip_address" text DEFAULT '' NOT NULL,
	"user_agent" text DEFAULT '' NOT NULL,
	"impersonated_by_user_id" integer,
	"impersonated_org_id" integer,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	"last_seen_at" timestamp DEFAULT now() NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_session_id_unique" UNIQUE("session_id")
);

CREATE TABLE IF NOT EXISTS "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"uid" text NOT NULL,
	"email" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"password_hash" text DEFAULT '' NOT NULL,
	"is_platform_admin" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_flagged" boolean DEFAULT false NOT NULL,
	"flag_reason" text DEFAULT '' NOT NULL,
	"flagged_at" timestamp,
	"last_login_at" timestamp,
	"avatar_url" text DEFAULT '' NOT NULL,
	"alert_prefs" jsonb DEFAULT '{"emailEvents":true,"overdueAlerts":true,"dailyDigest":true,"lowStock":true}'::jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_uid_unique" UNIQUE("uid")
);

CREATE TABLE IF NOT EXISTS "warehouses" (
	"id" serial PRIMARY KEY NOT NULL,
	"org_id" integer NOT NULL,
	"branch_id" integer,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"address" text DEFAULT '' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL
);

CREATE TABLE IF NOT EXISTS "webhook_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'processed' NOT NULL,
	"payload_hash" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_event_id_unique" UNIQUE("event_id")
);

DO $$ BEGIN ALTER TABLE "admin_notes" ADD CONSTRAINT "admin_notes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "branches" ADD CONSTRAINT "branches_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "credit_debit_notes" ADD CONSTRAINT "credit_debit_notes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "credit_debit_notes" ADD CONSTRAINT "credit_debit_notes_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "credit_debit_notes" ADD CONSTRAINT "credit_debit_notes_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_jobs" ADD CONSTRAINT "email_jobs_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_logs" ADD CONSTRAINT "email_logs_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "email_templates" ADD CONSTRAINT "email_templates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "expenses" ADD CONSTRAINT "expenses_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vendor_id_parties_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "expenses" ADD CONSTRAINT "expenses_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "invoice_items" ADD CONSTRAINT "invoice_items_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "invoices" ADD CONSTRAINT "invoices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "invoices" ADD CONSTRAINT "invoices_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "invoices" ADD CONSTRAINT "invoices_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "items" ADD CONSTRAINT "items_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "items" ADD CONSTRAINT "items_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "notifications" ADD CONSTRAINT "notifications_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "number_series" ADD CONSTRAINT "number_series_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "org_integrations" ADD CONSTRAINT "org_integrations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "org_members" ADD CONSTRAINT "org_members_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "org_members" ADD CONSTRAINT "org_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "organizations" ADD CONSTRAINT "organizations_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "parties" ADD CONSTRAINT "parties_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "payment_links" ADD CONSTRAINT "payment_links_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "payments" ADD CONSTRAINT "payments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "payments" ADD CONSTRAINT "payments_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "payments" ADD CONSTRAINT "payments_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "projects" ADD CONSTRAINT "projects_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "projects" ADD CONSTRAINT "projects_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "purchases" ADD CONSTRAINT "purchases_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "purchases" ADD CONSTRAINT "purchases_vendor_id_parties_id_fk" FOREIGN KEY ("vendor_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "quotes" ADD CONSTRAINT "quotes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "quotes" ADD CONSTRAINT "quotes_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_party_id_parties_id_fk" FOREIGN KEY ("party_id") REFERENCES "public"."parties"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "saas_plan_features" ADD CONSTRAINT "saas_plan_features_plan_id_saas_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."saas_plans"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "saas_plan_versions" ADD CONSTRAINT "saas_plan_versions_plan_id_saas_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."saas_plans"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "share_links" ADD CONSTRAINT "share_links_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "public"."warehouses"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "store_orders" ADD CONSTRAINT "store_orders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscription_addons" ADD CONSTRAINT "subscription_addons_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscription_addons" ADD CONSTRAINT "subscription_addons_addon_id_saas_addons_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."saas_addons"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscription_history" ADD CONSTRAINT "subscription_history_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscription_invoices" ADD CONSTRAINT "subscription_invoices_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticket_id_support_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."support_tickets"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_sender_user_id_users_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_assigned_agent_id_users_id_fk" FOREIGN KEY ("assigned_agent_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "tenant_feature_overrides" ADD CONSTRAINT "tenant_feature_overrides_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "time_entries" ADD CONSTRAINT "time_entries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Ensure critical auth columns exist on pre-existing older databases
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "password_hash" text DEFAULT '' NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_platform_admin" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_active" boolean DEFAULT true NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "is_flagged" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "flag_reason" text DEFAULT '' NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "flagged_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_url" text DEFAULT '' NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "alert_prefs" jsonb DEFAULT '{"emailEvents":true,"overdueAlerts":true,"dailyDigest":true,"lowStock":true}'::jsonb NOT NULL;
ALTER TABLE "org_integrations" ADD COLUMN IF NOT EXISTS "zoho_cpaas_region" text DEFAULT 'in' NOT NULL;
ALTER TABLE "org_integrations" ADD COLUMN IF NOT EXISTS "zoho_cpaas_api_key_enc" text DEFAULT '' NOT NULL;
ALTER TABLE "org_integrations" ADD COLUMN IF NOT EXISTS "zoho_cpaas_from_email" text DEFAULT '' NOT NULL;
ALTER TABLE "org_integrations" ADD COLUMN IF NOT EXISTS "zoho_cpaas_from_name" text DEFAULT '' NOT NULL;
ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "zoho_cpaas_region" text DEFAULT 'in' NOT NULL;
ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "zoho_cpaas_api_key_enc" text DEFAULT '' NOT NULL;
ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "zoho_cpaas_from_email" text DEFAULT '' NOT NULL;
ALTER TABLE "platform_settings" ADD COLUMN IF NOT EXISTS "zoho_cpaas_from_name" text DEFAULT '' NOT NULL;
