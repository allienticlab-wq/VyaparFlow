import { Plus, Printer, Trash2, X } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { GST_SLABS, INDIAN_STATES } from '../shared/gst.ts';
import type { Organization, Party } from '../types/app.ts';
import { INVOICE_TEMPLATES, InvoicePreviewSheet, type PreviewDocumentData } from './InvoicePreviewTemplates.tsx';
import { Button, Input, Select } from './ui/primitives.tsx';

interface FreeLineItem {
  id: string;
  name: string;
  hsnSac: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  gstRate: number;
}

export const FreeInvoiceGeneratorModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onStartTrial: () => void;
}> = ({ open, onClose, onStartTrial }) => {
  const [sellerName, setSellerName] = useState('Apex Trading Co.');
  const [sellerGstin, setSellerGstin] = useState('29AABCA1234B1Z5');
  const [sellerState, setSellerState] = useState('29');
  const [sellerAddress, setSellerAddress] = useState('14 MG Road, Bengaluru 560001');
  const [upiVpa, setUpiVpa] = useState('apextrading@okicici');

  const [buyerName, setBuyerName] = useState('Kaveri Retailers');
  const [buyerGstin, setBuyerGstin] = useState('29AABCK7742B1Z9');
  const [buyerAddress, setBuyerAddress] = useState('Jayanagar 4th Block, Bengaluru');
  const [placeOfSupply, setPlaceOfSupply] = useState('29');

  const [invoiceNumber, setInvoiceNumber] = useState('INV-2026/001');
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [templateId, setTemplateId] = useState<string>('indigo-executive');
  const [items, setItems] = useState<FreeLineItem[]>([
    { id: '1', name: 'Consulting / Product Supply', hsnSac: '998314', quantity: 1, unit: 'NOS', unitPrice: 15000, gstRate: 18 },
    { id: '2', name: 'Annual Support Package', hsnSac: '998313', quantity: 1, unit: 'YR', unitPrice: 6000, gstRate: 18 },
  ]);

  const org: Organization = useMemo(
    () => ({
      id: 0,
      name: sellerName || 'Your Business',
      legalName: sellerName || 'Your Business',
      slug: 'free-gen',
      gstin: sellerGstin.trim().toUpperCase(),
      pan: sellerGstin.trim().length >= 12 ? sellerGstin.trim().toUpperCase().slice(2, 12) : '',
      stateCode: sellerState,
      address: sellerAddress,
      city: '',
      pincode: '',
      phone: '',
      email: '',
      website: '',
      logoUrl: '',
      brandColor: '#4f46e5',
      upiVpa: upiVpa || 'business@okicici',
      upiPayeeName: sellerName || 'Business',
      bankDetails: { bankName: '', accountNo: '', ifsc: '', branch: '' },
      isComposition: false,
      eInvoiceEnabled: false,
      eInvoiceThresholdCr: 5,
      defaultCurrency: 'INR',
      defaultNotes: 'Thank you for your business.',
      defaultTerms: 'Payment due within 15 days.',
      signatureName: 'Authorised Signatory',
      invoiceTemplate: templateId,
      reminderConfig: { enabled: false, offsets: [], quietHoursStart: 21, quietHoursEnd: 8, maxPerMinute: 30 },
      currenciesConfig: [{ code: 'INR', symbol: '₹', rateToInr: 1 }],
    }),
    [sellerName, sellerGstin, sellerState, sellerAddress, upiVpa, templateId],
  );

  const party: Party = useMemo(
    () => ({
      id: 0,
      orgId: 0,
      kind: 'customer',
      name: buyerName || 'Customer',
      companyName: buyerName || 'Customer',
      gstin: buyerGstin.trim().toUpperCase(),
      pan: '',
      stateCode: placeOfSupply,
      gstTreatment: buyerGstin.trim() ? 'regular' : 'unregistered',
      billingAddress: buyerAddress,
      shippingAddress: buyerAddress,
      email: '',
      phone: '',
      contacts: [],
      paymentTermsDays: 15,
      openingBalance: 0,
      creditLimit: 0,
      remindersEnabled: false,
      portalToken: '',
    }),
    [buyerName, buyerGstin, buyerAddress, placeOfSupply],
  );

  const doc: PreviewDocumentData = useMemo(
    () => ({
      invoiceNumber,
      issueDate,
      dueDate,
      currency: 'INR',
      placeOfSupplyCode: placeOfSupply,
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
      notes: 'Thank you for your business.',
      terms: 'Payment due within 15 days.',
      templateId,
      items: items.map((it) => ({
        name: it.name,
        hsnSac: it.hsnSac,
        quantity: Number(it.quantity) || 0,
        unit: it.unit || 'NOS',
        unitPrice: Number(it.unitPrice) || 0,
        gstRate: Number(it.gstRate) || 0,
      })),
    }),
    [invoiceNumber, issueDate, dueDate, placeOfSupply, templateId, items],
  );

  if (!open) return null;

  const updateItem = (id: string, patch: Partial<FreeLineItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-xs p-3 sm:p-6 print:static print:bg-white print:p-0">
      <div className="mx-auto max-w-6xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden print:border-0 print:shadow-none">
        {/* Top Modal Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800 print:hidden">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Free GST Invoice Generator (No Login Required)
            </h3>
            <p className="text-xs text-slate-500">
              Auto-calculates CGST+SGST or IGST, INR amount in words, and live UPI payment QR.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button type="button" variant="outline" size="md" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              <span>Print / Save PDF</span>
            </Button>
            <Button type="button" size="md" onClick={onStartTrial}>
              <span>Save &amp; Send via Trial</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close generator"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left Form */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 p-5 space-y-5 dark:border-slate-800 max-h-[82vh] overflow-y-auto print:hidden">
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                1. Your Business Details
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Input
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  placeholder="Business Name"
                />
                <Input
                  value={sellerGstin}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setSellerGstin(v);
                    if (v.length >= 2 && INDIAN_STATES.some((s) => s.code === v.slice(0, 2))) {
                      setSellerState(v.slice(0, 2));
                    }
                  }}
                  maxLength={15}
                  placeholder="Seller GSTIN (optional)"
                  className="font-mono"
                />
                <Select value={sellerState} onChange={(e) => setSellerState(e.target.value)}>
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="UPI ID (for QR)"
                  className="font-mono"
                />
              </div>
              <Input
                value={sellerAddress}
                onChange={(e) => setSellerAddress(e.target.value)}
                placeholder="Seller Address"
              />
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                2. Customer &amp; Invoice Metadata
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Input
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Customer Name"
                />
                <Input
                  value={buyerGstin}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    setBuyerGstin(v);
                    if (v.length >= 2 && INDIAN_STATES.some((s) => s.code === v.slice(0, 2))) {
                      setPlaceOfSupply(v.slice(0, 2));
                    }
                  }}
                  maxLength={15}
                  placeholder="Buyer GSTIN (optional)"
                  className="font-mono"
                />
                <Select value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)}>
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      POS: {s.code} - {s.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Invoice #"
                  className="font-mono"
                />
                <Input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
                <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
              <Input
                value={buyerAddress}
                onChange={(e) => setBuyerAddress(e.target.value)}
                placeholder="Billing Address"
              />
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                  3. Line Items &amp; GST Rate
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      {
                        id: String(Date.now()),
                        name: 'New Item',
                        hsnSac: '8471',
                        quantity: 1,
                        unit: 'NOS',
                        unitPrice: 1000,
                        gstRate: 18,
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Item
                </button>
              </div>
              <div className="space-y-2.5">
                {items.map((it) => (
                  <div
                    key={it.id}
                    className="rounded-xl border border-slate-200 p-2.5 space-y-2 dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        value={it.name}
                        onChange={(e) => updateItem(it.id, { name: e.target.value })}
                        placeholder="Item / Service"
                        className="flex-1"
                      />
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <Input
                        value={it.hsnSac}
                        onChange={(e) => updateItem(it.id, { hsnSac: e.target.value })}
                        placeholder="HSN"
                        className="font-mono text-xs"
                      />
                      <Input
                        type="number"
                        min={1}
                        value={it.quantity}
                        onChange={(e) => updateItem(it.id, { quantity: Number(e.target.value) })}
                        placeholder="Qty"
                        className="font-mono text-xs"
                      />
                      <Input
                        type="number"
                        min={0}
                        value={it.unitPrice}
                        onChange={(e) => updateItem(it.id, { unitPrice: Number(e.target.value) })}
                        placeholder="Rate"
                        className="font-mono text-xs"
                      />
                      <Select
                        value={String(it.gstRate)}
                        onChange={(e) => updateItem(it.id, { gstRate: Number(e.target.value) })}
                        className="text-xs"
                      >
                        {GST_SLABS.map((r) => (
                          <option key={r} value={r}>
                            {r}% GST
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <label className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                4. Choose Print Format (10 Layouts)
              </label>
              <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {INVOICE_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {/* Right Live Preview */}
          <div className="lg:col-span-7 bg-slate-100 p-4 sm:p-6 dark:bg-slate-950 max-h-[82vh] overflow-y-auto print:bg-white print:p-0 print:max-h-none print:overflow-visible">
            <InvoicePreviewSheet org={org} party={party} doc={doc} />
          </div>
        </div>
      </div>
    </div>
  );
};
