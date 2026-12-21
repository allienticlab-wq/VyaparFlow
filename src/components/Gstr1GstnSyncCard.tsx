import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Download,
  FileCheck2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { downloadBlob } from '../lib/export-utils.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatINR } from '../shared/gst.ts';
import type {
  GstnFilingStage,
  GstnGstr1Payload,
  GstnStatusResponse,
  GstnSyncAction,
  GstnValidationResult,
} from '../shared/gstn-gstr1.ts';
import { Button, Card, Input, Modal, TABLE_BODY, TABLE_HEAD_ROW, TABLE_ROW } from './ui/primitives.tsx';

interface SyncReceipt {
  action: 'save' | 'submit' | 'file';
  stage: GstnFilingStage;
  statusCode: '1' | 'PE' | 'ER';
  mode: 'sandbox' | 'live';
  fp: string;
  referenceId: string;
  ackNumber: string;
  payloadHash: string;
  processingMs: number;
  message: string;
}

const STAGE_ORDER: Record<GstnFilingStage, number> = {
  not_synced: 0,
  saved: 1,
  submitted: 2,
  filed: 3,
};

const STAGE_LABELS: Record<GstnFilingStage, string> = {
  not_synced: 'Not Synced',
  saved: 'Saved (RETSAVE)',
  submitted: 'Submitted',
  filed: 'Filed (EVC Verified)',
};

export const Gstr1GstnSyncCard: React.FC<{
  orgId: number;
  gstin: string;
  period: string;
  fp: string;
}> = ({ orgId, gstin, period, fp }) => {
  const [status, setStatus] = useState<GstnStatusResponse | null>(null);
  const [busyAction, setBusyAction] = useState<GstnSyncAction | null>(null);
  const [validation, setValidation] = useState<GstnValidationResult | null>(null);
  const [latestPayload, setLatestPayload] = useState<GstnGstr1Payload | null>(null);
  const [receipt, setReceipt] = useState<SyncReceipt | null>(null);
  const [evcModalOpen, setEvcModalOpen] = useState(false);
  const [evcOtp, setEvcOtp] = useState('');
  const [gstnUsername, setGstnUsername] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const resp = await authFetch('/api/reports/gstr1/gstn-status', { orgId });
      if (resp.ok) {
        const data = (await resp.json()) as GstnStatusResponse;
        setStatus(data);
        if (data.username) {
          setGstnUsername((prev) => prev || data.username);
        }
      }
    } catch {
      // Leave status null gracefully if offline
    }
  }, [orgId]);

  useEffect(() => {
    setValidation(null);
    setReceipt(null);
    setLatestPayload(null);
    fetchStatus();
  }, [orgId, period, fetchStatus]);

  const currentStage: GstnFilingStage = status?.latestStageByFp?.[fp] ?? 'not_synced';
  const stageIdx = STAGE_ORDER[currentStage];

  const runSync = async (action: GstnSyncAction, extra?: { evcOtp?: string; gstnUsername?: string }) => {
    setBusyAction(action);
    try {
      const resp = await authFetch('/api/reports/gstr1/gstn-sync', {
        method: 'POST',
        orgId,
        body: JSON.stringify({
          period,
          action,
          evcOtp: extra?.evcOtp,
          gstnUsername: extra?.gstnUsername,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data.validation) setValidation(data.validation as GstnValidationResult);
      if (data.gstnPayload) setLatestPayload(data.gstnPayload as GstnGstr1Payload);

      if (!resp.ok) {
        toast.error(data.error || `GSTN ${action} request failed`);
        return;
      }

      if (action === 'validate') {
        const v = data.validation as GstnValidationResult;
        if (v.valid) {
          toast.success(
            v.warnings.length > 0
              ? `Schema valid with ${v.warnings.length} warning(s) — ready to sync`
              : 'GSTR-1 schema validated with zero errors',
          );
        } else {
          toast.error(`${v.errors.length} blocking schema error(s) found`);
        }
        return;
      }

      setReceipt({
        action,
        stage: data.stage,
        statusCode: data.statusCode,
        mode: data.mode,
        fp: data.fp,
        referenceId: data.referenceId,
        ackNumber: data.ackNumber || '',
        payloadHash: data.payloadHash,
        processingMs: data.processingMs,
        message: data.message,
      });

      if (data.history) {
        setStatus((prev) =>
          prev
            ? { ...prev, history: data.history, latestStageByFp: data.latestStageByFp }
            : prev,
        );
      } else {
        fetchStatus();
      }

      if (action === 'file') {
        setEvcModalOpen(false);
        setEvcOtp('');
      }
      toast.success(data.message || `GSTR-1 ${action} completed`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to sync with GSTN');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPayload = () => {
    if (!latestPayload) return;
    downloadBlob(
      `GSTR1_GSTN_${gstin || 'UNREGISTERED'}_${fp}.json`,
      JSON.stringify(latestPayload, null, 2),
      'application/json',
    );
    toast.success('Downloaded GSTN v1.1 GSTR-1 payload');
  };

  const steps: Array<{ id: number; label: string; sub: string }> = [
    { id: 1, label: 'Validate Schema', sub: 'GSTIN, POS & HSN checks' },
    { id: 2, label: 'Save (RETSAVE)', sub: 'Upload to GSTN Sandbox' },
    { id: 3, label: 'Submit Summary', sub: 'Freeze return draft' },
    { id: 4, label: 'File (EVC OTP)', sub: 'Generate ACK number' },
  ];

  const modeLabel = status?.mode === 'live' ? 'Live GSP Gateway' : 'GSTN Sandbox API';

  return (
    <Card className="overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CloudUpload className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Direct GSTN Return Sync — GSTR-1
            </h3>
            <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
              {modeLabel}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                currentStage === 'filed'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : currentStage === 'submitted' || currentStage === 'saved'
                    ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300'
                    : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {STAGE_LABELS[currentStage]}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Endpoint: <span className="font-mono">{status?.endpointLabel || 'GSTN Taxpayer API v1.1 Sandbox'}</span> · Return Period:{' '}
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{fp}</span>
            {' · '}
            <span className={status?.tokenActive ? 'text-emerald-600 dark:text-emerald-400 font-medium' : ''}>
              {status?.tokenActive ? 'Auth Token Active' : 'No Active Auth Token (Settings → GSTN Sandbox)'}
            </span>
          </p>
        </div>

        <Button size="sm" variant="ghost" onClick={fetchStatus} className="h-8 text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </Button>
      </div>

      <div className="p-5 space-y-5">
        {/* 4-Step Filing Progress */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {steps.map((s) => {
            const completed =
              (s.id === 1 && (Boolean(validation?.valid) || stageIdx >= 1)) ||
              (s.id === 2 && stageIdx >= 1) ||
              (s.id === 3 && stageIdx >= 2) ||
              (s.id === 4 && stageIdx >= 3);
            return (
              <div
                key={s.id}
                className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                  completed
                    ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25'
                    : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-800/30'
                }`}
              >
                <div
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    completed
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {s.id}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{s.label}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{s.sub}</div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busyAction !== null}
            onClick={() => runSync('validate')}
          >
            {busyAction === 'validate' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>Validate Schema</span>
          </Button>

          <Button
            size="sm"
            variant="primary"
            disabled={busyAction !== null}
            onClick={() => runSync('save')}
          >
            {busyAction === 'save' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )}
            <span>Sync to GSTN (RETSAVE)</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={busyAction !== null || stageIdx < 1}
            onClick={() => runSync('submit')}
          >
            {busyAction === 'submit' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Lock className="h-3.5 w-3.5" />
            )}
            <span>Submit Summary</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={busyAction !== null || stageIdx < 1}
            onClick={() => setEvcModalOpen(true)}
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            <span>File with EVC OTP</span>
          </Button>

          {latestPayload && (
            <Button size="sm" variant="ghost" onClick={handleDownloadPayload}>
              <Download className="h-3.5 w-3.5" />
              <span>Download GSTN JSON</span>
            </Button>
          )}
        </div>

        {/* Receipt Banner */}
        {receipt && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>{receipt.message}</span>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] opacity-90">
              <span>REF: {receipt.referenceId}</span>
              {receipt.ackNumber && <span>ACK: {receipt.ackNumber}</span>}
              <span>STATUS: {receipt.statusCode}</span>
              <span>SHA-256: {receipt.payloadHash.slice(0, 14)}…</span>
              <span>{receipt.processingMs}ms</span>
            </div>
          </div>
        )}

        {/* Validation Issues */}
        {validation && (validation.errors.length > 0 || validation.warnings.length > 0) && (
          <div className="space-y-2">
            {validation.errors.map((err, i) => (
              <div
                key={`e-${i}`}
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                <div>
                  <span className="font-mono font-semibold uppercase">{err.section}</span>{' '}
                  <span className="font-mono">({err.reference})</span>: {err.message}
                </div>
              </div>
            ))}
            {validation.warnings.map((w, i) => (
              <div
                key={`w-${i}`}
                className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <span className="font-mono font-semibold uppercase">{w.section}</span>{' '}
                  <span className="font-mono">({w.reference})</span>: {w.message}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Persisted Sync History */}
        <div className="rounded-xl border border-slate-200 overflow-hidden dark:border-slate-800">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200">
            <span>GSTN Filing &amp; Sync Log</span>
            <span className="font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              {status?.history.length ?? 0} event(s)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Period (FP)</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Action</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Mode</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Reference / ACK</th>
                  <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Taxable</th>
                  <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">Tax</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Status</th>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">By</th>
                </tr>
              </thead>
              <tbody className={TABLE_BODY}>
                {(status?.history || []).map((row) => (
                  <tr key={row.id} className={TABLE_ROW}>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold whitespace-nowrap">{row.fp}</td>
                    <td className="px-4 py-2.5 uppercase font-mono text-[11px] whitespace-nowrap">
                      {row.action === 'save' ? 'RETSAVE' : row.action === 'submit' ? 'RETSUBMIT' : 'RETFILE'}
                    </td>
                    <td className="px-4 py-2.5 capitalize whitespace-nowrap">{row.mode}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">
                      {row.ackNumber || `${row.referenceId.slice(0, 13)}…`}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                      {formatINR(row.totalTaxable)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                      {formatINR(row.totalTax)}
                    </td>
                    <td
                      className={`px-4 py-2.5 font-medium whitespace-nowrap ${
                        row.statusCode === '1'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : row.statusCode === 'PE'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {row.statusCode === '1' ? 'Processed' : row.statusCode === 'PE' ? 'Processed w/ Warn' : 'Error'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {row.actorEmail}
                    </td>
                  </tr>
                ))}
                {(!status || status.history.length === 0) && (
                  <tr>
                    <td colSpan={9} className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No GSTR-1 sandbox sync events recorded yet. Click &ldquo;Sync to GSTN (RETSAVE)&rdquo; to push this period.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* EVC OTP Filing Modal */}
      <Modal
        open={evcModalOpen}
        onOpenChange={setEvcModalOpen}
        title="File GSTR-1 with EVC OTP"
        description={`Verify and file return period ${fp} for GSTIN ${gstin || '—'}.`}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSync('file', { evcOtp, gstnUsername });
          }}
          className="mt-3 space-y-3"
        >
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              GSTN Portal Username (Optional)
            </label>
            <Input
              value={gstnUsername}
              onChange={(e) => setGstnUsername(e.target.value)}
              placeholder="e.g. business_gstn_user"
              className="mt-1 font-mono text-xs"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
              6-Digit EVC OTP
            </label>
            <Input
              required
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              value={evcOtp}
              onChange={(e) => setEvcOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="mt-1 font-mono tracking-widest text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              In Sandbox mode, enter any 6-digit code to simulate EVC verification and generate an ACK number.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEvcModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busyAction === 'file' || evcOtp.length !== 6}>
              {busyAction === 'file' ? 'Filing…' : 'Verify & File GSTR-1'}
            </Button>
          </div>
        </form>
      </Modal>
    </Card>
  );
};
