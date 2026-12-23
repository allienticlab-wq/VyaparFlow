import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  FileCheck,
  Keyboard,
  LayoutTemplate,
  Lock,
  PencilLine,
  Plus,
  Printer,
  QrCode,
  Share2,
  Trash2,
  Truck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import {
  downloadInvoicePdf,
  type CopyLabelId,
  type PaperSize,
} from '../lib/invoice-pdf.ts';
import { getFeatureState } from '../lib/features.ts';
import {
  getFontShortLabel,
  saveInvoiceStyle,
  useInvoiceStyle,
  type InvoiceStyle,
} from '../lib/invoice-style.ts';
import {
  calculateInvoiceTotals,
  formatINR,
  getStateByCode,
  GST_SLABS,
  INDIAN_STATES,
  validateGSTIN,
  type SupplyType,
} from '../shared/gst.ts';
import {
  calculatePinDistanceKm,
  extractIndianPincode,
  getDefaultPincodeForState,
} from '../shared/ewaybill-distance.ts';
import type { CatalogItem, InvoiceRecord, NavView, Party, WorkspaceData } from '../types/app.ts';
import { INVOICE_TEMPLATES, InvoicePreviewSheet } from './InvoicePreviewTemplates.tsx';
import { NicEwayBillModal } from './NicEwayBillModal.tsx';
import { SearchableCombobox } from './SearchableCombobox.tsx';
import { ShareModal } from './ShareModal.tsx';
import { TemplateGalleryModal } from './TemplateGalleryModal.tsx';
import { UpgradeModal } from './UpgradeModal.tsx';
import { UpiQrCustomizerModal } from './UpiQrCustomizerModal.tsx';
import { Button, Card, CHECKBOX_CLASS, Input, Modal, Select, Textarea } from './ui/primitives.tsx';

function addDaysToIso(isoDate: string, days: number): string {
  const base = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(base)) return isoDate;
  return new Date(base + days * 86_400_000).toISOString().slice(0, 10);
}

const LINE_ENTER_MS = 280;
const LINE_EXIT_MS = 240;

let lineItemKeySeq = 0;
function nextLineKey(): string {
  lineItemKeySeq += 1;
  return `inv-line-${lineItemKeySeq}`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

type EditableLine = {
  _key: string;
  itemId: number | null;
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
};

export const InvoiceEditorView: React.FC<{
  workspace: WorkspaceData;
  invoiceId?: number;
  cloneFrom?: InvoiceRecord;
  onNavigate: (view: NavView, id?: number) => void;
  onRefresh: () => void;
}> = ({ workspace, invoiceId, cloneFrom, onNavigate, onRefresh }) => {
  const existing = invoiceId ? workspace.invoices.find((i) => i.id === invoiceId) : undefined;
  const seedSource = existing ?? cloneFrom;
  const isLocked = Boolean(existing?.isFinalized);

  const customers = workspace.parties.filter((p) => p.kind !== 'vendor');
  const defaultCustomer = customers[0];
  const today = new Date().toISOString().slice(0, 10);
  const defaultDue = addDaysToIso(today, defaultCustomer?.paymentTermsDays || 15);

  const [partyId, setPartyId] = useState<number>(seedSource?.partyId ?? defaultCustomer?.id ?? 0);
  const [branchId, setBranchId] = useState<number>(
    seedSource?.branchId ?? workspace.branches[0]?.id ?? 0,
  );
  const [issueDate, setIssueDate] = useState(existing ? existing.issueDate : today);
  const [dueDate, setDueDate] = useState(existing ? existing.dueDate : defaultDue);
  const [currency, setCurrency] = useState(seedSource?.currency ?? 'INR');
  const [exchangeRate, setExchangeRate] = useState(seedSource?.exchangeRate ?? 1);
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(
    seedSource?.placeOfSupplyCode ?? defaultCustomer?.stateCode ?? workspace.organization.stateCode,
  );
  const [supplyType, setSupplyType] = useState<SupplyType>(
    (seedSource?.supplyType as SupplyType) ?? 'regular',
  );
  const [pricingMode, setPricingMode] = useState<'exclusive' | 'inclusive'>(
    seedSource?.pricingMode ?? 'exclusive',
  );
  const [isRcm, setIsRcm] = useState(seedSource?.isRcm ?? false);
  const [billDiscountType, setBillDiscountType] = useState<'percent' | 'amount'>(
    seedSource?.billDiscountType ?? 'percent',
  );
  const [billDiscountValue, setBillDiscountValue] = useState(seedSource?.billDiscountValue ?? 0);
  const [shippingCharges, setShippingCharges] = useState(seedSource?.shippingCharges ?? 0);
  const [adjustment, setAdjustment] = useState(seedSource?.adjustment ?? 0);
  const [tdsRate, setTdsRate] = useState(seedSource?.tdsRate ?? 0);
  const [tcsRate, setTcsRate] = useState(seedSource?.tcsRate ?? 0);
  const [templateId, setTemplateId] = useState(
    seedSource?.templateId ?? workspace.organization.invoiceTemplate ?? 'indigo-executive',
  );
  const [notes, setNotes] = useState(seedSource?.notes ?? workspace.organization.defaultNotes);
  const [terms, setTerms] = useState(seedSource?.terms ?? workspace.organization.defaultTerms);
  const [customFields, setCustomFields] = useState<Array<{ label: string; value: string }>>(
    seedSource?.customFields ?? [],
  );

  const [lines, setLines] = useState<EditableLine[]>(() =>
    seedSource?.items?.length
      ? seedSource.items.map((l) => ({
          _key: nextLineKey(),
          itemId: l.itemId ?? null,
          name: l.name,
          description: l.description ?? '',
          hsnSac: l.hsnSac,
          quantity: l.quantity,
          unit: l.unit || 'PCS',
          unitPrice: l.unitPrice,
          discountType: (l.discountType as 'percent' | 'amount') || 'percent',
          discountValue: l.discountValue || 0,
          gstRate: l.gstRate,
          cessRate: l.cessRate || 0,
          taxTreatment:
            (l.taxTreatment as 'taxable' | 'nil_rated' | 'exempt' | 'non_gst') || 'taxable',
        }))
      : [
          {
            _key: nextLineKey(),
            itemId: workspace.items[0]?.id ?? null,
            name: workspace.items[0]?.name ?? 'Consulting Service',
            description: '',
            hsnSac: workspace.items[0]?.hsnSac ?? '998314',
            quantity: 1,
            unit: workspace.items[0]?.unit ?? 'PCS',
            unitPrice: workspace.items[0]?.salePrice ?? 10000,
            discountType: 'percent' as const,
            discountValue: 0,
            gstRate: workspace.items[0]?.gstRate ?? 18,
            cessRate: 0,
            taxTreatment: 'taxable' as const,
          },
        ],
  );

  // Progressive disclosure toggles — keep the default create screen calm & minimal
  const hasNonDefaultExtras = Boolean(
    (seedSource?.billDiscountValue ?? 0) > 0 ||
      (seedSource?.shippingCharges ?? 0) > 0 ||
      (seedSource?.tdsRate ?? 0) > 0 ||
      (seedSource?.tcsRate ?? 0) > 0 ||
      (seedSource?.adjustment ?? 0) !== 0 ||
      (seedSource?.isRcm ?? false) ||
      (seedSource?.supplyType && seedSource.supplyType !== 'regular') ||
      (seedSource?.currency && seedSource.currency !== 'INR') ||
      (seedSource?.customFields?.length ?? 0) > 0,
  );
  const [showAdvanced, setShowAdvanced] = useState(hasNonDefaultExtras);
  const [showNotes, setShowNotes] = useState(Boolean(existing?.notes || existing?.terms));
  const [expandedRows, setExpandedRows] = useState<Record<string, boolean>>({});
  const [enteringKeys, setEnteringKeys] = useState<Record<string, boolean>>({});
  const [revealingKeys, setRevealingKeys] = useState<Record<string, boolean>>({});
  const [exitingKeys, setExitingKeys] = useState<Record<string, boolean>>({});
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');

  const animTimersRef = useRef<Map<string, number>>(new Map());
  const animRafsRef = useRef<Map<string, number>>(new Map());
  const lastLineTotalsRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = animTimersRef.current;
    const rafs = animRafsRef.current;
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      timers.clear();
      rafs.forEach((id) => window.cancelAnimationFrame(id));
      rafs.clear();
    };
  }, []);

  const [saving, setSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [ewbModalOpen, setEwbModalOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [accentColor, setAccentColor] = useState(
    workspace.organization.brandColor || '#1a56db',
  );
  const [copyLabel, setCopyLabel] = useState<CopyLabelId>('original');
  const savedInvoiceStyle = useInvoiceStyle(workspace.organization.id);
  const [invoiceStyle, setInvoiceStyle] = useState<InvoiceStyle>(savedInvoiceStyle);
  useEffect(() => {
    setInvoiceStyle(savedInvoiceStyle);
  }, [savedInvoiceStyle]);

  const [paperSize, setPaperSize] = useState<PaperSize>(() =>
    (seedSource?.templateId ?? workspace.organization.invoiceTemplate) === 'thermal-80mm'
      ? savedInvoiceStyle.thermalWidth === '58mm'
        ? 'thermal58'
        : 'thermal80'
      : (seedSource?.templateId ?? workspace.organization.invoiceTemplate) === 'compact-retail'
        ? 'a5'
        : 'a4',
  );
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [quickCustomer, setQuickCustomer] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    gstin: '',
    stateCode: workspace.organization.stateCode || '29',
  });
  const [quickItemLineKey, setQuickItemLineKey] = useState<string | null>(null);
  const [creatingItem, setCreatingItem] = useState(false);
  const [quickItem, setQuickItem] = useState({
    type: 'goods' as 'goods' | 'service',
    name: '',
    hsnSac: '9983',
    unit: 'PCS',
    salePrice: 0,
    gstRate: 18,
  });

  const customerOptions = useMemo(
    () =>
      customers.map((c) => ({
        id: c.id,
        label: c.companyName || c.name,
        sublabel: [c.gstin || 'Consumer (B2C)', c.phone || '', c.email || ''].filter(Boolean).join(' · '),
        keywords: `${c.name} ${c.companyName} ${c.gstin} ${c.phone} ${c.email} ${c.stateCode}`,
      })),
    [customers],
  );

  const catalogOptions = useMemo(
    () =>
      workspace.items.map((it) => ({
        id: it.id,
        label: it.name,
        sublabel: [`HSN ${it.hsnSac}`, `${it.gstRate}% GST`, it.sku ? `SKU ${it.sku}` : '', it.barcode || '']
          .filter(Boolean)
          .join(' · '),
        keywords: `${it.name} ${it.hsnSac} ${it.sku} ${it.barcode}`,
        rightText: formatINR(it.salePrice, currency),
      })),
    [workspace.items, currency],
  );

  const selectedParty = customers.find((c) => c.id === partyId);
  const activeBranch = workspace.branches.find((b) => b.id === branchId);
  const posState = getStateByCode(placeOfSupplyCode);
  const quickGstinCheck = quickCustomer.gstin.trim() ? validateGSTIN(quickCustomer.gstin) : null;
  const activeEwb =
    existing?.eWayBill?.ewbNo && existing.eWayBill.status !== 'cancelled' ? existing.eWayBill : null;
  const autoEwbRoute = calculatePinDistanceKm({
    fromPincode:
      workspace.organization.pincode ||
      extractIndianPincode(workspace.organization.address) ||
      getDefaultPincodeForState(workspace.organization.stateCode),
    toPincode:
      extractIndianPincode(selectedParty?.shippingAddress) ||
      extractIndianPincode(selectedParty?.billingAddress) ||
      getDefaultPincodeForState(placeOfSupplyCode || selectedParty?.stateCode),
    fromStateCode: workspace.organization.stateCode,
    toStateCode: placeOfSupplyCode || selectedParty?.stateCode,
  });

  const handleCustomerChange = (newId: number) => {
    setPartyId(newId);
    const p = customers.find((c) => c.id === newId);
    if (p) {
      setPlaceOfSupplyCode(p.stateCode || workspace.organization.stateCode);
      if (!existing && p.paymentTermsDays >= 0) {
        setDueDate(addDaysToIso(issueDate, p.paymentTermsDays));
      }
      if (p.gstTreatment === 'sez') setSupplyType('sez_with_lut');
      else if (p.gstTreatment === 'export') setSupplyType('export_with_lut');
      else setSupplyType('regular');
    }
  };

  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustomer.name.trim()) {
      toast.error('Enter customer contact or business name');
      return;
    }
    if (quickCustomer.gstin.trim() && !quickGstinCheck?.valid) {
      toast.error(quickGstinCheck?.error || 'Invalid GSTIN');
      return;
    }
    setCreatingCustomer(true);
    try {
      const resp = await authFetch('/api/parties', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          kind: 'customer',
          name: quickCustomer.name.trim(),
          companyName: quickCustomer.companyName.trim(),
          phone: quickCustomer.phone.trim(),
          email: quickCustomer.email.trim(),
          gstin: quickCustomer.gstin.trim().toUpperCase(),
          stateCode: quickGstinCheck?.stateCode || quickCustomer.stateCode,
          gstTreatment: quickCustomer.gstin.trim() ? 'regular' : 'unregistered',
          paymentTermsDays: 15,
        }),
      });
      const created = (await resp.json()) as Party & { error?: string };
      if (!resp.ok) throw new Error(created.error || 'Could not add customer');
      toast.success(`Added ${created.companyName || created.name}`);
      setPartyId(created.id);
      setPlaceOfSupplyCode(created.stateCode || workspace.organization.stateCode);
      setNewCustomerOpen(false);
      setQuickCustomer({
        name: '',
        companyName: '',
        phone: '',
        email: '',
        gstin: '',
        stateCode: workspace.organization.stateCode || '29',
      });
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add customer');
    } finally {
      setCreatingCustomer(false);
    }
  };

  const handleCreateQuickItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickItem.name.trim()) {
      toast.error('Enter an item or service name');
      return;
    }
    setCreatingItem(true);
    try {
      const resp = await authFetch('/api/items', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({
          type: quickItem.type,
          name: quickItem.name.trim(),
          hsnSac: quickItem.hsnSac.trim() || (quickItem.type === 'service' ? '9983' : '8483'),
          unit: quickItem.unit.trim() || 'PCS',
          salePrice: Number(quickItem.salePrice) || 0,
          gstRate: Number(quickItem.gstRate),
          trackInventory: quickItem.type === 'goods',
          stockQty: 0,
        }),
      });
      const created = (await resp.json()) as CatalogItem & { error?: string };
      if (!resp.ok) throw new Error(created.error || 'Could not add item');
      toast.success(`Added "${created.name}" to catalog`);
      if (quickItemLineKey !== null) {
        setLines((prev) =>
          prev.map((row) =>
            row._key === quickItemLineKey
              ? {
                  ...row,
                  itemId: created.id,
                  name: created.name,
                  hsnSac: created.hsnSac,
                  unit: created.unit,
                  unitPrice: created.salePrice,
                  gstRate: created.gstRate,
                  cessRate: created.cessRate || 0,
                  taxTreatment: created.taxTreatment || 'taxable',
                }
              : row,
          ),
        );
      }
      setQuickItemLineKey(null);
      setQuickItem({ type: 'goods', name: '', hsnSac: '9983', unit: 'PCS', salePrice: 0, gstRate: 18 });
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to add item');
    } finally {
      setCreatingItem(false);
    }
  };

  const updateLine = (lineKey: string, patch: Partial<Omit<EditableLine, '_key'>>) => {
    setLines((prev) => prev.map((row) => (row._key === lineKey ? { ...row, ...patch } : row)));
  };

  const handleCatalogPick = (lineKey: string, catalogId: number) => {
    if (!catalogId) return;
    const it = workspace.items.find((i) => i.id === catalogId);
    if (!it) return;
    updateLine(lineKey, {
      itemId: it.id,
      name: it.name,
      hsnSac: it.hsnSac,
      unit: it.unit,
      unitPrice: it.salePrice,
      gstRate: it.gstRate,
      cessRate: it.cessRate,
      taxTreatment: it.taxTreatment,
    });
  };

  const triggerLineEnter = (lineKey: string) => {
    if (prefersReducedMotion()) return;
    setEnteringKeys((prev) => ({ ...prev, [lineKey]: true }));
    setRevealingKeys((prev) => ({ ...prev, [lineKey]: true }));

    const raf1 = window.requestAnimationFrame(() => {
      const raf2 = window.requestAnimationFrame(() => {
        animRafsRef.current.delete(`${lineKey}:2`);
        setEnteringKeys((prev) => {
          if (!prev[lineKey]) return prev;
          const next = { ...prev };
          delete next[lineKey];
          return next;
        });
      });
      animRafsRef.current.delete(`${lineKey}:1`);
      animRafsRef.current.set(`${lineKey}:2`, raf2);
    });
    animRafsRef.current.set(`${lineKey}:1`, raf1);

    const existingTimer = animTimersRef.current.get(`${lineKey}:enter`);
    if (existingTimer) window.clearTimeout(existingTimer);
    const timerId = window.setTimeout(() => {
      animTimersRef.current.delete(`${lineKey}:enter`);
      setRevealingKeys((prev) => {
        if (!prev[lineKey]) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
    }, LINE_ENTER_MS + 40);
    animTimersRef.current.set(`${lineKey}:enter`, timerId);
  };

  const addLineRow = () => {
    const newKey = nextLineKey();
    const newLine: EditableLine = {
      _key: newKey,
      itemId: null,
      name: '',
      description: '',
      hsnSac: '9983',
      quantity: 1,
      unit: 'PCS',
      unitPrice: 0,
      discountType: 'percent',
      discountValue: 0,
      gstRate: 18,
      cessRate: 0,
      taxTreatment: 'taxable',
    };
    setLines((prev) => [...prev, newLine]);
    triggerLineEnter(newKey);
  };

  const duplicateLineRow = (sourceKey: string) => {
    if (exitingKeys[sourceKey]) return;
    const sourceIdx = lines.findIndex((l) => l._key === sourceKey);
    if (sourceIdx < 0) return;
    const source = lines[sourceIdx];
    const newKey = nextLineKey();
    const clone: EditableLine = { ...source, _key: newKey };
    setLines((prev) => {
      const idx = prev.findIndex((l) => l._key === sourceKey);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx + 1), clone, ...prev.slice(idx + 1)];
    });
    if (expandedRows[sourceKey]) {
      setExpandedRows((prev) => ({ ...prev, [newKey]: true }));
    }
    triggerLineEnter(newKey);
  };

  const removeLineRow = (lineKey: string) => {
    if (exitingKeys[lineKey]) return;
    const remainingCount = lines.filter((l) => !exitingKeys[l._key]).length;
    if (remainingCount <= 1) return;

    const finalizeRemoval = () => {
      animTimersRef.current.delete(`${lineKey}:exit`);
      animTimersRef.current.delete(`${lineKey}:enter`);
      const r1 = animRafsRef.current.get(`${lineKey}:1`);
      const r2 = animRafsRef.current.get(`${lineKey}:2`);
      if (r1) window.cancelAnimationFrame(r1);
      if (r2) window.cancelAnimationFrame(r2);
      animRafsRef.current.delete(`${lineKey}:1`);
      animRafsRef.current.delete(`${lineKey}:2`);

      lastLineTotalsRef.current.delete(lineKey);
      setLines((prev) => prev.filter((l) => l._key !== lineKey));
      setExitingKeys((prev) => {
        if (!prev[lineKey]) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setEnteringKeys((prev) => {
        if (!prev[lineKey]) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setRevealingKeys((prev) => {
        if (!prev[lineKey]) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setExpandedRows((prev) => {
        if (!(lineKey in prev)) return prev;
        const next = { ...prev };
        delete next[lineKey];
        return next;
      });
      setQuickItemLineKey((prev) => (prev === lineKey ? null : prev));
    };

    if (prefersReducedMotion()) {
      finalizeRemoval();
      return;
    }

    setExitingKeys((prev) => ({ ...prev, [lineKey]: true }));
    const timerId = window.setTimeout(finalizeRemoval, LINE_EXIT_MS + 15);
    animTimersRef.current.set(`${lineKey}:exit`, timerId);
  };

  const activeLines = useMemo(
    () => lines.filter((l) => !exitingKeys[l._key]),
    [lines, exitingKeys],
  );
  const apiItems = useMemo(
    () => activeLines.map(({ _key: _omit, ...rest }) => rest),
    [activeLines],
  );

  const calc = calculateInvoiceTotals({
    supplierStateCode: activeBranch?.stateCode || workspace.organization.stateCode,
    placeOfSupplyCode,
    supplyType,
    isComposition: workspace.organization.isComposition,
    pricingMode,
    isRcm,
    billDiscountType,
    billDiscountValue,
    shippingCharges,
    adjustment,
    tdsRate,
    tcsRate,
    items: apiItems,
  });

  const lineTotalByKey = new Map<string, number>();
  activeLines.forEach((line, i) => {
    const total = calc.items[i]?.lineTotal ?? 0;
    lineTotalByKey.set(line._key, total);
    lastLineTotalsRef.current.set(line._key, total);
  });

  const handleSubmit = async (finalize: boolean) => {
    if (!partyId) {
      toast.error('Please select or add a customer');
      return;
    }
    if (activeLines.length === 0 || activeLines.every((l) => !l.name.trim())) {
      toast.error('Enter at least one item name');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        partyId,
        branchId: branchId || null,
        finalize,
        issueDate,
        dueDate,
        currency,
        exchangeRate,
        placeOfSupplyCode,
        supplyType,
        pricingMode,
        isRcm,
        billDiscountType,
        billDiscountValue,
        shippingCharges,
        adjustment,
        tdsRate,
        tcsRate,
        templateId,
        notes,
        terms,
        customFields,
        items: apiItems,
      };
      const url = existing ? `/api/invoices/${existing.id}` : '/api/invoices';
      const method = existing ? 'PUT' : 'POST';
      const resp = await authFetch(url, {
        method,
        orgId: workspace.organization.id,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const d = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Failed to save invoice');
      }
      const saved = (await resp.json()) as InvoiceRecord;
      toast.success(
        finalize ? `Invoice ${saved.invoiceNumber} issued!` : `Draft ${saved.invoiceNumber} saved`,
      );
      onRefresh();
      onNavigate('invoice-editor', saved.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateIrn = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/e-invoice`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || 'Failed to generate IRN');
      return;
    }
    toast.success('IRP e-Invoice IRN & Signed QR generated');
    onRefresh();
  };

  const handleCancelIrn = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/e-invoice/cancel`, {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ reason: 'Data correction' }),
    });
    if (!resp.ok) {
      const d = (await resp.json().catch(() => ({}))) as { error?: string };
      toast.error(d.error || 'IRN cancellation failed');
      return;
    }
    toast.success('e-Invoice IRN cancelled');
    onRefresh();
  };

  const handleVoid = async () => {
    if (!existing) return;
    const resp = await authFetch(`/api/invoices/${existing.id}/void`, {
      method: 'POST',
      orgId: workspace.organization.id,
    });
    if (!resp.ok) {
      toast.error('Failed to void invoice');
      return;
    }
    toast.success('Invoice voided');
    onRefresh();
  };

  const buildPreviewDoc = () => ({
    invoiceNumber: existing?.invoiceNumber || 'DRAFT',
    issueDate,
    dueDate,
    currency,
    placeOfSupplyCode,
    supplyType,
    pricingMode,
    isRcm,
    isComposition: workspace.organization.isComposition,
    billDiscountType,
    billDiscountValue,
    shippingCharges,
    shippingGstRate: 18,
    adjustment,
    tdsRate,
    tcsRate,
    notes,
    terms,
    templateId,
    balanceDue: existing?.balanceDue,
    customFields,
    eInvoice: existing?.eInvoice,
    eWayBill: existing?.eWayBill,
    items: apiItems,
  });

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      const filename = await downloadInvoicePdf(
        workspace.organization,
        selectedParty,
        buildPreviewDoc(),
        {
          paperSize,
          accentColor,
          copyLabel,
          invoiceStyle,
        },
      );
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not generate PDF');
    } finally {
      setDownloadingPdf(false);
    }
  };

  // Keyboard shortcuts for fast billing
  const shortcutHandlersRef = useRef({
    saveDraft: () => handleSubmit(false),
    issue: () => handleSubmit(true),
    addLine: addLineRow,
    downloadPdf: handleDownloadPdf,
    isLocked,
    saving,
  });
  shortcutHandlersRef.current = {
    saveDraft: () => handleSubmit(false),
    issue: () => handleSubmit(true),
    addLine: addLineRow,
    downloadPdf: handleDownloadPdf,
    isLocked,
    saving,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const h = shortcutHandlersRef.current;
      if (mod && e.key.toLowerCase() === 's') {
        if (!h.isLocked && !h.saving) {
          e.preventDefault();
          void h.saveDraft();
        }
      } else if (mod && e.key === 'Enter') {
        if (!h.isLocked && !h.saving) {
          e.preventDefault();
          void h.issue();
        }
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        void h.downloadPdf();
      } else if (e.altKey && e.key.toLowerCase() === 'a') {
        if (!h.isLocked) {
          e.preventDefault();
          h.addLine();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const taxSummaryLabel =
    calc.taxMode === 'igst'
      ? 'IGST (Inter-state)'
      : calc.taxMode === 'cgst_sgst'
        ? 'CGST + SGST (Intra-state)'
        : calc.taxMode.replace('_', ' ').toUpperCase();

  const activeTemplateName =
    INVOICE_TEMPLATES.find((t) => t.id === templateId)?.name || 'Modern Blue Showcase';

  return (
    <div className="space-y-4">
      {/* Clean Sticky Action Header */}
      <div className="sticky top-0 z-20 -mx-1 rounded-xl border border-slate-200/80 bg-white/95 px-4 py-3 backdrop-blur-md shadow-xs dark:border-slate-800 dark:bg-slate-900/95 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="ghost" size="sm" onClick={() => onNavigate('invoices')}>
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Invoices</span>
            </Button>
            <div className="h-5 w-px bg-slate-200 dark:bg-slate-800" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-base font-bold text-slate-900 dark:text-white">
                  {existing ? existing.invoiceNumber : 'Create Invoice'}
                </h1>
                {isLocked && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    <Lock className="h-3 w-3" />
                    <span>Issued</span>
                  </span>
                )}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Total{' '}
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatINR(calc.grandTotal, currency)}
                </span>{' '}
                · {taxSummaryLabel}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile Edit / Preview Switcher */}
            <div className="flex xl:hidden items-center rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMobilePane('edit')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  mobilePane === 'edit'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                <PencilLine className="h-3 w-3" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('preview')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  mobilePane === 'preview'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
            </div>

            <Button
              size="sm"
              variant="outline"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              title="Download vector PDF (Ctrl/Cmd + Shift + P)"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{downloadingPdf ? 'PDF...' : 'Download PDF'}</span>
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()} title="Browser Print">
              <Printer className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Print</span>
            </Button>

            {existing && (
              <>
                <Button size="sm" variant="outline" onClick={() => setShareOpen(true)}>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </Button>
                {existing.isFinalized &&
                  workspace.organization.eInvoiceEnabled &&
                  !existing.eInvoice?.irn && (
                    <Button size="sm" variant="outline" onClick={handleGenerateIrn}>
                      <FileCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>IRN</span>
                    </Button>
                  )}
                {existing.eInvoice?.status === 'generated' && (
                  <Button size="sm" variant="outline" onClick={handleCancelIrn}>
                    <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    <span>Cancel IRN</span>
                  </Button>
                )}
                {existing.isFinalized && existing.status !== 'void' && (
                  <Button
                    size="sm"
                    variant={activeEwb ? 'outline' : 'primary'}
                    onClick={() => setEwbModalOpen(true)}
                  >
                    <Truck className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">
                      {activeEwb ? `EWB ${activeEwb.ewbNo}` : 'NIC E-Way Bill'}
                    </span>
                  </Button>
                )}
                {existing.status !== 'void' && (
                  <Button size="sm" variant="danger" onClick={handleVoid}>
                    Void
                  </Button>
                )}
              </>
            )}

            {!isLocked && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => handleSubmit(false)}
                >
                  Save Draft
                </Button>
                <Button size="sm" disabled={saving} onClick={() => handleSubmit(true)}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{saving ? 'Saving...' : 'Issue Invoice'}</span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Finalized Invoice: One-Click NIC E-Way Bill Banner */}
      {existing?.isFinalized && existing.status !== 'void' && (
        <div
          className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 no-print ${
            activeEwb
              ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/25'
              : 'border-indigo-200 bg-indigo-50/60 dark:border-indigo-900/60 dark:bg-indigo-950/25'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                activeEwb
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300'
                  : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300'
              }`}
            >
              <Truck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              {activeEwb ? (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                      NIC E-Way Bill Active:
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {activeEwb.ewbNo}
                    </span>
                    <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                      Valid upto {activeEwb.validUpto}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    {activeEwb.distanceSource || `${activeEwb.fromPincode} → ${activeEwb.toPincode}`} ·{' '}
                    <span className="font-mono font-semibold">{activeEwb.distanceKm} km</span> · Veh{' '}
                    <span className="font-mono">{activeEwb.vehicleNo}</span> ({activeEwb.transporterName})
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    NIC E-Way Bill Ready · Auto-Distance {autoEwbRoute.distanceKm} km
                    {existing.grandTotal >= 50000 && ' (Mandatory ≥ ₹50,000)'}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    Route: {autoEwbRoute.fromLabel} → {autoEwbRoute.toLabel} · Est. validity{' '}
                    {autoEwbRoute.validDays} day(s) per Rule 138
                  </div>
                </>
              )}
            </div>
          </div>

          <Button
            size="sm"
            variant={activeEwb ? 'outline' : 'primary'}
            onClick={() => setEwbModalOpen(true)}
            className="shrink-0"
          >
            <Truck className="h-3.5 w-3.5" />
            <span>{activeEwb ? 'View / Manage E-Way Bill' : 'Generate NIC E-Way Bill'}</span>
          </Button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT: Simplified Guided Form */}
        <div
          className={`xl:col-span-6 space-y-4 no-print ${
            mobilePane === 'preview' ? 'hidden xl:block' : 'block'
          }`}
        >
          <fieldset disabled={isLocked} className="space-y-4 disabled:opacity-80">
            {/* Step 1: Customer & Dates */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    1
                  </span>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Customer &amp; Dates
                  </h2>
                </div>
                {!isLocked && (
                  <button
                    type="button"
                    onClick={() => setNewCustomerOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>New Customer</span>
                  </button>
                )}
              </div>

              <div>
                <SearchableCombobox
                  options={customerOptions}
                  value={partyId || null}
                  placeholder="Search customer by name, GSTIN, or phone..."
                  searchPlaceholder="Type name, company, GSTIN, or phone..."
                  emptyText="No matching customers."
                  disabled={isLocked}
                  onSelect={(id) => handleCustomerChange(id)}
                  onQuickAdd={!isLocked ? () => setNewCustomerOpen(true) : undefined}
                  quickAddLabel="Quick Add New Customer"
                />
                {selectedParty && (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Place of supply:{' '}
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {posState ? `${posState.code} – ${posState.name}` : placeOfSupplyCode}
                    </span>
                    {' · '}Tax:{' '}
                    <span className="font-medium text-indigo-600 dark:text-indigo-400">
                      {taxSummaryLabel}
                    </span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Invoice Date
                  </label>
                  <Input
                    type="date"
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="mt-1 h-9"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Due Date
                    </label>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {[
                        { label: 'Today', days: 0 },
                        { label: '7d', days: 7 },
                        { label: '15d', days: 15 },
                        { label: '30d', days: 30 },
                      ].map((t) => {
                        const target = addDaysToIso(issueDate, t.days);
                        const active = dueDate === target;
                        return (
                          <button
                            key={t.label}
                            type="button"
                            onClick={() => setDueDate(target)}
                            className={`cursor-pointer font-medium transition-colors ${
                              active
                                ? 'text-indigo-600 dark:text-indigo-400 underline'
                                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <Input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="mt-1 h-9"
                  />
                </div>
              </div>
            </Card>

            {/* Step 2: Clean Items & Services */}
            <Card className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                    2
                  </span>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Items &amp; Services
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPricingMode(pricingMode === 'exclusive' ? 'inclusive' : 'exclusive')
                  }
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Prices {pricingMode === 'exclusive' ? 'exclude' : 'include'} GST
                </button>
              </div>

              <div className="-mb-3">
                {lines.map((line) => {
                  const isExpanded = Boolean(expandedRows[line._key]);
                  const isEntering = Boolean(enteringKeys[line._key]);
                  const isRevealing = Boolean(revealingKeys[line._key]);
                  const isExiting = Boolean(exitingKeys[line._key]);
                  const isCollapsed = isEntering || isExiting;
                  const isAnimating = isEntering || isRevealing || isExiting;
                  const hasExtras = line.discountValue > 0 || line.cessRate > 0;
                  const displayTotal =
                    lineTotalByKey.get(line._key) ??
                    lastLineTotalsRef.current.get(line._key) ??
                    0;
                  const disableDelete = activeLines.length <= 1 || isExiting;

                  return (
                    <div
                      key={line._key}
                      data-state={isExiting ? 'exiting' : isEntering ? 'entering' : 'open'}
                      aria-hidden={isExiting || undefined}
                      className={`grid transition-[grid-template-rows,opacity,translate,scale] ${
                        isExiting
                          ? 'duration-[240ms] ease-[cubic-bezier(0.4,0,1,1)]'
                          : 'duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
                      } motion-reduce:transition-none origin-top ${
                        isAnimating ? 'will-change-[grid-template-rows,opacity,translate,scale]' : ''
                      } ${
                        isCollapsed
                          ? 'grid-rows-[0fr] opacity-0 -translate-y-2 scale-[0.985]'
                          : 'grid-rows-[1fr] opacity-100 translate-y-0 scale-100'
                      } ${isExiting ? 'pointer-events-none' : ''}`}
                    >
                      <div className={`min-h-0 ${isAnimating ? 'overflow-hidden' : 'overflow-visible'}`}>
                        <div className="pb-3">
                          <div
                            className={`rounded-xl border p-3.5 space-y-3 transition-[border-color,background-color,box-shadow] duration-300 motion-reduce:transition-none ${
                              isRevealing && !isExiting
                                ? 'border-indigo-300 bg-indigo-50/35 ring-1 ring-indigo-500/15 dark:border-indigo-500/50 dark:bg-indigo-950/25'
                                : 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-900/40'
                            }`}
                          >
                            {/* Row Top: Name + Catalog Picker + Actions */}
                            <div className="flex items-start gap-2">
                              <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-2">
                                <div className="sm:col-span-7">
                                  <Input
                                    placeholder="Item or service description"
                                    value={line.name}
                                    disabled={isExiting}
                                    onChange={(e) => updateLine(line._key, { name: e.target.value })}
                                    className="h-9 bg-white text-sm font-medium dark:bg-slate-950"
                                  />
                                </div>
                                <div className="sm:col-span-5">
                                  <SearchableCombobox
                                    compact
                                    options={catalogOptions}
                                    value={line.itemId ?? null}
                                    placeholder="Search catalog / HSN..."
                                    searchPlaceholder="Search item, HSN, SKU..."
                                    emptyText="No catalog items yet."
                                    disabled={isLocked || isExiting}
                                    onSelect={(id) => handleCatalogPick(line._key, id)}
                                    onQuickAdd={
                                      !isLocked && !isExiting
                                        ? () => setQuickItemLineKey(line._key)
                                        : undefined
                                    }
                                    quickAddLabel="Add New Item to Catalog"
                                  />
                                </div>
                              </div>
                              <div className="flex items-center gap-0.5 pt-1">
                                <button
                                  type="button"
                                  disabled={isExiting}
                                  onClick={() => duplicateLineRow(line._key)}
                                  className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-30 cursor-pointer dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                  title="Duplicate item"
                                  aria-label="Duplicate item"
                                >
                                  <Copy className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={disableDelete}
                                  onClick={() => removeLineRow(line._key)}
                                  className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-30 disabled:pointer-events-none cursor-pointer dark:hover:bg-red-950/40"
                                  title="Remove item"
                                  aria-label="Remove item"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Row Main: Qty · Rate · GST · Line Total */}
                            <div className="grid grid-cols-12 gap-2.5 items-end">
                              <div className="col-span-3 sm:col-span-2">
                                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Qty
                                </label>
                                <Input
                                  type="number"
                                  min={0.01}
                                  step="any"
                                  disabled={isExiting}
                                  value={line.quantity}
                                  onChange={(e) =>
                                    updateLine(line._key, { quantity: Number(e.target.value) })
                                  }
                                  className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                                />
                              </div>
                              <div className="col-span-4 sm:col-span-4">
                                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Rate ({currency})
                                </label>
                                <Input
                                  type="number"
                                  min={0}
                                  step="any"
                                  disabled={isExiting}
                                  value={line.unitPrice}
                                  onChange={(e) =>
                                    updateLine(line._key, { unitPrice: Number(e.target.value) })
                                  }
                                  className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                                />
                              </div>
                              <div className="col-span-5 sm:col-span-3">
                                <label className="text-[11px] text-slate-500 dark:text-slate-400">
                                  GST
                                </label>
                                <Select
                                  disabled={isExiting}
                                  value={line.gstRate}
                                  onChange={(e) =>
                                    updateLine(line._key, { gstRate: Number(e.target.value) })
                                  }
                                  className="mt-0.5 h-9 bg-white font-mono text-xs dark:bg-slate-950"
                                >
                                  {GST_SLABS.map((s) => (
                                    <option key={s} value={s}>
                                      {s}%
                                    </option>
                                  ))}
                                </Select>
                              </div>
                              <div className="col-span-12 sm:col-span-3 text-right pb-1.5">
                                <div className="text-[10px] text-slate-400">Amount</div>
                                <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                                  {formatINR(displayTotal, currency)}
                                </div>
                              </div>
                            </div>

                            {/* Subtle expandable HSN / Discount / Cess */}
                            <div>
                              <div className="flex items-center justify-between pt-0.5">
                                <button
                                  type="button"
                                  disabled={isExiting}
                                  aria-expanded={isExpanded}
                                  onClick={() =>
                                    setExpandedRows((prev) => ({
                                      ...prev,
                                      [line._key]: !prev[line._key],
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 transition-colors hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-400 cursor-pointer"
                                >
                                  <ChevronDown
                                    className={`h-3 w-3 transition-transform duration-200 motion-reduce:transition-none ${
                                      isExpanded ? 'rotate-180' : 'rotate-0'
                                    }`}
                                  />
                                  <span>
                                    {isExpanded
                                      ? 'Hide HSN / Discount'
                                      : `HSN ${line.hsnSac || '—'}${hasExtras ? ` · Disc ${line.discountValue}%${line.cessRate ? ` · Cess ${line.cessRate}%` : ''}` : ' · Add Discount / HSN'}`}
                                  </span>
                                </button>
                              </div>

                              <div
                                aria-hidden={!isExpanded}
                                className={`grid transition-[grid-template-rows,opacity,translate] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                                  isExpanded
                                    ? 'grid-rows-[1fr] opacity-100 translate-y-0'
                                    : 'grid-rows-[0fr] opacity-0 -translate-y-1 pointer-events-none'
                                }`}
                              >
                                <div className="min-h-0 overflow-hidden">
                                  <div className="mt-2.5 grid grid-cols-3 gap-2.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-800">
                                    <div>
                                      <label className="text-[10px] text-slate-500">HSN / SAC</label>
                                      <Input
                                        disabled={!isExpanded || isExiting}
                                        value={line.hsnSac}
                                        onChange={(e) =>
                                          updateLine(line._key, { hsnSac: e.target.value })
                                        }
                                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-slate-500">
                                        Discount (%)
                                      </label>
                                      <Input
                                        type="number"
                                        min={0}
                                        disabled={!isExpanded || isExiting}
                                        value={line.discountValue}
                                        onChange={(e) =>
                                          updateLine(line._key, {
                                            discountValue: Number(e.target.value),
                                          })
                                        }
                                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                                      />
                                    </div>
                                    <div>
                                      <label className="text-[10px] text-slate-500">Cess (%)</label>
                                      <Input
                                        type="number"
                                        min={0}
                                        disabled={!isExpanded || isExiting}
                                        value={line.cessRate}
                                        onChange={(e) =>
                                          updateLine(line._key, {
                                            cessRate: Number(e.target.value),
                                          })
                                        }
                                        className="mt-0.5 h-8 bg-white font-mono text-xs dark:bg-slate-950"
                                      />
                                    </div>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={addLineRow}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 hover:text-indigo-700 cursor-pointer dark:border-slate-700 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:bg-indigo-950/20"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Another Item</span>
                <span className="ml-1 hidden sm:inline text-[10px] font-mono text-slate-400">(Alt+A)</span>
              </button>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Keyboard className="h-3 w-3" />
                  <span className="font-mono">Ctrl+S</span> Draft
                </span>
                <span>
                  <span className="font-mono">Ctrl+Enter</span> Issue
                </span>
                <span>
                  <span className="font-mono">Alt+A</span> Add item
                </span>
                <span>
                  <span className="font-mono">Ctrl+Shift+P</span> PDF
                </span>
              </div>
            </Card>

            {/* Step 3: Live Summary + Collapsible Extras */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-bold text-white">
                  3
                </span>
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Summary &amp; Extras
                </h2>
              </div>

              {/* Clean Live Totals Box */}
              <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-xs dark:bg-slate-900/70">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Taxable Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(calc.taxableSubtotal, currency)}
                  </span>
                </div>
                {calc.cgstTotal > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>CGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.cgstTotal, currency)}
                    </span>
                  </div>
                )}
                {(calc.sgstTotal + calc.utgstTotal) > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>SGST / UTGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.sgstTotal + calc.utgstTotal, currency)}
                    </span>
                  </div>
                )}
                {calc.igstTotal > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>IGST</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.igstTotal, currency)}
                    </span>
                  </div>
                )}
                {calc.shippingCharges > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Shipping</span>
                    <span className="font-mono tabular-nums">
                      {formatINR(calc.shippingCharges, currency)}
                    </span>
                  </div>
                )}
                {calc.tdsAmount > 0 && (
                  <div className="flex justify-between text-amber-700 dark:text-amber-400">
                    <span>TDS ({tdsRate}%)</span>
                    <span className="font-mono tabular-nums">
                      −{formatINR(calc.tdsAmount, currency)}
                    </span>
                  </div>
                )}
                {calc.tcsAmount > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>TCS ({tcsRate}%)</span>
                    <span className="font-mono tabular-nums">
                      +{formatINR(calc.tcsAmount, currency)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                    Grand Total
                  </span>
                  <span className="font-mono text-lg font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
                    {formatINR(calc.grandTotal, currency)}
                  </span>
                </div>
              </div>

              {/* Clean Collapsible Toggles */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => setShowNotes(!showNotes)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400 cursor-pointer"
                >
                  {showNotes ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  <span>{showNotes ? 'Hide Notes & Terms' : 'Add Notes / Terms'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-400 cursor-pointer"
                >
                  {showAdvanced ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  <span>
                    {showAdvanced
                      ? 'Hide Adjustments & Tax Options'
                      : 'Discounts, Shipping, TDS/TCS & GST Options'}
                  </span>
                </button>
              </div>

              {showNotes && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">
                      Note to Customer
                    </label>
                    <Textarea
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Thank you for your business!"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-slate-500 dark:text-slate-400">
                      Terms &amp; Conditions
                    </label>
                    <Textarea
                      value={terms}
                      onChange={(e) => setTerms(e.target.value)}
                      className="mt-1 text-xs"
                    />
                  </div>
                </div>
              )}

              {showAdvanced && (
                <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {/* Discounts, Shipping, TDS/TCS */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] text-slate-500">
                          Bill Disc ({billDiscountType === 'percent' ? '%' : '₹'})
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setBillDiscountType(billDiscountType === 'percent' ? 'amount' : 'percent')
                          }
                          className="text-[10px] text-indigo-600 cursor-pointer"
                        >
                          {billDiscountType === 'percent' ? '₹' : '%'}
                        </button>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        value={billDiscountValue}
                        onChange={(e) => setBillDiscountValue(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Shipping (₹)</label>
                      <Input
                        type="number"
                        min={0}
                        value={shippingCharges}
                        onChange={(e) => setShippingCharges(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">TDS (%)</label>
                      <Input
                        type="number"
                        min={0}
                        value={tdsRate}
                        onChange={(e) => setTdsRate(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">TCS (%)</label>
                      <Input
                        type="number"
                        min={0}
                        value={tcsRate}
                        onChange={(e) => setTcsRate(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-500">Round Off</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={adjustment}
                        onChange={(e) => setAdjustment(Number(e.target.value))}
                        className="mt-1 h-8 text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* Branch / POS / Supply Type / Currency */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-500">Issuing Branch GSTIN</label>
                      <Select
                        value={branchId}
                        onChange={(e) => setBranchId(Number(e.target.value))}
                        className="mt-1 h-9 text-xs"
                      >
                        {workspace.branches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({b.seriesPrefix})
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Place of Supply</label>
                      <Select
                        value={placeOfSupplyCode}
                        onChange={(e) => setPlaceOfSupplyCode(e.target.value)}
                        className="mt-1 h-9 text-xs"
                      >
                        {INDIAN_STATES.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.code} - {s.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Supply Type</label>
                      <Select
                        value={supplyType}
                        onChange={(e) => setSupplyType(e.target.value as SupplyType)}
                        className="mt-1 h-9 text-xs"
                      >
                        <option value="regular">Regular Taxable</option>
                        <option value="sez_with_lut">SEZ with LUT (0%)</option>
                        <option value="sez_without_lut">SEZ without LUT (IGST)</option>
                        <option value="export_with_lut">Export with LUT (0%)</option>
                        <option value="export_without_lut">Export without LUT (IGST)</option>
                        <option value="deemed_export">Deemed Export</option>
                        <option value="composition">Composition (Bill of Supply)</option>
                        <option value="nil_rated">Nil Rated</option>
                        <option value="exempt">Exempt Supply</option>
                        <option value="non_gst">Non-GST Supply</option>
                      </Select>
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-500">Currency</label>
                      <Select
                        value={currency}
                        onChange={(e) => {
                          const c = e.target.value;
                          setCurrency(c);
                          const found = workspace.organization.currenciesConfig?.find(
                            (x) => x.code === c,
                          );
                          setExchangeRate(found?.rateToInr ?? 1);
                        }}
                        className="mt-1 h-9 text-xs"
                      >
                        {(
                          workspace.organization.currenciesConfig ?? [
                            { code: 'INR', symbol: '₹', rateToInr: 1 },
                          ]
                        ).map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} (₹{c.rateToInr})
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        className={CHECKBOX_CLASS}
                        checked={isRcm}
                        onChange={(e) => setIsRcm(e.target.checked)}
                      />
                      <span>Reverse Charge Applicable (RCM)</span>
                    </label>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setCustomFields([...customFields, { label: 'PO Number', value: '' }])
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Custom Field</span>
                    </Button>
                  </div>

                  {customFields.map((cf, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        placeholder="Field Label"
                        value={cf.label}
                        onChange={(e) =>
                          setCustomFields(
                            customFields.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                          )
                        }
                        className="h-8 text-xs"
                      />
                      <Input
                        placeholder="Value"
                        value={cf.value}
                        onChange={(e) =>
                          setCustomFields(
                            customFields.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)),
                          )
                        }
                        className="h-8 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setCustomFields(customFields.filter((_, j) => j !== i))}
                        className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="Remove custom field"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </fieldset>
        </div>

        {/* RIGHT: Sticky Live Preview */}
        <div
          className={`xl:col-span-6 xl:sticky xl:top-20 space-y-3 ${
            mobilePane === 'edit' ? 'hidden xl:block' : 'block'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 no-print">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Live Preview
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setQrModalOpen(true)}
                className="h-8 text-xs"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>UPI QR</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setGalleryOpen(true)}
                className="h-8 text-xs"
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0 border border-black/10"
                  style={{ backgroundColor: accentColor }}
                />
                <LayoutTemplate className="h-3.5 w-3.5" />
                <span className="max-w-[140px] truncate">{activeTemplateName}</span>
                <span className="text-[10px] font-mono text-slate-400">
                  {getFontShortLabel(invoiceStyle)}
                </span>
                <span className="text-[10px] font-mono uppercase text-slate-400">
                  {paperSize === 'thermal80'
                    ? '80mm'
                    : paperSize === 'thermal58'
                      ? '58mm'
                      : paperSize}
                </span>
              </Button>
            </div>
          </div>

          <InvoicePreviewSheet
            org={workspace.organization}
            party={selectedParty}
            accentColor={accentColor}
            copyLabel={copyLabel}
            paperSize={paperSize}
            invoiceStyle={invoiceStyle}
            doc={buildPreviewDoc()}
          />
        </div>
      </div>

      {/* Quick Add Customer Modal */}
      <Modal
        open={newCustomerOpen}
        onOpenChange={setNewCustomerOpen}
        title="Quick Add Customer"
        description="Add a customer right here without leaving your invoice."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateQuickCustomer} className="space-y-3">
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Customer Name *
            </label>
            <Input
              required
              autoFocus
              value={quickCustomer.name}
              onChange={(e) => setQuickCustomer({ ...quickCustomer, name: e.target.value })}
              placeholder="e.g. Rajesh Kumar"
              className="mt-1"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Company / Trade Name
            </label>
            <Input
              value={quickCustomer.companyName}
              onChange={(e) => setQuickCustomer({ ...quickCustomer, companyName: e.target.value })}
              placeholder="Optional"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Phone</label>
              <Input
                value={quickCustomer.phone}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, phone: e.target.value })}
                placeholder="+91..."
                className="mt-1"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Email</label>
              <Input
                type="email"
                value={quickCustomer.email}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, email: e.target.value })}
                placeholder="name@company.com"
                className="mt-1"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                GSTIN (Optional)
              </label>
              <Input
                maxLength={15}
                value={quickCustomer.gstin}
                onChange={(e) => {
                  const up = e.target.value.toUpperCase();
                  const chk = validateGSTIN(up);
                  setQuickCustomer({
                    ...quickCustomer,
                    gstin: up,
                    stateCode: chk.stateCode || quickCustomer.stateCode,
                  });
                }}
                placeholder="29ABCDE1234F1Z5"
                className="mt-1 font-mono uppercase"
              />
              {quickGstinCheck && (
                <div
                  className={`mt-1 text-[10px] ${
                    quickGstinCheck.valid ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {quickGstinCheck.valid ? quickGstinCheck.stateName : quickGstinCheck.error}
                </div>
              )}
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">State</label>
              <Select
                value={quickCustomer.stateCode}
                onChange={(e) => setQuickCustomer({ ...quickCustomer, stateCode: e.target.value })}
                className="mt-1"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setNewCustomerOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingCustomer}>
              {creatingCustomer ? 'Adding...' : 'Add & Select'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Share Modal */}
      {existing && shareOpen && (
        <ShareModal
          open={shareOpen}
          onOpenChange={setShareOpen}
          workspace={workspace}
          docType="invoice"
          docId={existing.id}
          docNumber={existing.invoiceNumber}
          partyId={existing.partyId}
          amount={existing.balanceDue > 0 ? existing.balanceDue : existing.grandTotal}
          dueDate={existing.dueDate}
          onRefresh={onRefresh}
        />
      )}

      {/* NIC E-Way Bill Modal */}
      {existing && ewbModalOpen && (
        <NicEwayBillModal
          open={ewbModalOpen}
          onOpenChange={setEwbModalOpen}
          org={workspace.organization}
          invoice={existing}
          party={selectedParty}
          onSuccess={onRefresh}
          onPrint={() => window.print()}
        />
      )}

      <UpiQrCustomizerModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        org={workspace.organization}
        previewInvoiceNumber={existing?.invoiceNumber || 'PREVIEW'}
        previewAmount={
          existing?.balanceDue && existing.balanceDue > 0 ? existing.balanceDue : calc.grandTotal
        }
        currency={currency}
        onSaved={onRefresh}
      />

      {/* Visual Template Gallery & Print Options */}
      <TemplateGalleryModal
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        orgId={workspace.organization.id}
        org={workspace.organization}
        selectedTemplateId={templateId}
        accentColor={accentColor}
        copyLabel={copyLabel}
        paperSize={paperSize}
        invoiceStyle={invoiceStyle}
        onSelectTemplate={(id) => setTemplateId(id)}
        onChangeAccentColor={setAccentColor}
        onChangeCopyLabel={setCopyLabel}
        onChangePaperSize={setPaperSize}
        onChangeInvoiceStyle={(next) => {
          setInvoiceStyle(next);
          saveInvoiceStyle(workspace.organization.id, next);
        }}
        onSavedOrgDefault={onRefresh}
        onRequestUpgrade={() => {
          setGalleryOpen(false);
          setUpgradeOpen(true);
        }}
        disabledFeatures={(() => {
          const fonts = getFeatureState(workspace, 'custom_brand_fonts');
          const thermal = getFeatureState(workspace, 'thermal_receipts');
          return {
            customFonts: { disabled: !fonts.enabled, globalOff: fonts.source === 'global_disabled' },
            thermalHeaders: { disabled: !thermal.enabled, globalOff: thermal.source === 'global_disabled' },
          };
        })()}
      />

      <UpgradeModal
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        workspace={workspace}
        reason="white-label"
        onUpgraded={onRefresh}
        onOpenFullBilling={(view) => onNavigate(view)}
      />

      {/* Quick Add Catalog Item Modal */}
      <Modal
        open={quickItemLineKey !== null}
        onOpenChange={(o) => !o && setQuickItemLineKey(null)}
        title="Quick Add Catalog Item"
        description="Save this item or service to your catalog and insert it right into this invoice."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateQuickItem} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {(['goods', 'service'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() =>
                  setQuickItem((prev) => ({
                    ...prev,
                    type: t,
                    hsnSac: t === 'service' ? '9983' : '8483',
                    unit: t === 'service' ? 'HRS' : 'PCS',
                  }))
                }
                className={`rounded-lg border py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                  quickItem.type === t
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                    : 'border-slate-200 text-slate-500 dark:border-slate-700'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Item / Service Name *</label>
            <Input
              required
              autoFocus
              value={quickItem.name}
              onChange={(e) => setQuickItem({ ...quickItem, name: e.target.value })}
              placeholder="e.g. Website Design Package"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">HSN / SAC</label>
              <Input
                value={quickItem.hsnSac}
                onChange={(e) => setQuickItem({ ...quickItem, hsnSac: e.target.value })}
                placeholder="998314"
                className="mt-1 font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Unit</label>
              <Input
                value={quickItem.unit}
                onChange={(e) => setQuickItem({ ...quickItem, unit: e.target.value.toUpperCase() })}
                placeholder="PCS"
                className="mt-1 font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Sale Rate ({currency})</label>
              <Input
                type="number"
                min={0}
                step="any"
                value={quickItem.salePrice}
                onChange={(e) => setQuickItem({ ...quickItem, salePrice: Number(e.target.value) })}
                className="mt-1 font-mono"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">GST Slab</label>
              <Select
                value={quickItem.gstRate}
                onChange={(e) => setQuickItem({ ...quickItem, gstRate: Number(e.target.value) })}
                className="mt-1 font-mono"
              >
                {GST_SLABS.map((s) => (
                  <option key={s} value={s}>
                    {s}%
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setQuickItemLineKey(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingItem}>
              {creatingItem ? 'Adding...' : 'Save & Insert'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
