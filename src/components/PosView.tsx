import { Barcode, Minus, Plus, Printer, RefreshCw, ShoppingCart, Trash2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';
import { authFetch } from '../lib/firebase.ts';
import {
  cachePosCatalog,
  getCachedPosCatalog,
  getPendingPosSales,
  queueOfflinePosSale,
  removeSyncedPosSales,
  type OfflinePosSale,
} from '../lib/offline-pos.ts';
import {
  resolveBodyFontCss,
  resolveHeadingFontCss,
  useInvoiceStyle,
} from '../lib/invoice-style.ts';
import { calculateInvoiceTotals, formatINR } from '../shared/gst.ts';
import { shouldShowPlatformBranding } from '../shared/plans.ts';
import type { CatalogItem, WorkspaceData } from '../types/app.ts';
import { Button, Card, Input, Select } from './ui/primitives.tsx';

export const PosView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
  onPendingChange: (count: number) => void;
}> = ({ workspace, onRefresh, onPendingChange }) => {
  const isOnline = useOnlineStatus();
  const [catalog, setCatalog] = useState<CatalogItem[]>(workspace.items);
  const [search, setSearch] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [cart, setCart] = useState<Array<{ item: CatalogItem; qty: number }>>([]);
  const [partyId, setPartyId] = useState<number>(
    workspace.parties.find((p) => p.gstTreatment === 'unregistered')?.id ?? workspace.parties[0]?.id ?? 0,
  );
  const [paymentMode, setPaymentMode] = useState<'upi' | 'cash' | 'card'>('upi');
  const invoiceStyle = useInvoiceStyle(workspace.organization.id);
  const showBranding = shouldShowPlatformBranding(
    workspace.entitlements?.planSlug ?? workspace.subscription?.planId,
    workspace.entitlements?.customBranding ??
      (workspace.organization.showPlatformBranding !== undefined
        ? !workspace.organization.showPlatformBranding
        : null),
  );
  const [printSize, setPrintSize] = useState<'thermal-80' | 'thermal-58' | 'a4'>(() =>
    invoiceStyle.thermalWidth === '58mm' ? 'thermal-58' : 'thermal-80',
  );
  const [lastReceipt, setLastReceipt] = useState<{
    receiptNo: string;
    date: string;
    items: Array<{ name: string; qty: number; price: number; gstRate: number }>;
    subtotal: number;
    tax: number;
    total: number;
    mode: string;
  } | null>(null);
  const [pendingQueue, setPendingQueue] = useState<OfflinePosSale[]>([]);

  useEffect(() => {
    if (workspace.items.length > 0) {
      setCatalog(workspace.items);
      cachePosCatalog(workspace.items).catch(() => {});
    } else {
      getCachedPosCatalog().then((cached) => {
        if (cached.length > 0) setCatalog(cached);
      });
    }
  }, [workspace.items]);

  const refreshPending = async () => {
    const q = await getPendingPosSales();
    setPendingQueue(q);
    onPendingChange(q.length);
  };

  const syncOfflineQueue = async () => {
    const q = await getPendingPosSales();
    if (q.length === 0) return;
    try {
      const resp = await authFetch('/api/pos/sync', {
        method: 'POST',
        orgId: workspace.organization.id,
        body: JSON.stringify({ sales: q }),
      });
      if (!resp.ok) throw new Error('Sync failed');
      const data = (await resp.json()) as { synced: Array<{ localId: string }> };
      await removeSyncedPosSales(data.synced.map((s) => s.localId));
      await refreshPending();
      toast.success(`Synced ${data.synced.length} offline POS receipt(s) to cloud ledger`);
      onRefresh();
    } catch {
      // keep queued
    }
  };

  useEffect(() => {
    refreshPending();
  }, []);

  useEffect(() => {
    if (isOnline) {
      syncOfflineQueue();
    }
  }, [isOnline]);

  const addToCart = (item: CatalogItem) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === item.id);
      if (existing) {
        return prev.map((c) => (c.item.id === item.id ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { item, qty: 1 }];
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const match = catalog.find((i) => i.barcode === code || i.sku.toLowerCase() === code.toLowerCase());
    if (!match) {
      toast.error(`No item found for barcode "${code}"`);
      return;
    }
    addToCart(match);
    setBarcodeInput('');
  };

  const calc = calculateInvoiceTotals({
    supplierStateCode: workspace.organization.stateCode,
    placeOfSupplyCode: workspace.organization.stateCode,
    items: cart.map((c) => ({
      itemId: c.item.id,
      name: c.item.name,
      hsnSac: c.item.hsnSac,
      quantity: c.qty,
      unit: c.item.unit,
      unitPrice: c.item.salePrice,
      gstRate: c.item.gstRate,
    })),
  });

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    const sale: OfflinePosSale = {
      localId: `POS-${Date.now().toString(36).toUpperCase()}`,
      orgId: workspace.organization.id,
      partyId,
      paymentMode,
      splitBreakdown: [{ mode: paymentMode, amount: calc.grandTotal }],
      items: cart.map((c) => ({
        itemId: c.item.id,
        name: c.item.name,
        hsnSac: c.item.hsnSac,
        quantity: c.qty,
        unit: c.item.unit,
        unitPrice: c.item.salePrice,
        gstRate: c.item.gstRate,
      })),
      grandTotal: calc.grandTotal,
      createdAt: new Date().toISOString(),
    };

    const receiptObj = {
      receiptNo: sale.localId,
      date: new Date().toLocaleString(),
      items: cart.map((c) => ({ name: c.item.name, qty: c.qty, price: c.item.salePrice, gstRate: c.item.gstRate })),
      subtotal: calc.taxableSubtotal,
      tax: calc.totalTax,
      total: calc.grandTotal,
      mode: paymentMode.toUpperCase(),
    };

    if (isOnline) {
      try {
        const resp = await authFetch('/api/pos/sync', {
          method: 'POST',
          orgId: workspace.organization.id,
          body: JSON.stringify({ sales: [sale] }),
        });
        if (!resp.ok) throw new Error('Online POS failed');
        const d = await resp.json();
        receiptObj.receiptNo = d.synced?.[0]?.invoiceNumber || sale.localId;
        toast.success(`POS Bill ${receiptObj.receiptNo} completed`);
        onRefresh();
      } catch {
        await queueOfflinePosSale(sale);
        await refreshPending();
        toast.warning('Connection interrupted — saved offline and will auto-sync.');
      }
    } else {
      await queueOfflinePosSale(sale);
      await refreshPending();
      toast.info(`Offline Receipt ${sale.localId} queued locally`);
    }

    setLastReceipt(receiptObj);
    setCart([]);
  };

  const filteredCatalog = catalog.filter(
    (i) =>
      i.name.toLowerCase().includes(search.toLowerCase()) ||
      i.sku.toLowerCase().includes(search.toLowerCase()) ||
      i.barcode.includes(search),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <form onSubmit={handleBarcodeSubmit} className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-64">
            <Barcode className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode & press Enter..."
              className="pl-9 h-9 font-mono text-xs"
            />
          </div>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Quick item search..."
            className="w-full sm:w-52 h-9 text-xs"
          />
        </form>

        <div className="flex items-center gap-2">
          {pendingQueue.length > 0 && (
            <Button size="sm" variant="outline" onClick={syncOfflineQueue}>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync {pendingQueue.length} Offline Bills</span>
            </Button>
          )}
          <Select
            value={printSize}
            onChange={(e) => setPrintSize(e.target.value as 'thermal-80' | 'thermal-58' | 'a4')}
            className="w-40 h-9 text-xs"
          >
            <option value="thermal-80">80mm Thermal</option>
            <option value="thermal-58">58mm Thermal</option>
            <option value="a4">A4 / A5 Sheet</option>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Item Tap Grid */}
        <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-3 no-print">
          {filteredCatalog.map((item) => (
            <button
              key={item.id}
              onClick={() => addToCart(item)}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-left hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500 cursor-pointer"
            >
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white line-clamp-2">{item.name}</div>
                <div className="mt-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">HSN {item.hsnSac} · GST {item.gstRate}%</div>
              </div>
              <div className="mt-3 flex items-center justify-between tabular-nums">
                <span className="font-mono text-sm font-bold text-indigo-600 dark:text-indigo-400">
                  {formatINR(item.salePrice)}
                </span>
                <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  {item.trackInventory ? `${item.stockQty} left` : 'Service'}
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Cart & Thermal Receipt */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="p-5 space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-base font-semibold">
                <ShoppingCart className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <span>Current Bill</span>
              </div>
              <Select value={partyId} onChange={(e) => setPartyId(Number(e.target.value))} className="w-full sm:w-48 h-8 text-xs">
                {workspace.parties.filter((p) => p.kind !== 'vendor').map((p) => (
                  <option key={p.id} value={p.id}>{p.companyName || p.name}</option>
                ))}
              </Select>
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tap any item or scan a barcode to start billing.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {cart.map((c) => (
                  <div key={c.item.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div className="min-w-0 flex-1 pr-2">
                      <div className="font-medium truncate">{c.item.name}</div>
                      <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{formatINR(c.item.salePrice)} + {c.item.gstRate}%</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() =>
                          setCart(
                            c.qty <= 1
                              ? cart.filter((x) => x.item.id !== c.item.id)
                              : cart.map((x) => (x.item.id === c.item.id ? { ...x, qty: x.qty - 1 } : x)),
                          )
                        }
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="w-6 text-center font-mono tabular-nums">{c.qty}</span>
                      <button
                        onClick={() => addToCart(c.item)}
                        className="rounded border border-slate-200 p-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        onClick={() => setCart(cart.filter((x) => x.item.id !== c.item.id))}
                        className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-slate-100 pt-3 space-y-1 text-xs font-mono tabular-nums dark:border-slate-800">
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>Taxable</span>
                <span>{formatINR(calc.taxableSubtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-500 dark:text-slate-400">
                <span>CGST + SGST</span>
                <span>{formatINR(calc.totalTax)}</span>
              </div>
              <div className="flex justify-between text-base font-bold text-slate-900 dark:text-white pt-1">
                <span>Payable</span>
                <span>{formatINR(calc.grandTotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['upi', 'cash', 'card'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => setPaymentMode(m)}
                  className={`rounded-lg border py-2 text-xs font-semibold uppercase cursor-pointer ${
                    paymentMode === m
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <Button className="w-full" disabled={cart.length === 0} onClick={handleCheckout}>
              Complete POS Bill ({formatINR(calc.grandTotal)})
            </Button>
          </Card>

          {/* Thermal Receipt Print Preview */}
          {lastReceipt && (
            <Card
              className={`invoice-font-scope p-4 bg-white text-slate-900 font-mono text-xs ${
                printSize === 'thermal-58'
                  ? 'print-thermal-58 max-w-[230px] mx-auto'
                  : printSize === 'thermal-80'
                    ? 'print-thermal-80 max-w-[310px] mx-auto'
                    : 'print-only-sheet'
              }`}
              style={
                {
                  '--inv-heading-font': resolveHeadingFontCss(invoiceStyle),
                  '--inv-body-font': resolveBodyFontCss(invoiceStyle),
                } as React.CSSProperties
              }
            >
              <div className="flex items-center justify-between mb-2 no-print">
                <span className="font-sans text-[11px] font-semibold text-emerald-700">
                  Receipt Ready
                </span>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </Button>
              </div>
              {invoiceStyle.thermalHeader === 'ultra-compact' ? (
                <div className="border-b border-dashed border-slate-300 pb-1.5 text-[10px]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="inv-heading font-bold text-xs truncate">
                      {workspace.organization.name}
                    </span>
                    {workspace.organization.gstin && (
                      <span className="font-mono text-[9px] shrink-0">
                        {workspace.organization.gstin}
                      </span>
                    )}
                  </div>
                  {invoiceStyle.thermalTagline && (
                    <div className="text-[9px] text-slate-600 truncate">
                      {invoiceStyle.thermalTagline}
                    </div>
                  )}
                  <div className="flex justify-between text-[9px] text-slate-600 mt-0.5">
                    <span>{lastReceipt.receiptNo}</span>
                    <span>{lastReceipt.date}</span>
                  </div>
                </div>
              ) : invoiceStyle.thermalHeader === 'compact' ? (
                <div className="text-center border-b border-dashed border-slate-300 pb-1.5">
                  <div className="inv-heading font-bold text-xs leading-tight">
                    {workspace.organization.name}
                  </div>
                  {invoiceStyle.thermalTagline && (
                    <div className="text-[9px] text-slate-600">{invoiceStyle.thermalTagline}</div>
                  )}
                  <div className="text-[9px] text-slate-700 mt-0.5">
                    {workspace.organization.gstin ? `GSTIN: ${workspace.organization.gstin}` : ''}
                    {invoiceStyle.thermalShowAddress && workspace.organization.city
                      ? `${workspace.organization.gstin ? ' · ' : ''}${workspace.organization.city}`
                      : ''}
                    {invoiceStyle.thermalShowContact && workspace.organization.phone
                      ? ` · ${workspace.organization.phone}`
                      : ''}
                  </div>
                  <div className="text-[9px] text-slate-600">
                    {lastReceipt.receiptNo} · {lastReceipt.date}
                  </div>
                </div>
              ) : (
                <div className="text-center border-b border-dashed border-slate-300 pb-2">
                  {invoiceStyle.thermalShowLogo && workspace.organization.logoUrl && (
                    <img
                      src={workspace.organization.logoUrl}
                      alt={workspace.organization.name}
                      className="mx-auto mb-1 h-9 max-w-[120px] object-contain"
                    />
                  )}
                  <div className="inv-heading font-bold text-sm">{workspace.organization.name}</div>
                  {invoiceStyle.thermalTagline && (
                    <div className="text-[10px] text-slate-600">{invoiceStyle.thermalTagline}</div>
                  )}
                  {invoiceStyle.thermalShowAddress &&
                    (workspace.organization.address || workspace.organization.city) && (
                      <div className="text-[10px] text-slate-600">
                        {[
                          workspace.organization.address,
                          workspace.organization.city,
                          workspace.organization.pincode,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    )}
                  {invoiceStyle.thermalShowContact &&
                    (workspace.organization.phone || workspace.organization.email) && (
                      <div className="text-[10px] text-slate-600">
                        {[workspace.organization.phone, workspace.organization.email]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  {workspace.organization.gstin && (
                    <div className="text-[10px]">GSTIN: {workspace.organization.gstin}</div>
                  )}
                  <div className="text-[10px]">
                    {lastReceipt.receiptNo} · {lastReceipt.date}
                  </div>
                </div>
              )}
              <div className="divide-y divide-dashed divide-slate-200 my-2">
                {lastReceipt.items.map((it, i) => (
                  <div key={i} className="flex justify-between py-1 text-[11px]">
                    <span>{it.name} x{it.qty}</span>
                    <span>{formatINR(it.price * it.qty)}</span>
                  </div>
                ))}
              </div>
              <div className="border-t border-dashed border-slate-300 pt-2 space-y-0.5 text-[11px]">
                <div className="flex justify-between"><span>Taxable</span><span>{formatINR(lastReceipt.subtotal)}</span></div>
                <div className="flex justify-between"><span>GST</span><span>{formatINR(lastReceipt.tax)}</span></div>
                <div className="flex justify-between font-bold text-xs"><span>TOTAL ({lastReceipt.mode})</span><span>{formatINR(lastReceipt.total)}</span></div>
              </div>
              {showBranding && (
                <div className="mt-2 border-t border-dashed border-slate-300 pt-1.5 text-center text-[9px] text-slate-500">
                  Powered by <span className="font-semibold text-slate-700">VyaparFlow</span>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};
