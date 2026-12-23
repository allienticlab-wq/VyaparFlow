export type NavView =
  | 'dashboard'
  | 'invoices'
  | 'invoice-editor'
  | 'quotes'
  | 'recurring'
  | 'payments'
  | 'notes'
  | 'parties'
  | 'items'
  | 'inventory'
  | 'purchases'
  | 'expenses'
  | 'time-tracking'
  | 'pos'
  | 'store'
  | 'reports'
  | 'notifications'
  | 'import-export'
  | 'billing'
  | 'admin'
  | 'super-admin'
  | 'settings';

export type OrgRole = 'Admin' | 'Accountant' | 'Sales' | 'Staff' | 'Viewer';

export interface Organization {
  id: number;
  name: string;
  legalName: string;
  slug: string;
  gstin: string;
  pan: string;
  stateCode: string;
  address: string;
  city: string;
  pincode: string;
  phone: string;
  email: string;
  website: string;
  logoUrl: string;
  brandColor: string;
  upiVpa: string;
  upiPayeeName: string;
  bankDetails: { bankName: string; accountNo: string; ifsc: string; branch: string };
  isComposition: boolean;
  eInvoiceEnabled: boolean;
  eInvoiceThresholdCr: number;
  defaultCurrency: string;
  defaultNotes: string;
  defaultTerms: string;
  signatureName: string;
  invoiceTemplate: string;
  reminderConfig: {
    enabled: boolean;
    offsets: number[];
    quietHoursStart: number;
    quietHoursEnd: number;
    maxPerMinute: number;
    sendHourIst?: number;
    stopOnPayment?: boolean;
  };
  currenciesConfig: Array<{ code: string; symbol: string; rateToInr: number }>;
  role?: OrgRole;
  allowGatewayPayments?: boolean;
  showPlatformBranding?: boolean;
}

export interface Branch {
  id: number;
  orgId: number;
  name: string;
  gstin: string;
  stateCode: string;
  address: string;
  city: string;
  pincode: string;
  seriesPrefix: string;
  isDefault: boolean;
}

export interface Warehouse {
  id: number;
  orgId: number;
  branchId: number | null;
  name: string;
  code: string;
  address: string;
  isDefault: boolean;
}

export interface OrgMember {
  id: number;
  orgId: number;
  userId: number | null;
  email: string;
  displayName: string;
  role: OrgRole;
  permissions: string[];
  status: string;
  hasPassword?: boolean;
  isActive?: boolean;
  lastLoginAt?: string | null;
}

export interface OrgIntegrationsInfo {
  payuEnabled: boolean;
  payuMode: 'sandbox' | 'live';
  payuMerchantKey?: string;
  hasPayuSalt?: boolean;
  payuMerchantSaltMasked?: string;
  zohoEnabled: boolean;
  zohoMode: 'sandbox' | 'live';
  zohoAccountId?: string;
  hasZohoApiKey?: boolean;
  zohoApiKeyMasked?: string;
  hasZohoWebhookSecret?: boolean;
  zohoWebhookSecretMasked?: string;
  payglocalEnabled?: boolean;
  payglocalMode?: 'sandbox' | 'live';
  payglocalMerchantId?: string;
  hasPayglocalApiKey?: boolean;
  payglocalApiKeyMasked?: string;
  hasPayglocalWebhookSecret?: boolean;
  payglocalWebhookSecretMasked?: string;
  emailProvider: 'sandbox' | 'smtp' | 'resend' | 'zoho_cpaas';
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  hasSmtpPass?: boolean;
  smtpPassMasked?: string;
  smtpFrom?: string;
  hasResendApiKey?: boolean;
  resendApiKeyMasked?: string;
  zohoCpaasRegion?: 'in' | 'com' | 'zeptomail_com' | 'eu' | 'au' | 'ca' | 'jp';
  hasZohoCpaasApiKey?: boolean;
  zohoCpaasApiKeyMasked?: string;
  zohoCpaasFromEmail?: string;
  zohoCpaasFromName?: string;
  irpEnabled: boolean;
  irpMode: 'sandbox' | 'live';
  irpClientId?: string;
  hasIrpClientSecret?: boolean;
  irpClientSecretMasked?: string;
}

export interface OrgSubscription {
  id: number;
  orgId: number;
  planId: 'free' | 'starter' | 'growth' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  status: 'trialing' | 'active' | 'past_due' | 'cancelled';
  priceInr: number;
  trialEndsAt: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  autoRenew: boolean;
  paymentProvider: 'payu' | 'zoho_payments' | 'payglocal' | 'none';
  lastPaymentRef: string;
}

export interface SubscriptionInvoiceRecord {
  id: number;
  orgId: number;
  subscriptionId: number;
  receiptNumber: string;
  planId: 'free' | 'starter' | 'growth' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  subtotalInr: number;
  gstInr: number;
  totalInr: number;
  paymentProvider: string;
  gatewayRef: string;
  status: string;
  dueDate?: string;
  notes?: string;
  emailedAt?: string | null;
  paidAt: string | null;
  createdAt?: string;
}

export interface Party {
  id: number;
  orgId: number;
  kind: 'customer' | 'vendor' | 'both';
  name: string;
  companyName: string;
  gstin: string;
  pan: string;
  stateCode: string;
  gstTreatment: 'regular' | 'unregistered' | 'composition' | 'sez' | 'export';
  billingAddress: string;
  shippingAddress: string;
  email: string;
  phone: string;
  contacts: Array<{ name: string; role: string; email: string; phone: string }>;
  paymentTermsDays: number;
  openingBalance: number;
  creditLimit: number;
  remindersEnabled: boolean;
  portalToken: string;
  portalEnabled?: boolean;
  hasPortalPasscode?: boolean;
}

export interface CatalogItem {
  id: number;
  orgId: number;
  type: 'goods' | 'service';
  name: string;
  sku: string;
  barcode: string;
  hsnSac: string;
  unit: string;
  salePrice: number;
  purchasePrice: number;
  gstRate: number;
  cessRate: number;
  taxTreatment: 'taxable' | 'nil_rated' | 'exempt' | 'non_gst';
  trackInventory: boolean;
  stockQty: number;
  reorderLevel: number;
  batchNumber: string;
  serialNumber: string;
  imageUrl: string;
  showInStore: boolean;
  warehouseId: number | null;
}

export interface InvoiceItemRow {
  id?: number;
  itemId?: number | null;
  name: string;
  description: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountType: 'percent' | 'amount';
  discountValue: number;
  gstRate: number;
  cessRate: number;
  taxTreatment: 'taxable' | 'nil_rated' | 'exempt' | 'non_gst';
  taxableValue: number;
  cgstAmount: number;
  sgstAmount: number;
  utgstAmount: number;
  igstAmount: number;
  cessAmount: number;
  totalTax: number;
  lineTotal: number;
}

export interface InvoiceRecord {
  id: number;
  orgId: number;
  branchId: number | null;
  partyId: number;
  invoiceNumber: string;
  seriesPrefix: string;
  financialYear: string;
  docKind: 'invoice' | 'pos';
  status: 'draft' | 'sent' | 'viewed' | 'partial' | 'paid' | 'overdue' | 'void';
  issueDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: number;
  placeOfSupplyCode: string;
  supplyType: string;
  pricingMode: 'exclusive' | 'inclusive';
  isRcm: boolean;
  isComposition: boolean;
  billDiscountType: 'percent' | 'amount';
  billDiscountValue: number;
  shippingCharges: number;
  shippingGstRate: number;
  adjustment: number;
  tdsRate: number;
  tcsRate: number;
  taxableSubtotal: number;
  cgstTotal: number;
  sgstTotal: number;
  utgstTotal: number;
  igstTotal: number;
  cessTotal: number;
  totalTax: number;
  tdsAmount: number;
  tcsAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  templateId: string;
  notes: string;
  terms: string;
  customFields: Array<{ label: string; value: string }>;
  attachments: Array<{ name: string; size: number; type: string }>;
  eInvoice: { irn?: string; ackNo?: string; ackDate?: string; signedQr?: string; status?: string; cancelReason?: string } | null;
  eWayBill: {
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
  } | null;
  isFinalized: boolean;
  viewedAt: string | null;
  items: InvoiceItemRow[];
}

export interface WorkspaceData {
  organization: Organization;
  role: OrgRole;
  subscription?: OrgSubscription;
  subscriptionInvoices?: SubscriptionInvoiceRecord[];
  entitlements?: {
    customBranding: boolean;
    showPlatformBranding: boolean;
    planSlug: string;
    planName: string;
    features?: Record<string, { enabled: boolean; limit: number; source: string }>;
    limits?: Record<string, number>;
  };
  platform?: {
    platformName: string;
    tagline: string;
    primaryColor: string;
    defaultCurrency: string;
    supportEmail: string;
    supportPhone: string;
    registrationEnabled: boolean;
    maintenanceMode: boolean;
    maintenanceMessage: string;
    termsUrl: string;
    privacyUrl: string;
  };
  integrations?: OrgIntegrationsInfo;
  branches: Branch[];
  warehouses: Warehouse[];
  members: OrgMember[];
  numberSeries: Array<{ id: number; docType: string; prefix: string; financialYear: string; nextNumber: number }>;
  parties: Party[];
  items: CatalogItem[];
  stockMovements: Array<{ id: number; itemId: number; qtyDelta: number; reason: string; referenceType: string; createdBy: string; createdAt: string }>;
  invoices: InvoiceRecord[];
  quotes: Array<{
    id: number;
    partyId: number;
    quoteNumber: string;
    kind: 'estimate' | 'proforma' | 'delivery_challan' | 'purchase_order';
    status: string;
    issueDate: string;
    expiryDate: string;
    placeOfSupplyCode: string;
    items: Array<Record<string, unknown>>;
    subtotal: number;
    totalTax: number;
    grandTotal: number;
    notes: string;
    convertedInvoiceId: number | null;
    portalComments: Array<{ author: string; text: string; createdAt: string }>;
  }>;
  recurringRules: Array<{
    id: number;
    partyId: number;
    profileName: string;
    frequency: string;
    intervalDays?: number;
    nextRunDate: string;
    autoSend: boolean;
    status: 'active' | 'paused';
    templatePayload?: Record<string, unknown>;
    lastRunAt: string | null;
    createdAt?: string;
  }>;
  payments: Array<{
    id: number;
    partyId: number;
    invoiceId: number | null;
    paymentNumber: string;
    paymentDate: string;
    amount: number;
    excessAmount: number;
    mode: string;
    splitBreakdown: Array<{ mode: string; amount: number }>;
    reference: string;
    tdsDeducted: number;
    status: string;
  }>;
  paymentLinks: Array<{
    id: number;
    invoiceId: number;
    token: string;
    provider: string;
    amount: number;
    status: string;
  }>;
  creditDebitNotes: Array<{
    id: number;
    partyId: number;
    invoiceId: number | null;
    noteNumber: string;
    kind: 'credit_note' | 'debit_note';
    reason: string;
    issueDate: string;
    subtotal: number;
    totalTax: number;
    grandTotal: number;
    settlementType: string;
    status: string;
  }>;
  purchases: Array<{
    id: number;
    vendorId: number;
    docNumber: string;
    kind: 'purchase_order' | 'purchase_bill' | 'delivery_challan';
    status: string;
    issueDate: string;
    dueDate: string;
    placeOfSupplyCode?: string;
    itcEligible: boolean;
    subtotal: number;
    totalTax: number;
    grandTotal: number;
    amountPaid: number;
    notes?: string;
  }>;
  expenses: Array<{
    id: number;
    partyId: number | null;
    category: string;
    expenseDate: string;
    amount: number;
    gstAmount: number;
    isBillable: boolean;
    billedInvoiceId: number | null;
    receiptName: string;
    notes: string;
  }>;
  projects: Array<{ id: number; partyId: number; name: string; hourlyRate: number; status: string }>;
  timeEntries: Array<{ id: number; projectId: number; taskName: string; durationMinutes: number; billable: boolean; billedInvoiceId: number | null; notes: string }>;
  storeOrders: Array<{
    id: number;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    customerGstin: string;
    shippingAddress: string;
    items: Array<{ itemId: number; name: string; qty: number; price: number; gstRate: number }>;
    totalAmount: number;
    status: string;
    invoiceId: number | null;
  }>;
  shareLinks: Array<{
    id: number;
    docType: string;
    docId: number;
    token: string;
    expiresAt: string | null;
    revoked: boolean;
    viewCount: number;
    lastViewedAt: string | null;
  }>;
  emailTemplates: Array<{
    id: number;
    eventKey: string;
    name: string;
    subject: string;
    bodyHtml: string;
    senderName: string;
    replyTo: string;
    cc: string;
    bcc: string;
  }>;
  emailLogs: Array<{
    id: number;
    invoiceId: number | null;
    recipientEmail: string;
    subject: string;
    templateEvent: string;
    status: string;
    provider: string;
    openCount: number;
    clickCount: number;
    sentAt: string | null;
  }>;
  emailJobs: Array<{
    id: number;
    invoiceId: number | null;
    jobType: string;
    offsetDays: number;
    scheduledFor: string;
    status: string;
    attempts: number;
    lastError: string;
  }>;
  notifications: Array<{
    id: number;
    title: string;
    message: string;
    category: string;
    isRead: boolean;
    linkView: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: number;
    actorEmail: string;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
}
