import { getStateByCode, round2, validateGSTIN } from './gst.ts';

export type GstnSyncAction = 'validate' | 'save' | 'submit' | 'file';

export type GstnFilingStage = 'not_synced' | 'saved' | 'submitted' | 'filed';

export interface GstnValidationIssue {
  severity: 'error' | 'warning';
  section: 'profile' | 'b2b' | 'b2cs' | 'cdnr' | 'exp' | 'hsn';
  reference: string;
  message: string;
}

export interface GstnGstr1Payload {
  gstin: string;
  fp: string;
  gt: number;
  cur_gt: number;
  b2b: Array<{
    ctin: string;
    inv: Array<{
      inum: string;
      idt: string; // DD-MM-YYYY
      val: number;
      pos: string;
      rchrg: 'Y' | 'N';
      inv_typ: 'R' | 'SEZWP' | 'SEZWOP' | 'DE';
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }>;
  }>;
  b2cs: Array<{
    sply_ty: 'INTRA' | 'INTER';
    pos: string;
    typ: 'OE';
    txval: number;
    camt: number;
    samt: number;
    iamt: number;
    csamt: number;
  }>;
  cdnr: Array<{
    ctin: string;
    nt: Array<{
      nt_num: string;
      nt_dt: string;
      ntty: 'C' | 'D';
      val: number;
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }>;
  }>;
  exp: Array<{
    exp_typ: 'WPAY' | 'WOPAY';
    inv: Array<{
      inum: string;
      idt: string;
      val: number;
      txval: number;
      iamt: number;
    }>;
  }>;
  hsn: {
    data: Array<{
      num: number;
      hsn_sc: string;
      uqc: string;
      qty: number;
      val: number;
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
    }>;
  };
}

export interface GstnValidationResult {
  valid: boolean;
  errors: GstnValidationIssue[];
  warnings: GstnValidationIssue[];
  stats: {
    b2bCount: number;
    b2csCount: number;
    cdnrCount: number;
    expCount: number;
    hsnCount: number;
    totalTaxable: number;
    totalTax: number;
  };
}

export interface GstnSyncHistoryEntry {
  id: number;
  period: string;
  fp: string;
  action: 'save' | 'submit' | 'file';
  stage: GstnFilingStage;
  statusCode: '1' | 'PE' | 'ER';
  referenceId: string;
  ackNumber: string;
  mode: 'sandbox' | 'live';
  payloadHash: string;
  actorEmail: string;
  createdAt: string;
  b2bCount: number;
  b2csCount: number;
  cdnrCount: number;
  hsnCount: number;
  totalTaxable: number;
  totalTax: number;
  warningCount: number;
  message: string;
}

export interface GstnStatusResponse {
  mode: 'sandbox' | 'live';
  configured: boolean;
  tokenActive: boolean;
  tokenExpiresAt: string | null;
  username: string;
  endpointLabel: string;
  latestStageByFp: Record<string, GstnFilingStage>;
  history: GstnSyncHistoryEntry[];
}

export interface GstnAuthLogEntry {
  id: number;
  action: string;
  mode: 'sandbox' | 'live';
  status: 'ok' | 'failed' | 'pending_otp' | 'simulated' | 'revoked';
  endpointUsed: string;
  httpStatus: number | null;
  latencyMs: number;
  tokenMasked: string;
  actorEmail: string;
  createdAt: string;
  message: string;
}

export interface GstnSettingsResponse {
  gstnEnabled: boolean;
  gstnMode: 'sandbox' | 'live';
  gstnBaseUrl: string;
  gstnUsername: string;
  gstnClientId: string;
  hasGstnClientSecret: boolean;
  gstnClientSecretMasked: string;
  hasGstnAppKey: boolean;
  gstnAppKeyMasked: string;
  hasGstnAuthToken: boolean;
  gstnAuthTokenMasked: string;
  gstnTokenActive: boolean;
  gstnTokenExpiresAt: string | null;
  gstnLastAuthStatus: string;
  gstnLastAuthAt: string | null;
  gstnLastAuthMessage: string;
  gstnLastAuthLatencyMs: number;
  orgGstin: string;
  orgStateCode: string;
  usingEnvFallback: boolean;
  authHistory: GstnAuthLogEntry[];
}

function formatGstnDate(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
}

export function buildGstnGstr1Payload(params: {
  gstin: string;
  stateCode: string;
  fp: string;
  invoices: Array<{
    id: number;
    invoiceNumber: string;
    partyId: number;
    issueDate: string;
    placeOfSupplyCode: string;
    supplyType: string;
    isRcm: boolean;
    taxableSubtotal: number;
    cgstTotal: number;
    sgstTotal: number;
    utgstTotal: number;
    igstTotal: number;
    cessTotal: number;
    grandTotal: number;
  }>;
  parties: Array<{ id: number; gstin?: string | null }>;
  notes: Array<{
    noteNumber: string;
    partyId: number;
    kind: string;
    issueDate: string;
    placeOfSupplyCode: string;
    subtotal: number;
    totalTax: number;
    grandTotal: number;
  }>;
  hsnRows: Array<{
    hsnSac: string;
    qty: number;
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    cess: number;
  }>;
}): GstnGstr1Payload {
  const partyMap = new Map(params.parties.map((p) => [p.id, p]));
  const orgState = (params.stateCode || '29').trim().padStart(2, '0');
  const orgGstin = (params.gstin || '').trim().toUpperCase();

  // Group B2B invoices by receiver CTIN
  const b2bMap = new Map<string, GstnGstr1Payload['b2b'][number]['inv']>();
  const b2csMap = new Map<string, GstnGstr1Payload['b2cs'][number]>();
  const expWpay: GstnGstr1Payload['exp'][number]['inv'] = [];
  const expWopay: GstnGstr1Payload['exp'][number]['inv'] = [];

  let grossTurnover = 0;

  for (const inv of params.invoices) {
    grossTurnover = round2(grossTurnover + (inv.grandTotal || 0));
    const party = partyMap.get(inv.partyId);
    const ctin = (party?.gstin || '').trim().toUpperCase();
    const pos = (inv.placeOfSupplyCode || orgState).trim().padStart(2, '0');
    const sgstPlusUt = round2((inv.sgstTotal || 0) + (inv.utgstTotal || 0));

    if (inv.supplyType.startsWith('export')) {
      const target = inv.supplyType === 'export_without_lut' ? expWpay : expWopay;
      target.push({
        inum: inv.invoiceNumber,
        idt: formatGstnDate(inv.issueDate),
        val: round2(inv.grandTotal || 0),
        txval: round2(inv.taxableSubtotal || 0),
        iamt: round2(inv.igstTotal || 0),
      });
      continue;
    }

    if (ctin) {
      const invTyp: 'R' | 'SEZWP' | 'SEZWOP' | 'DE' =
        inv.supplyType === 'sez_without_lut'
          ? 'SEZWP'
          : inv.supplyType === 'sez_with_lut'
            ? 'SEZWOP'
            : inv.supplyType === 'deemed_export'
              ? 'DE'
              : 'R';
      const arr = b2bMap.get(ctin) ?? [];
      arr.push({
        inum: inv.invoiceNumber,
        idt: formatGstnDate(inv.issueDate),
        val: round2(inv.grandTotal || 0),
        pos,
        rchrg: inv.isRcm ? 'Y' : 'N',
        inv_typ: invTyp,
        txval: round2(inv.taxableSubtotal || 0),
        iamt: round2(inv.igstTotal || 0),
        camt: round2(inv.cgstTotal || 0),
        samt: sgstPlusUt,
        csamt: round2(inv.cessTotal || 0),
      });
      b2bMap.set(ctin, arr);
    } else {
      const splyTy: 'INTRA' | 'INTER' = pos === orgState ? 'INTRA' : 'INTER';
      const key = `${splyTy}|${pos}`;
      const row = b2csMap.get(key) ?? {
        sply_ty: splyTy,
        pos,
        typ: 'OE' as const,
        txval: 0,
        camt: 0,
        samt: 0,
        iamt: 0,
        csamt: 0,
      };
      row.txval = round2(row.txval + (inv.taxableSubtotal || 0));
      row.camt = round2(row.camt + (inv.cgstTotal || 0));
      row.samt = round2(row.samt + sgstPlusUt);
      row.iamt = round2(row.iamt + (inv.igstTotal || 0));
      row.csamt = round2(row.csamt + (inv.cessTotal || 0));
      b2csMap.set(key, row);
    }
  }

  // Group CDNR notes by receiver CTIN
  const cdnrMap = new Map<string, GstnGstr1Payload['cdnr'][number]['nt']>();
  for (const n of params.notes) {
    const party = partyMap.get(n.partyId);
    const ctin = (party?.gstin || '').trim().toUpperCase();
    if (!ctin) continue;
    const pos = (n.placeOfSupplyCode || orgState).trim().padStart(2, '0');
    const isInter = pos !== orgState;
    const totalTax = round2(n.totalTax || 0);
    const camt = isInter ? 0 : round2(totalTax / 2);
    const samt = isInter ? 0 : round2(totalTax - camt);
    const iamt = isInter ? totalTax : 0;

    const list = cdnrMap.get(ctin) ?? [];
    list.push({
      nt_num: n.noteNumber,
      nt_dt: formatGstnDate(n.issueDate),
      ntty: n.kind === 'credit_note' ? 'C' : 'D',
      val: round2(n.grandTotal || 0),
      txval: round2(n.subtotal || 0),
      iamt,
      camt,
      samt,
      csamt: 0,
    });
    cdnrMap.set(ctin, list);
  }

  const exp: GstnGstr1Payload['exp'] = [];
  if (expWpay.length > 0) exp.push({ exp_typ: 'WPAY', inv: expWpay });
  if (expWopay.length > 0) exp.push({ exp_typ: 'WOPAY', inv: expWopay });

  return {
    gstin: orgGstin,
    fp: params.fp,
    gt: grossTurnover,
    cur_gt: grossTurnover,
    b2b: Array.from(b2bMap.entries()).map(([ctin, inv]) => ({ ctin, inv })),
    b2cs: Array.from(b2csMap.values()),
    cdnr: Array.from(cdnrMap.entries()).map(([ctin, nt]) => ({ ctin, nt })),
    exp,
    hsn: {
      data: params.hsnRows.map((h, i) => ({
        num: i + 1,
        hsn_sc: h.hsnSac || '9999',
        uqc: 'PCS',
        qty: round2(h.qty || 0),
        val: round2((h.taxable || 0) + (h.cgst || 0) + (h.sgst || 0) + (h.igst || 0) + (h.cess || 0)),
        txval: round2(h.taxable || 0),
        iamt: round2(h.igst || 0),
        camt: round2(h.cgst || 0),
        samt: round2(h.sgst || 0),
        csamt: round2(h.cess || 0),
      })),
    },
  };
}

export function validateGstr1ForGstn(payload: GstnGstr1Payload): GstnValidationResult {
  const errors: GstnValidationIssue[] = [];
  const warnings: GstnValidationIssue[] = [];

  const supplierCheck = validateGSTIN(payload.gstin);
  if (!supplierCheck.valid) {
    errors.push({
      severity: 'error',
      section: 'profile',
      reference: payload.gstin || 'GSTIN',
      message: `Invalid supplier GSTIN: ${supplierCheck.error || '15-character Mod-36 checksum required.'}`,
    });
  }

  if (!/^(0[1-9]|1[0-2])\d{4}$/.test(payload.fp)) {
    errors.push({
      severity: 'error',
      section: 'profile',
      reference: payload.fp || 'FP',
      message: 'Return period (fp) must be in MMYYYY format (e.g. 122026).',
    });
  }

  let b2bCount = 0;
  let totalTaxable = 0;
  let totalTax = 0;

  for (const group of payload.b2b) {
    const ctinCheck = validateGSTIN(group.ctin);
    if (!ctinCheck.valid) {
      warnings.push({
        severity: 'warning',
        section: 'b2b',
        reference: group.ctin,
        message: `Buyer GSTIN "${group.ctin}" failed checksum check (${ctinCheck.error || 'invalid'}).`,
      });
    }
    for (const inv of group.inv) {
      b2bCount++;
      totalTaxable = round2(totalTaxable + inv.txval);
      totalTax = round2(totalTax + inv.iamt + inv.camt + inv.samt + inv.csamt);

      if (inv.inum.length > 16) {
        errors.push({
          severity: 'error',
          section: 'b2b',
          reference: inv.inum,
          message: `Invoice number exceeds GSTN 16-character limit (${inv.inum.length} chars).`,
        });
      }
      if (!getStateByCode(inv.pos)) {
        errors.push({
          severity: 'error',
          section: 'b2b',
          reference: inv.inum,
          message: `Invalid Place of Supply state code "${inv.pos}".`,
        });
      }
      if (inv.val <= 0) {
        warnings.push({
          severity: 'warning',
          section: 'b2b',
          reference: inv.inum,
          message: 'Invoice value is zero or negative.',
        });
      }
    }
  }

  for (const row of payload.b2cs) {
    totalTaxable = round2(totalTaxable + row.txval);
    totalTax = round2(totalTax + row.iamt + row.camt + row.samt + row.csamt);
    if (!getStateByCode(row.pos)) {
      errors.push({
        severity: 'error',
        section: 'b2cs',
        reference: `POS ${row.pos}`,
        message: `Invalid B2CS Place of Supply code "${row.pos}".`,
      });
    }
  }

  let cdnrCount = 0;
  for (const group of payload.cdnr) {
    for (const nt of group.nt) {
      cdnrCount++;
      if (nt.nt_num.length > 16) {
        errors.push({
          severity: 'error',
          section: 'cdnr',
          reference: nt.nt_num,
          message: `Note number exceeds GSTN 16-character limit (${nt.nt_num.length} chars).`,
        });
      }
    }
  }

  let expCount = 0;
  for (const g of payload.exp) {
    for (const inv of g.inv) {
      expCount++;
      totalTaxable = round2(totalTaxable + inv.txval);
      totalTax = round2(totalTax + inv.iamt);
    }
  }

  for (const h of payload.hsn.data) {
    if (!/^\d{4,8}$/.test((h.hsn_sc || '').trim())) {
      warnings.push({
        severity: 'warning',
        section: 'hsn',
        reference: h.hsn_sc || 'HSN',
        message: `HSN/SAC "${h.hsn_sc}" should be 4–8 numeric digits for Table 12.`,
      });
    }
  }

  if (b2bCount === 0 && payload.b2cs.length === 0 && expCount === 0 && cdnrCount === 0) {
    warnings.push({
      severity: 'warning',
      section: 'profile',
      reference: payload.fp,
      message: 'No outward invoices or notes in this period (eligible for Nil GSTR-1 filing).',
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    stats: {
      b2bCount,
      b2csCount: payload.b2cs.length,
      cdnrCount,
      expCount,
      hsnCount: payload.hsn.data.length,
      totalTaxable,
      totalTax,
    },
  };
}
