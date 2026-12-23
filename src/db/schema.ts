import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  name: text('name').notNull().default(''),
  passwordHash: text('password_hash').notNull().default(''),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  isFlagged: boolean('is_flagged').notNull().default(false),
  flagReason: text('flag_reason').notNull().default(''),
  flaggedAt: timestamp('flagged_at'),
  lastLoginAt: timestamp('last_login_at'),
  avatarUrl: text('avatar_url').notNull().default(''),
  alertPrefs: jsonb('alert_prefs')
    .$type<{ emailEvents: boolean; overdueAlerts: boolean; dailyDigest: boolean; lowStock: boolean }>()
    .notNull()
    .default({ emailEvents: true, overdueAlerts: true, dailyDigest: true, lowStock: true }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  ownerUserId: integer('owner_user_id')
    .references(() => users.id)
    .notNull(),
  name: text('name').notNull(),
  legalName: text('legal_name').notNull(),
  slug: text('slug').notNull().unique(),
  gstin: text('gstin').notNull(),
  pan: text('pan').notNull().default(''),
  stateCode: text('state_code').notNull().default('29'),
  address: text('address').notNull().default(''),
  city: text('city').notNull().default('Bengaluru'),
  pincode: text('pincode').notNull().default('560001'),
  phone: text('phone').notNull().default(''),
  email: text('email').notNull().default(''),
  website: text('website').notNull().default(''),
  logoUrl: text('logo_url').notNull().default(''),
  brandColor: text('brand_color').notNull().default('#4f46e5'),
  upiVpa: text('upi_vpa').notNull().default('billing@okicici'),
  upiPayeeName: text('upi_payee_name').notNull().default('Business Account'),
  bankDetails: jsonb('bank_details')
    .$type<{ bankName: string; accountNo: string; ifsc: string; branch: string }>()
    .notNull()
    .default({ bankName: '', accountNo: '', ifsc: '', branch: '' }),
  isComposition: boolean('is_composition').notNull().default(false),
  eInvoiceEnabled: boolean('e_invoice_enabled').notNull().default(true),
  eInvoiceThresholdCr: doublePrecision('e_invoice_threshold_cr').notNull().default(5),
  defaultCurrency: text('default_currency').notNull().default('INR'),
  defaultNotes: text('default_notes').notNull().default('Thank you for your business.'),
  defaultTerms: text('default_terms').notNull().default('Payment due within 15 days. Interest @ 18% p.a. charged on overdue bills.'),
  signatureName: text('signature_name').notNull().default('Authorised Signatory'),
  invoiceTemplate: text('invoice_template').notNull().default('indigo-executive'),
  reminderConfig: jsonb('reminder_config')
    .$type<{
      enabled: boolean;
      offsets: number[];
      quietHoursStart: number;
      quietHoursEnd: number;
      maxPerMinute: number;
      sendHourIst?: number;
      stopOnPayment?: boolean;
    }>()
    .notNull()
    .default({ enabled: true, offsets: [-3, 0, 1, 7, 15], quietHoursStart: 21, quietHoursEnd: 8, maxPerMinute: 20 }),
  currenciesConfig: jsonb('currencies_config')
    .$type<Array<{ code: string; symbol: string; rateToInr: number }>>()
    .notNull()
    .default([
      { code: 'INR', symbol: '₹', rateToInr: 1 },
      { code: 'USD', symbol: '$', rateToInr: 84.5 },
      { code: 'EUR', symbol: '€', rateToInr: 91.2 },
      { code: 'GBP', symbol: '£', rateToInr: 107.4 },
      { code: 'AED', symbol: 'AED', rateToInr: 23.0 },
    ]),
  status: text('status').notNull().default('active'), // active | suspended | blocked | archived | deletion_requested
  suspendedReason: text('suspended_reason').notNull().default(''),
  archivedAt: timestamp('archived_at'),
  deletionRequestedAt: timestamp('deletion_requested_at'),
  customLimits: jsonb('custom_limits').$type<Record<string, number>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orgMembers = pgTable('org_members', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('Admin'), // Admin | Accountant | Sales | Staff | Viewer
  permissions: jsonb('permissions').$type<string[]>().notNull().default(['all']),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const branches = pgTable('branches', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  gstin: text('gstin').notNull(),
  stateCode: text('state_code').notNull(),
  address: text('address').notNull().default(''),
  city: text('city').notNull().default(''),
  pincode: text('pincode').notNull().default(''),
  seriesPrefix: text('series_prefix').notNull().default('INV'),
  isDefault: boolean('is_default').notNull().default(false),
});

export const warehouses = pgTable('warehouses', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  branchId: integer('branch_id').references(() => branches.id),
  name: text('name').notNull(),
  code: text('code').notNull(),
  address: text('address').notNull().default(''),
  isDefault: boolean('is_default').notNull().default(false),
});

export const numberSeries = pgTable('number_series', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  docType: text('doc_type').notNull(),
  prefix: text('prefix').notNull(),
  financialYear: text('financial_year').notNull(),
  nextNumber: integer('next_number').notNull().default(1),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const parties = pgTable('parties', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  kind: text('kind').notNull().default('customer'), // customer | vendor | both
  name: text('name').notNull(),
  companyName: text('company_name').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  pan: text('pan').notNull().default(''),
  stateCode: text('state_code').notNull().default('29'),
  gstTreatment: text('gst_treatment').notNull().default('regular'), // regular | unregistered | composition | sez | export
  billingAddress: text('billing_address').notNull().default(''),
  shippingAddress: text('shipping_address').notNull().default(''),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  contacts: jsonb('contacts')
    .$type<Array<{ name: string; role: string; email: string; phone: string }>>()
    .notNull()
    .default([]),
  paymentTermsDays: integer('payment_terms_days').notNull().default(15),
  openingBalance: doublePrecision('opening_balance').notNull().default(0),
  creditLimit: doublePrecision('credit_limit').notNull().default(500000),
  remindersEnabled: boolean('reminders_enabled').notNull().default(true),
  portalToken: text('portal_token').notNull().default(''),
  portalEnabled: boolean('portal_enabled').notNull().default(true),
  portalPasscodeHash: text('portal_passcode_hash').notNull().default(''),
  emailPrefs: jsonb('email_prefs')
    .$type<{ attachPdf: boolean; ccAccounting: boolean }>()
    .notNull()
    .default({ attachPdf: true, ccAccounting: false }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const items = pgTable('items', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull().default('goods'), // goods | service
  name: text('name').notNull(),
  sku: text('sku').notNull().default(''),
  barcode: text('barcode').notNull().default(''),
  hsnSac: text('hsn_sac').notNull().default('8483'),
  unit: text('unit').notNull().default('PCS'),
  salePrice: doublePrecision('sale_price').notNull().default(0),
  purchasePrice: doublePrecision('purchase_price').notNull().default(0),
  gstRate: doublePrecision('gst_rate').notNull().default(18),
  cessRate: doublePrecision('cess_rate').notNull().default(0),
  taxTreatment: text('tax_treatment').notNull().default('taxable'), // taxable | nil_rated | exempt | non_gst
  trackInventory: boolean('track_inventory').notNull().default(true),
  stockQty: doublePrecision('stock_qty').notNull().default(0),
  reorderLevel: doublePrecision('reorder_level').notNull().default(10),
  batchNumber: text('batch_number').notNull().default(''),
  serialNumber: text('serial_number').notNull().default(''),
  imageUrl: text('image_url').notNull().default(''),
  showInStore: boolean('show_in_store').notNull().default(true),
  warehouseId: integer('warehouse_id').references(() => warehouses.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: integer('item_id')
    .references(() => items.id, { onDelete: 'cascade' })
    .notNull(),
  warehouseId: integer('warehouse_id').references(() => warehouses.id),
  qtyDelta: doublePrecision('qty_delta').notNull(),
  reason: text('reason').notNull(),
  referenceType: text('reference_type').notNull().default('manual'),
  referenceId: integer('reference_id'),
  createdBy: text('created_by').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  branchId: integer('branch_id').references(() => branches.id),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  seriesPrefix: text('series_prefix').notNull().default('INV'),
  financialYear: text('financial_year').notNull().default('2026-27'),
  docKind: text('doc_kind').notNull().default('invoice'), // invoice | pos
  status: text('status').notNull().default('draft'), // draft | sent | viewed | partial | paid | overdue | void
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  currency: text('currency').notNull().default('INR'),
  exchangeRate: doublePrecision('exchange_rate').notNull().default(1),
  placeOfSupplyCode: text('place_of_supply_code').notNull().default('29'),
  supplyType: text('supply_type').notNull().default('regular'),
  pricingMode: text('pricing_mode').notNull().default('exclusive'),
  isRcm: boolean('is_rcm').notNull().default(false),
  isComposition: boolean('is_composition').notNull().default(false),
  billDiscountType: text('bill_discount_type').notNull().default('percent'),
  billDiscountValue: doublePrecision('bill_discount_value').notNull().default(0),
  shippingCharges: doublePrecision('shipping_charges').notNull().default(0),
  shippingGstRate: doublePrecision('shipping_gst_rate').notNull().default(18),
  adjustment: doublePrecision('adjustment').notNull().default(0),
  tdsRate: doublePrecision('tds_rate').notNull().default(0),
  tcsRate: doublePrecision('tcs_rate').notNull().default(0),
  taxableSubtotal: doublePrecision('taxable_subtotal').notNull().default(0),
  cgstTotal: doublePrecision('cgst_total').notNull().default(0),
  sgstTotal: doublePrecision('sgst_total').notNull().default(0),
  utgstTotal: doublePrecision('utgst_total').notNull().default(0),
  igstTotal: doublePrecision('igst_total').notNull().default(0),
  cessTotal: doublePrecision('cess_total').notNull().default(0),
  totalTax: doublePrecision('total_tax').notNull().default(0),
  tdsAmount: doublePrecision('tds_amount').notNull().default(0),
  tcsAmount: doublePrecision('tcs_amount').notNull().default(0),
  grandTotal: doublePrecision('grand_total').notNull().default(0),
  amountPaid: doublePrecision('amount_paid').notNull().default(0),
  balanceDue: doublePrecision('balance_due').notNull().default(0),
  templateId: text('template_id').notNull().default('indigo-executive'),
  notes: text('notes').notNull().default(''),
  terms: text('terms').notNull().default(''),
  customFields: jsonb('custom_fields')
    .$type<Array<{ label: string; value: string }>>()
    .notNull()
    .default([]),
  attachments: jsonb('attachments')
    .$type<Array<{ name: string; size: number; type: string }>>()
    .notNull()
    .default([]),
  eInvoice: jsonb('e_invoice')
    .$type<{
      irn?: string;
      ackNo?: string;
      ackDate?: string;
      signedQr?: string;
      status?: 'generated' | 'cancelled';
      cancelReason?: string;
    } | null>()
    .default(null),
  eWayBill: jsonb('e_way_bill')
    .$type<{
      ewbNo?: string;
      ewbDate?: string;
      validUpto?: string;
      status?: 'active' | 'cancelled';
      cancelReason?: string;
      cancelledAt?: string;
      supplyType?: string;
      subSupplyType?: string;
      docType?: string;
      fromPincode?: string;
      toPincode?: string;
      distanceKm?: number;
      distanceSource?: string;
      transporterName?: string;
      transporterId?: string;
      transporterDocNo?: string;
      transporterDocDate?: string;
      vehicleNo?: string;
      vehicleType?: 'Regular' | 'ODC';
      transportMode?: string;
    } | null>()
    .default(null),
  isFinalized: boolean('is_finalized').notNull().default(false),
  viewedAt: timestamp('viewed_at'),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const invoiceItems = pgTable('invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: integer('item_id').references(() => items.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  hsnSac: text('hsn_sac').notNull().default('8483'),
  quantity: doublePrecision('quantity').notNull().default(1),
  unit: text('unit').notNull().default('PCS'),
  unitPrice: doublePrecision('unit_price').notNull().default(0),
  discountType: text('discount_type').notNull().default('percent'),
  discountValue: doublePrecision('discount_value').notNull().default(0),
  gstRate: doublePrecision('gst_rate').notNull().default(18),
  cessRate: doublePrecision('cess_rate').notNull().default(0),
  taxTreatment: text('tax_treatment').notNull().default('taxable'),
  taxableValue: doublePrecision('taxable_value').notNull().default(0),
  cgstAmount: doublePrecision('cgst_amount').notNull().default(0),
  sgstAmount: doublePrecision('sgst_amount').notNull().default(0),
  utgstAmount: doublePrecision('utgst_amount').notNull().default(0),
  igstAmount: doublePrecision('igst_amount').notNull().default(0),
  cessAmount: doublePrecision('cess_amount').notNull().default(0),
  totalTax: doublePrecision('total_tax').notNull().default(0),
  lineTotal: doublePrecision('line_total').notNull().default(0),
});

export const quotes = pgTable('quotes', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  quoteNumber: text('quote_number').notNull(),
  kind: text('kind').notNull().default('estimate'), // estimate | proforma
  status: text('status').notNull().default('draft'), // draft | sent | viewed | accepted | declined | converted
  issueDate: text('issue_date').notNull(),
  expiryDate: text('expiry_date').notNull(),
  placeOfSupplyCode: text('place_of_supply_code').notNull().default('29'),
  items: jsonb('items').$type<Array<Record<string, unknown>>>().notNull().default([]),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  totalTax: doublePrecision('total_tax').notNull().default(0),
  grandTotal: doublePrecision('grand_total').notNull().default(0),
  notes: text('notes').notNull().default(''),
  terms: text('terms').notNull().default(''),
  convertedInvoiceId: integer('converted_invoice_id'),
  portalComments: jsonb('portal_comments')
    .$type<Array<{ author: string; text: string; createdAt: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const recurringRules = pgTable('recurring_rules', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  profileName: text('profile_name').notNull(),
  frequency: text('frequency').notNull().default('monthly'), // weekly | monthly | quarterly | yearly
  intervalDays: integer('interval_days').notNull().default(30),
  nextRunDate: text('next_run_date').notNull(),
  autoSend: boolean('auto_send').notNull().default(true),
  status: text('status').notNull().default('active'), // active | paused
  templatePayload: jsonb('template_payload').$type<Record<string, unknown>>().notNull().default({}),
  lastRunAt: timestamp('last_run_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id),
  paymentNumber: text('payment_number').notNull(),
  paymentDate: text('payment_date').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  excessAmount: doublePrecision('excess_amount').notNull().default(0),
  mode: text('mode').notNull().default('upi'),
  splitBreakdown: jsonb('split_breakdown')
    .$type<Array<{ mode: string; amount: number; reference?: string }>>()
    .notNull()
    .default([]),
  reference: text('reference').notNull().default(''),
  tdsDeducted: doublePrecision('tds_deducted').notNull().default(0),
  status: text('status').notNull().default('completed'), // completed | refunded
  gatewayOrderId: text('gateway_order_id').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const paymentLinks = pgTable('payment_links', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceId: integer('invoice_id')
    .references(() => invoices.id, { onDelete: 'cascade' })
    .notNull(),
  token: text('token').notNull().unique(),
  provider: text('provider').notNull().default('payu'), // payu | zoho_payments | upi
  amount: doublePrecision('amount').notNull().default(0),
  status: text('status').notNull().default('created'), // created | paid | expired
  gatewayRef: text('gateway_ref').notNull().default(''),
  paidAt: timestamp('paid_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const creditDebitNotes = pgTable('credit_debit_notes', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id),
  noteNumber: text('note_number').notNull(),
  kind: text('kind').notNull().default('credit_note'), // credit_note | debit_note
  reason: text('reason').notNull().default('Sales Return'),
  issueDate: text('issue_date').notNull(),
  placeOfSupplyCode: text('place_of_supply_code').notNull().default('29'),
  items: jsonb('items').$type<Array<Record<string, unknown>>>().notNull().default([]),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  totalTax: doublePrecision('total_tax').notNull().default(0),
  grandTotal: doublePrecision('grand_total').notNull().default(0),
  settlementType: text('settlement_type').notNull().default('adjust'), // adjust | refund | open
  status: text('status').notNull().default('issued'), // issued | adjusted | refunded
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const purchases = pgTable('purchases', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  vendorId: integer('vendor_id')
    .references(() => parties.id)
    .notNull(),
  docNumber: text('doc_number').notNull(),
  kind: text('kind').notNull().default('purchase_bill'), // purchase_order | purchase_bill | delivery_challan
  status: text('status').notNull().default('received'), // draft | ordered | received | paid | cancelled
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  placeOfSupplyCode: text('place_of_supply_code').notNull().default('29'),
  itcEligible: boolean('itc_eligible').notNull().default(true),
  items: jsonb('items').$type<Array<Record<string, unknown>>>().notNull().default([]),
  subtotal: doublePrecision('subtotal').notNull().default(0),
  totalTax: doublePrecision('total_tax').notNull().default(0),
  grandTotal: doublePrecision('grand_total').notNull().default(0),
  amountPaid: doublePrecision('amount_paid').notNull().default(0),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  vendorId: integer('vendor_id').references(() => parties.id),
  partyId: integer('party_id').references(() => parties.id),
  category: text('category').notNull(),
  expenseDate: text('expense_date').notNull(),
  amount: doublePrecision('amount').notNull().default(0),
  gstAmount: doublePrecision('gst_amount').notNull().default(0),
  isBillable: boolean('is_billable').notNull().default(false),
  billedInvoiceId: integer('billed_invoice_id'),
  receiptName: text('receipt_name').notNull().default(''),
  receiptDataUrl: text('receipt_data_url').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  partyId: integer('party_id')
    .references(() => parties.id)
    .notNull(),
  name: text('name').notNull(),
  hourlyRate: doublePrecision('hourly_rate').notNull().default(1500),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const timeEntries = pgTable('time_entries', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  taskName: text('task_name').notNull(),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  durationMinutes: integer('duration_minutes').notNull().default(60),
  billable: boolean('billable').notNull().default(true),
  billedInvoiceId: integer('billed_invoice_id'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const storeOrders = pgTable('store_orders', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  orderNumber: text('order_number').notNull(),
  customerName: text('customer_name').notNull(),
  customerPhone: text('customer_phone').notNull(),
  customerEmail: text('customer_email').notNull().default(''),
  customerGstin: text('customer_gstin').notNull().default(''),
  shippingAddress: text('shipping_address').notNull(),
  items: jsonb('items').$type<Array<{ itemId: number; name: string; qty: number; price: number; gstRate: number }>>().notNull().default([]),
  totalAmount: doublePrecision('total_amount').notNull().default(0),
  status: text('status').notNull().default('pending'), // pending | confirmed | invoiced
  invoiceId: integer('invoice_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shareLinks = pgTable('share_links', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  docType: text('doc_type').notNull().default('invoice'), // invoice | quote | credit_note | receipt | statement
  docId: integer('doc_id').notNull(),
  token: text('token').notNull().unique(),
  passcodeHash: text('passcode_hash').notNull().default(''),
  expiresAt: timestamp('expires_at'),
  revoked: boolean('revoked').notNull().default(false),
  viewCount: integer('view_count').notNull().default(0),
  lastViewedAt: timestamp('last_viewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailTemplates = pgTable('email_templates', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  eventKey: text('event_key').notNull(),
  name: text('name').notNull(),
  subject: text('subject').notNull(),
  bodyHtml: text('body_html').notNull(),
  senderName: text('sender_name').notNull().default(''),
  replyTo: text('reply_to').notNull().default(''),
  cc: text('cc').notNull().default(''),
  bcc: text('bcc').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const emailLogs = pgTable('email_logs', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id),
  partyId: integer('party_id').references(() => parties.id),
  templateEvent: text('template_event').notNull(),
  recipientEmail: text('recipient_email').notNull(),
  subject: text('subject').notNull(),
  status: text('status').notNull().default('queued'), // queued | sent | delivered | opened | bounced | failed
  provider: text('provider').notNull().default('sandbox'),
  providerMessageId: text('provider_message_id').notNull().default(''),
  trackingId: text('tracking_id').notNull().default(''),
  openCount: integer('open_count').notNull().default(0),
  clickCount: integer('click_count').notNull().default(0),
  errorMessage: text('error_message').notNull().default(''),
  sentAt: timestamp('sent_at'),
  openedAt: timestamp('opened_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const emailJobs = pgTable('email_jobs', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id),
  partyId: integer('party_id').references(() => parties.id),
  jobType: text('job_type').notNull().default('reminder'), // reminder | daily_digest | scheduled_send
  offsetDays: integer('offset_days').notNull().default(0),
  scheduledFor: timestamp('scheduled_for').notNull(),
  status: text('status').notNull().default('pending'), // pending | processing | completed | failed | cancelled
  attempts: integer('attempts').notNull().default(0),
  maxAttempts: integer('max_attempts').notNull().default(3),
  lastError: text('last_error').notNull().default(''),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('info'), // info | success | warning | error
  isRead: boolean('is_read').notNull().default(false),
  linkView: text('link_view').notNull().default('dashboard'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orgIntegrations = pgTable('org_integrations', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  payuEnabled: boolean('payu_enabled').notNull().default(true),
  payuMode: text('payu_mode').notNull().default('sandbox'), // sandbox | live
  payuMerchantKey: text('payu_merchant_key').notNull().default(''),
  payuMerchantSaltEnc: text('payu_merchant_salt_enc').notNull().default(''),
  zohoEnabled: boolean('zoho_enabled').notNull().default(true),
  zohoMode: text('zoho_mode').notNull().default('sandbox'), // sandbox | live
  zohoAccountId: text('zoho_account_id').notNull().default(''),
  zohoApiKeyEnc: text('zoho_api_key_enc').notNull().default(''),
  zohoWebhookSecretEnc: text('zoho_webhook_secret_enc').notNull().default(''),
  payglocalEnabled: boolean('payglocal_enabled').notNull().default(true),
  payglocalMode: text('payglocal_mode').notNull().default('sandbox'), // sandbox | live
  payglocalMerchantId: text('payglocal_merchant_id').notNull().default(''),
  payglocalApiKeyEnc: text('payglocal_api_key_enc').notNull().default(''),
  payglocalWebhookSecretEnc: text('payglocal_webhook_secret_enc').notNull().default(''),
  emailProvider: text('email_provider').notNull().default('sandbox'), // sandbox | smtp | resend | zoho_cpaas
  smtpHost: text('smtp_host').notNull().default(''),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpUser: text('smtp_user').notNull().default(''),
  smtpPassEnc: text('smtp_pass_enc').notNull().default(''),
  smtpFrom: text('smtp_from').notNull().default(''),
  resendApiKeyEnc: text('resend_api_key_enc').notNull().default(''),
  zohoCpaasRegion: text('zoho_cpaas_region').notNull().default('in'),
  zohoCpaasApiKeyEnc: text('zoho_cpaas_api_key_enc').notNull().default(''),
  zohoCpaasFromEmail: text('zoho_cpaas_from_email').notNull().default(''),
  zohoCpaasFromName: text('zoho_cpaas_from_name').notNull().default(''),
  irpEnabled: boolean('irp_enabled').notNull().default(true),
  irpMode: text('irp_mode').notNull().default('sandbox'), // sandbox | live
  irpClientId: text('irp_client_id').notNull().default(''),
  irpClientSecretEnc: text('irp_client_secret_enc').notNull().default(''),
  gstnEnabled: boolean('gstn_enabled').notNull().default(true),
  gstnMode: text('gstn_mode').notNull().default('sandbox'), // sandbox | live
  gstnBaseUrl: text('gstn_base_url').notNull().default(''),
  gstnUsername: text('gstn_username').notNull().default(''),
  gstnClientId: text('gstn_client_id').notNull().default(''),
  gstnClientSecretEnc: text('gstn_client_secret_enc').notNull().default(''),
  gstnAppKeyEnc: text('gstn_app_key_enc').notNull().default(''),
  gstnAuthTokenEnc: text('gstn_auth_token_enc').notNull().default(''),
  gstnTokenExpiresAt: timestamp('gstn_token_expires_at'),
  gstnLastAuthStatus: text('gstn_last_auth_status').notNull().default(''), // ok | failed | pending_otp | simulated
  gstnLastAuthAt: timestamp('gstn_last_auth_at'),
  gstnLastAuthMessage: text('gstn_last_auth_message').notNull().default(''),
  gstnLastAuthLatencyMs: integer('gstn_last_auth_latency_ms').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  planId: text('plan_id').notNull().default('free'), // free | starter | growth | enterprise
  billingCycle: text('billing_cycle').notNull().default('monthly'), // monthly | annual
  status: text('status').notNull().default('active'), // trialing | active | past_due | cancelled
  priceInr: doublePrecision('price_inr').notNull().default(0),
  trialEndsAt: timestamp('trial_ends_at').notNull(),
  currentPeriodStart: timestamp('current_period_start').defaultNow().notNull(),
  currentPeriodEnd: timestamp('current_period_end').notNull(),
  autoRenew: boolean('auto_renew').notNull().default(true),
  paymentProvider: text('payment_provider').notNull().default('none'), // payu | zoho_payments | none
  lastPaymentRef: text('last_payment_ref').notNull().default(''),
  planVersion: integer('plan_version').notNull().default(1),
  graceEndsAt: timestamp('grace_ends_at'),
  cancelledAt: timestamp('cancelled_at'),
  cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
  scheduledPlanId: text('scheduled_plan_id'),
  scheduledCycle: text('scheduled_cycle'),
  isComplimentary: boolean('is_complimentary').notNull().default(false),
  couponCode: text('coupon_code').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionInvoices = pgTable('subscription_invoices', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  subscriptionId: integer('subscription_id')
    .references(() => subscriptions.id, { onDelete: 'cascade' })
    .notNull(),
  receiptNumber: text('receipt_number').notNull(),
  planId: text('plan_id').notNull(),
  billingCycle: text('billing_cycle').notNull(),
  subtotalInr: doublePrecision('subtotal_inr').notNull(),
  discountInr: doublePrecision('discount_inr').notNull().default(0),
  couponCode: text('coupon_code').notNull().default(''),
  gstInr: doublePrecision('gst_inr').notNull(),
  totalInr: doublePrecision('total_inr').notNull(),
  refundedInr: doublePrecision('refunded_inr').notNull().default(0),
  paymentProvider: text('payment_provider').notNull(),
  gatewayRef: text('gateway_ref').notNull().default(''),
  status: text('status').notNull().default('paid'), // pending | paid | failed | overdue | refunded | cancelled
  dueDate: text('due_date').notNull().default(''),
  notes: text('notes').notNull().default(''),
  emailedAt: timestamp('emailed_at'),
  paidAt: timestamp('paid_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ==================== MULTI-TENANT SAAS PLATFORM TABLES ====================

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  singletonKey: text('singleton_key').notNull().unique().default('default'),
  platformName: text('platform_name').notNull().default('VyaparFlow GST'),
  tagline: text('tagline').notNull().default('GST Billing, Inventory & Compliance SaaS'),
  logoUrl: text('logo_url').notNull().default(''),
  faviconUrl: text('favicon_url').notNull().default(''),
  primaryColor: text('primary_color').notNull().default('#4f46e5'),
  defaultCurrency: text('default_currency').notNull().default('INR'),
  defaultTimezone: text('default_timezone').notNull().default('Asia/Kolkata'),
  gstRatePercent: doublePrecision('gst_rate_percent').notNull().default(18),
  platformGstin: text('platform_gstin').notNull().default(''),
  legalEntityName: text('legal_entity_name').notNull().default('Allientic Lab Technologies'),
  supportEmail: text('support_email').notNull().default('support@vyaparflow.in'),
  supportPhone: text('support_phone').notNull().default(''),
  registrationEnabled: boolean('registration_enabled').notNull().default(true),
  requireEmailVerification: boolean('require_email_verification').notNull().default(false),
  defaultPlanId: text('default_plan_id').notNull().default('free'),
  defaultTrialDays: integer('default_trial_days').notNull().default(14),
  defaultGraceDays: integer('default_grace_days').notNull().default(7),
  maintenanceMode: boolean('maintenance_mode').notNull().default(false),
  maintenanceMessage: text('maintenance_message').notNull().default('Scheduled maintenance in progress. Please check back shortly.'),
  termsUrl: text('terms_url').notNull().default(''),
  privacyUrl: text('privacy_url').notNull().default(''),
  dataRetentionDays: integer('data_retention_days').notNull().default(2555),
  // Encrypted gateway & messaging credentials stored server-side only
  emailProvider: text('email_provider').notNull().default('sandbox'), // sandbox | smtp | resend | zoho_cpaas
  smtpHost: text('smtp_host').notNull().default(''),
  smtpPort: integer('smtp_port').notNull().default(587),
  smtpUser: text('smtp_user').notNull().default(''),
  smtpPassEnc: text('smtp_pass_enc').notNull().default(''),
  smtpFrom: text('smtp_from').notNull().default(''),
  resendApiKeyEnc: text('resend_api_key_enc').notNull().default(''),
  zohoCpaasRegion: text('zoho_cpaas_region').notNull().default('in'),
  zohoCpaasApiKeyEnc: text('zoho_cpaas_api_key_enc').notNull().default(''),
  zohoCpaasFromEmail: text('zoho_cpaas_from_email').notNull().default(''),
  zohoCpaasFromName: text('zoho_cpaas_from_name').notNull().default(''),
  payuEnabled: boolean('payu_enabled').notNull().default(false),
  payuMode: text('payu_mode').notNull().default('sandbox'), // sandbox | live
  payuMerchantKey: text('payu_merchant_key').notNull().default(''),
  payuMerchantSaltEnc: text('payu_merchant_salt_enc').notNull().default(''),
  zohoEnabled: boolean('zoho_enabled').notNull().default(false),
  zohoMode: text('zoho_mode').notNull().default('sandbox'), // sandbox | live
  zohoAccountId: text('zoho_account_id').notNull().default(''),
  zohoApiKeyEnc: text('zoho_api_key_enc').notNull().default(''),
  zohoWebhookSecretEnc: text('zoho_webhook_secret_enc').notNull().default(''),
  payglocalEnabled: boolean('payglocal_enabled').notNull().default(false),
  payglocalMode: text('payglocal_mode').notNull().default('sandbox'), // sandbox | live
  payglocalMerchantId: text('payglocal_merchant_id').notNull().default(''),
  payglocalApiKeyEnc: text('payglocal_api_key_enc').notNull().default(''),
  payglocalWebhookSecretEnc: text('payglocal_webhook_secret_enc').notNull().default(''),
  whatsappProvider: text('whatsapp_provider').notNull().default('none'),
  whatsappApiKeyEnc: text('whatsapp_api_key_enc').notNull().default(''),
  smsProvider: text('sms_provider').notNull().default('none'),
  smsApiKeyEnc: text('sms_api_key_enc').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const featureRegistry = pgTable('feature_registry', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  category: text('category').notNull().default('core'), // core | sales | compliance | operations | channels | platform
  valueType: text('value_type').notNull().default('boolean'), // boolean | limit
  defaultLimit: integer('default_limit').notNull().default(-1), // -1 = unlimited
  limitPeriod: text('limit_period').notNull().default('monthly'), // monthly | daily | yearly | lifetime
  dependsOn: jsonb('depends_on').$type<string[]>().notNull().default([]),
  globalEnabled: boolean('global_enabled').notNull().default(true),
  isQuotaResource: boolean('is_quota_resource').notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const saasPlans = pgTable('saas_plans', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // e.g. free | starter | growth | enterprise | custom
  name: text('name').notNull(),
  targetAudience: text('target_audience').notNull().default(''),
  tagline: text('tagline').notNull().default(''),
  description: text('description').notNull().default(''),
  currency: text('currency').notNull().default('INR'),
  monthlyPriceInr: doublePrecision('monthly_price_inr').notNull().default(0),
  quarterlyPriceInr: doublePrecision('quarterly_price_inr').notNull().default(0),
  halfYearlyPriceInr: doublePrecision('half_yearly_price_inr').notNull().default(0),
  annualPriceInr: doublePrecision('annual_price_inr').notNull().default(0),
  lifetimePriceInr: doublePrecision('lifetime_price_inr').notNull().default(0),
  setupFeeInr: doublePrecision('setup_fee_inr').notNull().default(0),
  taxRatePercent: doublePrecision('tax_rate_percent').notNull().default(18),
  trialDays: integer('trial_days').notNull().default(14),
  graceDays: integer('grace_days').notNull().default(7),
  supportLevel: text('support_level').notNull().default('email'), // community | email | priority | dedicated
  isFree: boolean('is_free').notNull().default(false),
  isRecommended: boolean('is_recommended').notNull().default(false),
  isPublic: boolean('is_public').notNull().default(true),
  status: text('status').notNull().default('active'), // active | draft | archived
  displayOrder: integer('display_order').notNull().default(0),
  version: integer('version').notNull().default(1),
  capabilities: jsonb('capabilities').$type<string[]>().notNull().default([]),
  limitsJson: jsonb('limits_json').$type<Record<string, number>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const saasPlanVersions = pgTable('saas_plan_versions', {
  id: serial('id').primaryKey(),
  planId: integer('plan_id')
    .references(() => saasPlans.id, { onDelete: 'cascade' })
    .notNull(),
  version: integer('version').notNull(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: text('created_by').notNull().default('system'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const saasPlanFeatures = pgTable('saas_plan_features', {
  id: serial('id').primaryKey(),
  planId: integer('plan_id')
    .references(() => saasPlans.id, { onDelete: 'cascade' })
    .notNull(),
  featureKey: text('feature_key').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  limitValue: integer('limit_value').notNull().default(-1), // -1 = unlimited
  limitPeriod: text('limit_period').notNull().default('monthly'),
});

export const tenantFeatureOverrides = pgTable('tenant_feature_overrides', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  featureKey: text('feature_key').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  limitValue: integer('limit_value'), // null = inherit from plan
  expiresAt: timestamp('expires_at'),
  reason: text('reason').notNull().default(''),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const subscriptionHistory = pgTable('subscription_history', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  subscriptionId: integer('subscription_id'),
  eventType: text('event_type').notNull(), // created | upgraded | downgraded | renewed | trial_extended | cancelled | suspended | reactivated | expired | complimentary
  fromPlanId: text('from_plan_id').notNull().default(''),
  toPlanId: text('to_plan_id').notNull().default(''),
  fromStatus: text('from_status').notNull().default(''),
  toStatus: text('to_status').notNull().default(''),
  actorEmail: text('actor_email').notNull().default('system'),
  notes: text('notes').notNull().default(''),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const saasAddons = pgTable('saas_addons', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  resourceKey: text('resource_key').notNull().default(''), // e.g. invoicesPerMonth | teamUsers | branches | warehouses | featureKey
  quotaDelta: integer('quota_delta').notNull().default(0),
  billingType: text('billing_type').notNull().default('recurring'), // recurring | one_time
  priceInr: doublePrecision('price_inr').notNull().default(0),
  currency: text('currency').notNull().default('INR'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const subscriptionAddons = pgTable('subscription_addons', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  addonId: integer('addon_id')
    .references(() => saasAddons.id, { onDelete: 'cascade' })
    .notNull(),
  quantity: integer('quantity').notNull().default(1),
  status: text('status').notNull().default('active'), // active | cancelled
  amountInr: doublePrecision('amount_inr').notNull().default(0),
  purchasedAt: timestamp('purchased_at').defaultNow().notNull(),
  expiresAt: timestamp('expires_at'),
});

export const coupons = pgTable('coupons', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  description: text('description').notNull().default(''),
  discountType: text('discount_type').notNull().default('percent'), // percent | fixed | trial_days
  discountValue: doublePrecision('discount_value').notNull().default(0),
  duration: text('duration').notNull().default('once'), // once | recurring
  applicablePlanIds: jsonb('applicable_plan_ids').$type<string[]>().notNull().default([]), // empty = all plans
  minPurchaseInr: doublePrecision('min_purchase_inr').notNull().default(0),
  maxRedemptions: integer('max_redemptions').notNull().default(0), // 0 = unlimited
  redeemedCount: integer('redeemed_count').notNull().default(0),
  validFrom: timestamp('valid_from'),
  validUntil: timestamp('valid_until'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const couponRedemptions = pgTable('coupon_redemptions', {
  id: serial('id').primaryKey(),
  couponId: integer('coupon_id')
    .references(() => coupons.id, { onDelete: 'cascade' })
    .notNull(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id').references(() => users.id),
  invoiceId: integer('invoice_id'),
  discountAppliedInr: doublePrecision('discount_applied_inr').notNull().default(0),
  redeemedAt: timestamp('redeemed_at').defaultNow().notNull(),
});

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  severity: text('severity').notNull().default('info'), // info | warning | critical | promo
  targetAudience: text('target_audience').notNull().default('all'), // all | plan | org
  targetPlanIds: jsonb('target_plan_ids').$type<string[]>().notNull().default([]),
  targetOrgIds: jsonb('target_org_ids').$type<number[]>().notNull().default([]),
  ctaLabel: text('cta_label').notNull().default(''),
  ctaUrl: text('cta_url').notNull().default(''),
  startsAt: timestamp('starts_at').defaultNow().notNull(),
  endsAt: timestamp('ends_at'),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const supportTickets = pgTable('support_tickets', {
  id: serial('id').primaryKey(),
  ticketNumber: text('ticket_number').notNull().unique(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  assignedAgentId: integer('assigned_agent_id').references(() => users.id),
  subject: text('subject').notNull(),
  category: text('category').notNull().default('billing'), // billing | technical | gst | feature_request | account
  priority: text('priority').notNull().default('medium'), // low | medium | high | urgent
  status: text('status').notNull().default('open'), // open | in_progress | waiting | resolved | closed
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const supportMessages = pgTable('support_messages', {
  id: serial('id').primaryKey(),
  ticketId: integer('ticket_id')
    .references(() => supportTickets.id, { onDelete: 'cascade' })
    .notNull(),
  senderUserId: integer('sender_user_id').references(() => users.id),
  senderEmail: text('sender_email').notNull(),
  senderRole: text('sender_role').notNull().default('customer'), // customer | support | admin
  body: text('body').notNull(),
  isInternalNote: boolean('is_internal_note').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminNotes = pgTable('admin_notes', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  authorEmail: text('author_email').notNull(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const platformAuditLogs = pgTable('platform_audit_logs', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id'),
  actorUserId: integer('actor_user_id'),
  actorEmail: text('actor_email').notNull(),
  actorRole: text('actor_role').notNull().default('Platform Admin'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  ipAddress: text('ip_address').notNull().default(''),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const errorLogs = pgTable('error_logs', {
  id: serial('id').primaryKey(),
  level: text('level').notNull().default('error'), // warn | error | fatal
  source: text('source').notNull().default('api'),
  method: text('method').notNull().default(''),
  path: text('path').notNull().default(''),
  statusCode: integer('status_code').notNull().default(500),
  message: text('message').notNull(),
  userId: integer('user_id'),
  orgId: integer('org_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: serial('id').primaryKey(),
  sessionId: text('session_id').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  ipAddress: text('ip_address').notNull().default(''),
  userAgent: text('user_agent').notNull().default(''),
  impersonatedByUserId: integer('impersonated_by_user_id'),
  impersonatedOrgId: integer('impersonated_org_id'),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  lastSeenAt: timestamp('last_seen_at').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usageRecords = pgTable('usage_records', {
  id: serial('id').primaryKey(),
  orgId: integer('org_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  resourceKey: text('resource_key').notNull(),
  periodKey: text('period_key').notNull(), // e.g. 2026-12 | 2026-12-22 | lifetime
  usedCount: integer('used_count').notNull().default(0),
  warned80: boolean('warned_80').notNull().default(false),
  warned90: boolean('warned_90').notNull().default(false),
  warned100: boolean('warned_100').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const webhookEvents = pgTable('webhook_events', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull(), // payu | zoho_payments | payglocal
  eventId: text('event_id').notNull().unique(),
  eventType: text('event_type').notNull().default(''),
  status: text('status').notNull().default('processed'), // processed | ignored | failed
  payloadHash: text('payload_hash').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

