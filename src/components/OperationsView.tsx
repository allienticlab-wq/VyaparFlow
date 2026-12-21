import { AlertTriangle, Clock, Package, Play, Plus, Receipt, Square, Warehouse } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { authFetch } from '../lib/firebase.ts';
import { formatINR, GST_SLABS } from '../shared/gst.ts';
import type { NavView, WorkspaceData } from '../types/app.ts';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  FILE_INPUT_CLASS,
  Input,
  Modal,
  Select,
  StatusLabel,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
} from './ui/primitives.tsx';

export const ItemsView: React.FC<{ workspace: WorkspaceData; onRefresh: () => void }> = ({ workspace, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    type: 'goods' as 'goods' | 'service',
    name: '',
    sku: '',
    barcode: '',
    hsnSac: '8483',
    unit: 'PCS',
    salePrice: 1500,
    purchasePrice: 1000,
    gstRate: 18,
    stockQty: 20,
    reorderLevel: 5,
    batchNumber: '',
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/items', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ ...form, trackInventory: form.type === 'goods' }),
    });
    if (!resp.ok) {
      toast.error('Failed to add item');
      return;
    }
    toast.success('Item added to catalog');
    setModalOpen(false);
    onRefresh();
  };

  const filtered = workspace.items.filter(
    (i) =>
      i.name.toLowerCase().includes(search.toLowerCase()) ||
      i.hsnSac.includes(search) ||
      i.barcode.includes(search),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input
          placeholder="Search item, HSN/SAC, or barcode..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full sm:w-72 h-9"
        />
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>Add Item / Service</span>
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Item &amp; SKU</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">HSN / SAC</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">GST %</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Sale Price</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Stock</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {filtered.map((it) => (
                <tr key={it.id} className={TABLE_ROW}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{it.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {it.type.toUpperCase()} · {it.sku || 'No SKU'} · {it.barcode || 'No Barcode'}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{it.hsnSac}</td>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">{it.gstRate}%</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(it.salePrice)}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                    {it.trackInventory ? (
                      <span className={it.stockQty <= it.reorderLevel ? 'font-semibold text-red-600 dark:text-red-400' : ''}>
                        {it.stockQty} {it.unit}
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">Service</span>
                    )}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No catalog items match your search.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Add Catalog Item">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Type</label>
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as 'goods' | 'service' })} className="mt-1">
                <option value="goods">Goods (Track Stock)</option>
                <option value="service">Service (SAC)</option>
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Name</label>
              <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">HSN / SAC</label>
              <Input required value={form.hsnSac} onChange={(e) => setForm({ ...form, hsnSac: e.target.value })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">GST Slab %</label>
              <Select value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: Number(e.target.value) })} className="mt-1 font-mono">
                {GST_SLABS.map((s) => <option key={s} value={s}>{s}%</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Unit</label>
              <Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className="mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Sale Price (₹)</label>
              <Input type="number" required value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Opening Stock</label>
              <Input type="number" value={form.stockQty} onChange={(e) => setForm({ ...form, stockQty: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Barcode</label>
              <Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className="mt-1 font-mono" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Item</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const InventoryView: React.FC<{ workspace: WorkspaceData; onRefresh: () => void }> = ({ workspace, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    itemId: workspace.items.find((i) => i.trackInventory)?.id ?? 0,
    warehouseId: workspace.warehouses[0]?.id ?? 0,
    qtyDelta: 10,
    reason: 'Stock Replenishment',
  });

  const tracked = workspace.items.filter((i) => i.trackInventory);
  const lowStock = tracked.filter((i) => i.stockQty <= i.reorderLevel);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/inventory/adjust', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(form),
    });
    if (!resp.ok) {
      toast.error('Stock adjustment failed');
      return;
    }
    toast.success('Inventory stock updated');
    setModalOpen(false);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <Warehouse className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>{workspace.warehouses.length} Warehouses</span>
          </span>
          {lowStock.length > 0 && (
            <span className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-400">
              <AlertTriangle className="h-4 w-4" />
              <span>{lowStock.length} Low Stock Alert(s)</span>
            </span>
          )}
        </div>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Package className="h-4 w-4" />
          <span>Stock In / Out</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3 font-display text-sm font-semibold dark:border-slate-800">
            Warehouse Stock Levels
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Item</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Warehouse</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">In Stock</th>
                  <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Reorder At</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {tracked.map((it) => {
                  const wh = workspace.warehouses.find((w) => w.id === it.warehouseId);
                  return (
                    <tr key={it.id} className={TABLE_ROW}>
                      <td className="px-4 py-3 font-medium">{it.name}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{wh?.name || 'Central Hub'}</td>
                      <td className={`px-4 py-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${it.stockQty <= it.reorderLevel ? 'text-red-600 dark:text-red-400' : ''}`}>
                        {it.stockQty} {it.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">{it.reorderLevel}</td>
                    </tr>
                  );
                })}
                {tracked.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      No inventory-tracked goods yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-5 overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3 font-display text-sm font-semibold dark:border-slate-800">
            Recent Stock Ledger
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {workspace.stockMovements.slice(0, 10).map((m) => {
              const it = workspace.items.find((x) => x.id === m.itemId);
              return (
                <div key={m.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">{it?.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">{m.reason}</div>
                  </div>
                  <div className={`font-mono font-semibold tabular-nums whitespace-nowrap ${m.qtyDelta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                    {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta}
                  </div>
                </div>
              );
            })}
            {workspace.stockMovements.length === 0 && (
              <div className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No stock movements recorded yet.
              </div>
            )}
          </div>
        </Card>
      </div>

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Adjust Warehouse Stock">
        <form onSubmit={handleAdjust} className="space-y-3">
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Item</label>
            <Select value={form.itemId} onChange={(e) => setForm({ ...form, itemId: Number(e.target.value) })} className="mt-1">
              {tracked.map((i) => <option key={i.id} value={i.id}>{i.name} (Current: {i.stockQty})</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Warehouse</label>
              <Select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: Number(e.target.value) })} className="mt-1">
                {workspace.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Qty Delta (+ In / - Out)</label>
              <Input type="number" required value={form.qtyDelta} onChange={(e) => setForm({ ...form, qtyDelta: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
          </div>
          <div>
            <label className="text-xs text-slate-500 dark:text-slate-400">Reason</label>
            <Input required value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="mt-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Update Stock</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const PurchasesView: React.FC<{ workspace: WorkspaceData; onRefresh: () => void }> = ({ workspace, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const vendors = workspace.parties.filter((p) => p.kind === 'vendor' || p.kind === 'both');
  const [form, setForm] = useState({
    vendorId: vendors[0]?.id ?? workspace.parties[0]?.id ?? 0,
    kind: 'purchase_bill' as 'purchase_order' | 'purchase_bill' | 'delivery_challan',
    itcEligible: true,
    itemId: workspace.items[0]?.id ?? 0,
    qty: 5,
    unitPrice: 3000,
    gstRate: 18,
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = workspace.items.find((i) => i.id === form.itemId);
    const vendor = workspace.parties.find((p) => p.id === form.vendorId);
    const resp = await authFetch('/api/purchases', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        vendorId: form.vendorId,
        kind: form.kind,
        issueDate: new Date().toISOString().slice(0, 10),
        dueDate: new Date(Date.now() + 15 * 86400_000).toISOString().slice(0, 10),
        placeOfSupplyCode: vendor?.stateCode || workspace.organization.stateCode,
        itcEligible: form.itcEligible,
        items: [
          {
            itemId: item?.id ?? null,
            name: item?.name || 'Raw Material Supply',
            hsnSac: item?.hsnSac || '8483',
            quantity: form.qty,
            unit: item?.unit || 'PCS',
            unitPrice: form.unitPrice,
            gstRate: form.gstRate,
          },
        ],
      }),
    });
    if (!resp.ok) {
      toast.error('Failed to record purchase');
      return;
    }
    toast.success('Purchase document recorded');
    setModalOpen(false);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Manage Purchase Orders, Vendor Bills, Delivery Challans, and eligible Input Tax Credit (ITC).</p>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          <span>New Purchase / Challan</span>
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Doc #</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Type</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Vendor</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">ITC</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Status</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Total</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {workspace.purchases.map((p) => {
                const v = workspace.parties.find((x) => x.id === p.vendorId);
                return (
                  <tr key={p.id} className={TABLE_ROW}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">{p.docNumber}</td>
                    <td className="px-4 py-3 text-xs capitalize whitespace-nowrap">{p.kind.replace('_', ' ')}</td>
                    <td className="px-4 py-3">{v?.companyName || v?.name}</td>
                    <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                      {p.itcEligible ? formatINR(p.totalTax) : <span className="text-slate-500 dark:text-slate-400">Ineligible</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap"><StatusLabel status={p.status} /></td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap">{formatINR(p.grandTotal)}</td>
                  </tr>
                );
              })}
              {workspace.purchases.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No purchase bills or delivery challans recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Create Purchase / Delivery Challan">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Vendor</label>
              <Select value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: Number(e.target.value) })} className="mt-1">
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.companyName || v.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Document Kind</label>
              <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as 'purchase_bill' })} className="mt-1">
                <option value="purchase_bill">Purchase Bill (Adds Stock &amp; ITC)</option>
                <option value="purchase_order">Purchase Order</option>
                <option value="delivery_challan">Delivery Challan</option>
              </Select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Item</label>
              <Select value={form.itemId} onChange={(e) => setForm({ ...form, itemId: Number(e.target.value) })} className="mt-1">
                {workspace.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Qty</label>
              <Input type="number" min={1} value={form.qty} onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Unit Cost</label>
              <Input type="number" min={0} value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" className={CHECKBOX_CLASS} checked={form.itcEligible} onChange={(e) => setForm({ ...form, itcEligible: e.target.checked })} />
            <span>Eligible for Input Tax Credit (ITC)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Document</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const ExpensesView: React.FC<{
  workspace: WorkspaceData;
  onNavigate: (view: NavView) => void;
  onRefresh: () => void;
}> = ({ workspace, onNavigate, onRefresh }) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    category: 'Travel & Site Visit',
    expenseDate: new Date().toISOString().slice(0, 10),
    amount: 2400,
    gstAmount: 120,
    isBillable: true,
    partyId: workspace.parties[0]?.id ?? 0,
    receiptName: '',
    notes: '',
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/expenses', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(form),
    });
    if (!resp.ok) {
      toast.error('Failed to save expense');
      return;
    }
    toast.success('Expense logged');
    setModalOpen(false);
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Track operating expenses with receipt uploads and convert billable expenses onto customer invoices.</p>
        <Button size="sm" onClick={() => setModalOpen(true)}>
          <Receipt className="h-4 w-4" />
          <span>Log Expense</span>
        </Button>
      </div>
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Date</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Category &amp; Notes</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Receipt</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Amount</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Billable</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {workspace.expenses.map((ex) => (
                <tr key={ex.id} className={TABLE_ROW}>
                  <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">{ex.expenseDate}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{ex.category}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">{ex.notes}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{ex.receiptName || '—'}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(ex.amount)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {ex.isBillable ? (
                      <Button size="sm" variant="outline" onClick={() => onNavigate('invoice-editor')}>
                        Bill to Invoice
                      </Button>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">Internal</span>
                    )}
                  </td>
                </tr>
              ))}
              {workspace.expenses.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No business expenses logged yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={modalOpen} onOpenChange={setModalOpen} title="Log Business Expense">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Category</label>
              <Input required value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="mt-1" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Date</label>
              <Input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} className="mt-1" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Amount (₹)</label>
              <Input type="number" required value={form.amount} onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })} className="mt-1 font-mono" />
            </div>
            <div>
              <label className="text-xs text-slate-500 dark:text-slate-400">Receipt File</label>
              <input
                type="file"
                onChange={(e) => setForm({ ...form, receiptName: e.target.files?.[0]?.name || '' })}
                className={`mt-1 ${FILE_INPUT_CLASS}`}
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" className={CHECKBOX_CLASS} checked={form.isBillable} onChange={(e) => setForm({ ...form, isBillable: e.target.checked })} />
            <span>Mark as billable to customer</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save Expense</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export const TimeTrackingView: React.FC<{
  workspace: WorkspaceData;
  onNavigate: (view: NavView) => void;
  onRefresh: () => void;
}> = ({ workspace, onNavigate, onRefresh }) => {
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [projectId, setProjectId] = useState(workspace.projects[0]?.id ?? 0);
  const [taskName, setTaskName] = useState('PLC Commissioning & Testing');

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const handleStopAndLog = async () => {
    setRunning(false);
    const mins = Math.max(15, Math.round(seconds / 60));
    const resp = await authFetch('/api/time-entries', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({
        projectId,
        taskName,
        durationMinutes: mins,
        billable: true,
      }),
    });
    if (resp.ok) {
      toast.success(`Logged ${mins} minutes`);
      setSeconds(0);
      onRefresh();
    }
  };

  const fmtTimer = (s: number) => {
    const h = String(Math.floor(s / 3600)).padStart(2, '0');
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const sec = String(s % 60).padStart(2, '0');
    return `${h}:${m}:${sec}`;
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <Select value={projectId} onChange={(e) => setProjectId(Number(e.target.value))} className="w-full sm:w-60 h-9 text-xs">
            {workspace.projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({formatINR(p.hourlyRate)}/hr)</option>
            ))}
          </Select>
          <Input value={taskName} onChange={(e) => setTaskName(e.target.value)} className="w-full sm:w-64 h-9 text-xs" placeholder="Task description..." />
        </div>
        <div className="flex items-center gap-3">
          <div className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">{fmtTimer(seconds)}</div>
          {!running ? (
            <Button size="sm" onClick={() => setRunning(true)}>
              <Play className="h-3.5 w-3.5" />
              <span>Start Timer</span>
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={handleStopAndLog}>
              <Square className="h-3.5 w-3.5" />
              <span>Stop &amp; Log</span>
            </Button>
          )}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Project</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">Task</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Duration</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Billable Value</th>
                <th className="px-4 py-3 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className={TABLE_BODY}>
              {workspace.timeEntries.map((te) => {
                const proj = workspace.projects.find((p) => p.id === te.projectId);
                const hrs = te.durationMinutes / 60;
                return (
                  <tr key={te.id} className={TABLE_ROW}>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{proj?.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{te.taskName}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">{hrs.toFixed(2)} hrs</td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums whitespace-nowrap">
                      {formatINR(hrs * (proj?.hourlyRate ?? 1500))}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Button size="sm" variant="outline" onClick={() => onNavigate('invoice-editor')}>
                        <Clock className="h-3.5 w-3.5" />
                        <span>Bill Hours</span>
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {workspace.timeEntries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    No billable time entries logged yet. Start the timer above to log hours.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};
