import { Building2, Download, Plus, QrCode, ShieldCheck, Upload } from 'lucide-react';
import React, { useState } from 'react';
import { toast } from 'sonner';
import { downloadBlob, exportToCsv } from '../lib/export-utils.ts';
import { authFetch } from '../lib/firebase.ts';
import { validateGSTIN } from '../shared/gst.ts';
import type { OrgRole, WorkspaceData } from '../types/app.ts';
import { UpiQrCustomizerModal } from './UpiQrCustomizerModal.tsx';
import {
  Button,
  Card,
  CHECKBOX_CLASS,
  FILE_INPUT_CLASS,
  Input,
  Modal,
  Select,
  TABLE_BODY,
  TABLE_HEAD_ROW,
  TABLE_ROW,
  Textarea,
} from './ui/primitives.tsx';

export const ImportExportView: React.FC<{
  workspace: WorkspaceData;
  onRefresh: () => void;
}> = ({ workspace, onRefresh }) => {
  const [csvText, setCsvText] = useState(
    'Name,HSN,SalePrice,GSTRate,Unit,StockQty\nIndustrial Relay Module,85364900,1250,18,PCS,40\nShielded RS485 Cable 10m,85444290,680,18,PCS,65',
  );

  const handleBulkImportItems = async () => {
    const lines = csvText.trim().split('\n').slice(1);
    const rows = lines
      .map((line) => line.split(',').map((s) => s.trim()))
      .filter((cols) => cols.length >= 4 && cols[0])
      .map((cols) => ({
        name: cols[0],
        hsnSac: cols[1] || '8483',
        salePrice: Number(cols[2]) || 0,
        gstRate: Number(cols[3]) || 18,
        unit: cols[4] || 'PCS',
        stockQty: Number(cols[5]) || 0,
      }));
    if (rows.length === 0) {
      toast.error('No valid CSV rows found');
      return;
    }
    const resp = await authFetch('/api/import/items', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify({ rows }),
    });
    if (!resp.ok) {
      toast.error('Import failed');
      return;
    }
    const d = await resp.json();
    toast.success(`Imported ${d.count} catalog items`);
    onRefresh();
  };

  const handleFullBackup = () => {
    downloadBlob(
      `vyaparflow_backup_${workspace.organization.slug}_${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(workspace, null, 2),
      'application/json',
    );
    toast.success('Full workspace JSON backup downloaded');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2 font-display text-base font-semibold">
          <Upload className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>Bulk CSV Import (Items &amp; Opening Stock)</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Paste CSV rows or load from a spreadsheet file (Columns: Name, HSN, SalePrice, GSTRate, Unit, StockQty).
        </p>
        <input
          type="file"
          accept=".csv,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) setCsvText(await f.text());
          }}
          className={FILE_INPUT_CLASS}
        />
        <Textarea value={csvText} onChange={(e) => setCsvText(e.target.value)} className="font-mono text-xs min-h-[140px]" />
        <Button onClick={handleBulkImportItems}>Import Items Now</Button>
      </Card>

      <Card className="p-6 space-y-4">
        <div className="flex items-center gap-2 font-display text-base font-semibold">
          <Download className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
          <span>Full Backup &amp; Master CSV Exports</span>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Download a complete JSON snapshot of your invoices, ledger, customers, items, and audit trail, or export master CSV registers.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleFullBackup}>Download Full Backup (JSON)</Button>
          <Button
            variant="outline"
            onClick={() =>
              exportToCsv(
                `items_master_${workspace.organization.slug}.csv`,
                ['Name', 'SKU', 'HSN/SAC', 'SalePrice', 'GSTRate', 'Stock'],
                workspace.items.map((i) => [i.name, i.sku, i.hsnSac, i.salePrice, i.gstRate, i.stockQty]),
              )
            }
          >
            Export Items CSV
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              exportToCsv(
                `parties_master_${workspace.organization.slug}.csv`,
                ['Company', 'Contact', 'Type', 'GSTIN', 'State', 'Email'],
                workspace.parties.map((p) => [p.companyName, p.name, p.kind, p.gstin, p.stateCode, p.email]),
              )
            }
          >
            Export Parties CSV
          </Button>
        </div>
      </Card>
    </div>
  );
};

export const SettingsView: React.FC<{
  workspace: WorkspaceData;
  effectiveRole: OrgRole;
  onChangeSimulatedRole: (role: OrgRole) => void;
  onRefresh: () => void;
  onReloadBootstrap: () => void;
}> = ({ workspace, effectiveRole, onChangeSimulatedRole, onRefresh, onReloadBootstrap }) => {
  const [tab, setTab] = useState<'org' | 'branches' | 'team' | 'audit'>('org');
  const [newOrgOpen, setNewOrgOpen] = useState(false);
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const [orgForm, setOrgForm] = useState({
    name: workspace.organization.name,
    legalName: workspace.organization.legalName,
    gstin: workspace.organization.gstin,
    address: workspace.organization.address,
    city: workspace.organization.city,
    pincode: workspace.organization.pincode,
    upiVpa: workspace.organization.upiVpa,
    brandColor: workspace.organization.brandColor,
    isComposition: workspace.organization.isComposition,
    eInvoiceEnabled: workspace.organization.eInvoiceEnabled,
    eInvoiceThresholdCr: workspace.organization.eInvoiceThresholdCr,
    signatureName: workspace.organization.signatureName,
  });

  const [newOrgForm, setNewOrgForm] = useState({ name: '', legalName: '', gstin: '', city: 'Bengaluru', upiVpa: '' });
  const [branchForm, setBranchForm] = useState({ name: '', gstin: '', city: '', seriesPrefix: 'BR' });
  const [inviteForm, setInviteForm] = useState({ email: '', displayName: '', role: 'Accountant' as OrgRole });

  const saveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (orgForm.gstin.trim()) {
      const check = validateGSTIN(orgForm.gstin);
      if (!check.valid) {
        toast.error(check.error);
        return;
      }
    }
    const resp = await authFetch('/api/organization', {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify(orgForm),
    });
    if (!resp.ok) {
      toast.error('Failed to update business settings');
      return;
    }
    toast.success('Business profile saved');
    onRefresh();
  };

  const createOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/organizations', {
      method: 'POST',
      body: JSON.stringify(newOrgForm),
    });
    if (!resp.ok) {
      const d = await resp.json();
      toast.error(d.error || 'Failed to add business');
      return;
    }
    toast.success('New business workspace added');
    setNewOrgOpen(false);
    onReloadBootstrap();
  };

  const createBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/branches', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(branchForm),
    });
    if (!resp.ok) {
      const d = await resp.json();
      toast.error(d.error || 'Invalid branch GSTIN');
      return;
    }
    toast.success('Branch GSTIN added');
    setNewBranchOpen(false);
    onRefresh();
  };

  const inviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const resp = await authFetch('/api/members', {
      method: 'POST',
      orgId: workspace.organization.id,
      body: JSON.stringify(inviteForm),
    });
    if (!resp.ok) {
      toast.error('Failed to add team member');
      return;
    }
    toast.success('Team member invited');
    setInviteOpen(false);
    onRefresh();
  };

  const changeRole = async (memberId: number, role: OrgRole) => {
    const resp = await authFetch(`/api/members/${memberId}/role`, {
      method: 'PUT',
      orgId: workspace.organization.id,
      body: JSON.stringify({ role }),
    });
    if (resp.ok) {
      toast.success('Role updated');
      onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {[
            { id: 'org', label: 'Business Profile & GST' },
            { id: 'branches', label: 'Branches & GSTINs' },
            { id: 'team', label: 'Users & Team Roles' },
            { id: 'audit', label: 'Immutable Audit Log' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <Button size="sm" variant="outline" onClick={() => setNewOrgOpen(true)}>
          <Building2 className="h-3.5 w-3.5" />
          <span>Add Another Business</span>
        </Button>
      </div>

      {tab === 'org' && (
        <Card className="p-6">
          <form onSubmit={saveOrg} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Trade Name</label>
                <Input value={orgForm.name} onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })} className="mt-1" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Legal Entity Name</label>
                <Input value={orgForm.legalName} onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })} className="mt-1" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Primary GSTIN</label>
                <Input value={orgForm.gstin} onChange={(e) => setOrgForm({ ...orgForm, gstin: e.target.value.toUpperCase() })} className="mt-1 font-mono" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">UPI VPA (for QR Codes)</label>
                <Input value={orgForm.upiVpa} onChange={(e) => setOrgForm({ ...orgForm, upiVpa: e.target.value })} className="mt-1 font-mono" />
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">PDF Brand Accent Color</label>
                <div className="mt-1 flex items-center gap-2">
                  <input type="color" value={orgForm.brandColor} onChange={(e) => setOrgForm({ ...orgForm, brandColor: e.target.value })} className="h-10 w-12 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900 cursor-pointer" />
                  <Input value={orgForm.brandColor} onChange={(e) => setOrgForm({ ...orgForm, brandColor: e.target.value })} className="font-mono" />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 dark:text-slate-400">Authorised Signatory</label>
                <Input value={orgForm.signatureName} onChange={(e) => setOrgForm({ ...orgForm, signatureName: e.target.value })} className="mt-1" />
              </div>
            </div>

            <div className="flex flex-wrap gap-6 pt-2">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" className={CHECKBOX_CLASS} checked={orgForm.isComposition} onChange={(e) => setOrgForm({ ...orgForm, isComposition: e.target.checked })} />
                <span>Composition Scheme (Issue Bill of Supply)</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input type="checkbox" className={CHECKBOX_CLASS} checked={orgForm.eInvoiceEnabled} onChange={(e) => setOrgForm({ ...orgForm, eInvoiceEnabled: e.target.checked })} />
                <span>Enable IRP e-Invoicing (&ge; ₹{orgForm.eInvoiceThresholdCr} Cr turnover)</span>
              </label>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setQrModalOpen(true)}>
                <QrCode className="h-4 w-4" />
                <span>Customize UPI QR &amp; Preview</span>
              </Button>
              <Button type="submit">Save Organization Settings</Button>
            </div>
          </form>
        </Card>
      )}

      {tab === 'branches' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setNewBranchOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Add Branch GSTIN</span>
            </Button>
          </div>
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Branch Name</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">GSTIN</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">State</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Series Prefix</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {workspace.branches.map((b) => (
                    <tr key={b.id} className={TABLE_ROW}>
                      <td className="px-4 py-3 font-medium whitespace-nowrap">{b.name}</td>
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{b.gstin}</td>
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{b.stateCode}</td>
                      <td className="px-4 py-3 font-mono text-xs whitespace-nowrap">{b.seriesPrefix}</td>
                    </tr>
                  ))}
                  {workspace.branches.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        No branches configured yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'team' && (
        <div className="space-y-4">
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <ShieldCheck className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              <span>Preview Role Permissions:</span>
              <Select value={effectiveRole} onChange={(e) => onChangeSimulatedRole(e.target.value as OrgRole)} className="w-40 h-8 text-xs">
                {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </Select>
            </div>
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Invite Team Member</span>
            </Button>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className={TABLE_HEAD_ROW}>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Name</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Email</th>
                    <th className="px-4 py-3 font-medium whitespace-nowrap">Assigned Role</th>
                  </tr>
                </thead>
                <tbody className={TABLE_BODY}>
                  {workspace.members.map((m) => (
                    <tr key={m.id} className={TABLE_ROW}>
                      <td className="px-4 py-3 font-medium whitespace-nowrap">{m.displayName}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">{m.email}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <Select
                          value={m.role}
                          onChange={(e) => changeRole(m.id, e.target.value as OrgRole)}
                          className="w-36 h-8 text-xs"
                        >
                          {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </Select>
                      </td>
                    </tr>
                  ))}
                  {workspace.members.length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-4 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                        No team members found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'audit' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Timestamp</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Actor &amp; Role</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Action</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Entity</th>
                  <th className="px-4 py-3 font-medium whitespace-nowrap">Details</th>
                </tr>
              </thead>
              <tbody className={`${TABLE_BODY} font-mono tabular-nums`}>
                {workspace.auditLogs.map((a) => (
                  <tr key={a.id} className={TABLE_ROW}>
                    <td className="px-4 py-2.5 whitespace-nowrap">{new Date(a.createdAt).toLocaleString()}</td>
                    <td className="px-4 py-2.5 font-sans whitespace-nowrap">{a.actorEmail} ({a.actorRole})</td>
                    <td className="px-4 py-2.5 font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">{a.action}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{a.entityType} #{a.entityId}</td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-md truncate">{JSON.stringify(a.details)}</td>
                  </tr>
                ))}
                {workspace.auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center font-sans text-sm text-slate-500 dark:text-slate-400">
                      No audit events recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add Organization Modal */}
      <Modal open={newOrgOpen} onOpenChange={setNewOrgOpen} title="Add Business Entity">
        <form onSubmit={createOrg} className="space-y-3">
          <Input required placeholder="Business Trade Name" value={newOrgForm.name} onChange={(e) => setNewOrgForm({ ...newOrgForm, name: e.target.value })} />
          <Input required placeholder="Legal Name" value={newOrgForm.legalName} onChange={(e) => setNewOrgForm({ ...newOrgForm, legalName: e.target.value })} />
          <Input required maxLength={15} placeholder="15-Char GSTIN" value={newOrgForm.gstin} onChange={(e) => setNewOrgForm({ ...newOrgForm, gstin: e.target.value.toUpperCase() })} className="font-mono" />
          <Input placeholder="UPI VPA (e.g. name@okicici)" value={newOrgForm.upiVpa} onChange={(e) => setNewOrgForm({ ...newOrgForm, upiVpa: e.target.value })} className="font-mono" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNewOrgOpen(false)}>Cancel</Button>
            <Button type="submit">Create Business</Button>
          </div>
        </form>
      </Modal>

      {/* Add Branch Modal */}
      <Modal open={newBranchOpen} onOpenChange={setNewBranchOpen} title="Add Branch GSTIN">
        <form onSubmit={createBranch} className="space-y-3">
          <Input required placeholder="Branch Name (e.g. Delhi Warehouse)" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} />
          <Input required maxLength={15} placeholder="Branch 15-Char GSTIN" value={branchForm.gstin} onChange={(e) => setBranchForm({ ...branchForm, gstin: e.target.value.toUpperCase() })} className="font-mono" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input placeholder="City" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} />
            <Input placeholder="Invoice Prefix (e.g. DL)" value={branchForm.seriesPrefix} onChange={(e) => setBranchForm({ ...branchForm, seriesPrefix: e.target.value.toUpperCase() })} className="font-mono" />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNewBranchOpen(false)}>Cancel</Button>
            <Button type="submit">Save Branch</Button>
          </div>
        </form>
      </Modal>

      {/* Invite Member Modal */}
      <Modal open={inviteOpen} onOpenChange={setInviteOpen} title="Invite Team Member">
        <form onSubmit={inviteMember} className="space-y-3">
          <Input required placeholder="Full Name" value={inviteForm.displayName} onChange={(e) => setInviteForm({ ...inviteForm, displayName: e.target.value })} />
          <Input required type="email" placeholder="Work Email" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} />
          <Select value={inviteForm.role} onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as OrgRole })}>
            {(['Admin', 'Accountant', 'Sales', 'Staff', 'Viewer'] as const).map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </Select>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setInviteOpen(false)}>Cancel</Button>
            <Button type="submit">Add Member</Button>
          </div>
        </form>
      </Modal>

      <UpiQrCustomizerModal
        open={qrModalOpen}
        onOpenChange={setQrModalOpen}
        org={workspace.organization}
        onSaved={onRefresh}
      />
    </div>
  );
};
