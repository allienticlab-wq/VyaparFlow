import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getStateByCode } from '../shared/gst.ts';
import {
  buildLedgerFilename,
  formatIndianAmount,
  formatLedgerDate,
  type PartyLedgerStatement,
} from '../shared/party-ledger.ts';
import type { Organization } from '../types/app.ts';

type RGB = [number, number, number];

const DEFAULT_BRAND_HEX = '#4f46e5';

function hexToRgb(hex: string | undefined): RGB {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [79, 70, 229]; // indigo-600
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixWithWhite(rgb: RGB, ratio: number): RGB {
  return [
    Math.round(rgb[0] + (255 - rgb[0]) * ratio),
    Math.round(rgb[1] + (255 - rgb[1]) * ratio),
    Math.round(rgb[2] + (255 - rgb[2]) * ratio),
  ];
}

function formatBalWithSuffix(amount: number): string {
  const formatted = formatIndianAmount(amount);
  if (Math.abs(amount) < 0.005) return `Rs. 0.00`;
  return `Rs. ${formatted} ${amount > 0 ? 'Dr' : 'Cr'}`;
}

function isSafeLogoUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return false;
}

async function loadLogoAsPngDataUrl(
  url: string,
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  if (!isSafeLogoUrl(url)) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = window.setTimeout(() => resolve(null), 4000);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;
        if (!naturalW || !naturalH) {
          resolve(null);
          return;
        }
        const maxDim = 320;
        const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(naturalW * scale));
        canvas.height = Math.max(1, Math.round(naturalH * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL('image/png'),
          width: canvas.width,
          height: canvas.height,
        });
      } catch {
        // Cross-origin tainted canvas fallback
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(null);
    };

    img.src = url;
  });
}

function getOrgInitials(name: string): string {
  const words = (name || 'VF').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0]![0] || ''}${words[1]![0] || ''}`.toUpperCase();
  }
  return (words[0] || 'VF').slice(0, 2).toUpperCase();
}

export async function generatePartyLedgerPdfDoc(
  organization: Organization,
  statement: PartyLedgerStatement,
): Promise<jsPDF> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const brandRgb = hexToRgb(organization.brandColor || DEFAULT_BRAND_HEX);
  const brandTint = mixWithWhite(brandRgb, 0.92);
  const brandBorder = mixWithWhite(brandRgb, 0.72);
  const slate900: RGB = [15, 23, 42];
  const slate700: RGB = [51, 65, 85];
  const slate500: RGB = [100, 116, 139];
  const slate200: RGB = [226, 232, 240];
  const slate50: RGB = [248, 250, 252];
  const emerald700: RGB = [4, 120, 87];
  const rose700: RGB = [190, 18, 60];

  // Top brand stripe
  doc.setFillColor(...brandRgb);
  doc.rect(0, 0, pageWidth, 4.5, 'F');

  // Header left: Logo or monogram badge + Org info
  let cursorY = 13;
  const orgDisplayName = organization.legalName || organization.name || 'VyaparFlow Business';
  const logoResult = organization.logoUrl ? await loadLogoAsPngDataUrl(organization.logoUrl) : null;

  let textStartX = margin;
  if (logoResult) {
    const maxBoxW = 24;
    const maxBoxH = 18;
    const ratio = Math.min(maxBoxW / logoResult.width, maxBoxH / logoResult.height);
    const drawW = logoResult.width * ratio;
    const drawH = logoResult.height * ratio;
    doc.addImage(logoResult.dataUrl, 'PNG', margin, cursorY, drawW, drawH, undefined, 'FAST');
    textStartX = margin + drawW + 4.5;
  } else {
    doc.setFillColor(...brandRgb);
    doc.roundedRect(margin, cursorY, 13, 13, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(getOrgInitials(orgDisplayName), margin + 6.5, cursorY + 8.3, { align: 'center' });
    textStartX = margin + 17;
  }

  const orgColWidth = 96;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...slate900);
  const nameLines = doc.splitTextToSize(orgDisplayName, orgColWidth);
  doc.text(nameLines, textStartX, cursorY + 4.5);
  let orgY = cursorY + 4.5 + (nameLines.length - 1) * 4.8 + 4.3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...slate700);

  const orgState = getStateByCode(organization.stateCode);
  const addressParts = [
    organization.address,
    [organization.city, organization.pincode].filter(Boolean).join(' - '),
    orgState ? `${orgState.name} (${orgState.code})` : '',
  ].filter(Boolean);
  if (addressParts.length > 0) {
    const addrLines = doc.splitTextToSize(addressParts.join(', '), orgColWidth);
    doc.text(addrLines, textStartX, orgY);
    orgY += addrLines.length * 3.3;
  }

  const taxMeta = [
    organization.gstin ? `GSTIN: ${organization.gstin}` : '',
    organization.pan ? `PAN: ${organization.pan}` : '',
  ]
    .filter(Boolean)
    .join('  |  ');
  if (taxMeta) {
    doc.setFont('helvetica', 'bold');
    doc.text(taxMeta, textStartX, orgY);
    doc.setFont('helvetica', 'normal');
    orgY += 3.4;
  }

  const contactMeta = [
    organization.phone ? `Tel: ${organization.phone}` : '',
    organization.email || '',
    organization.website || '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  if (contactMeta) {
    const cLines = doc.splitTextToSize(contactMeta, orgColWidth);
    doc.setTextColor(...slate500);
    doc.text(cLines, textStartX, orgY);
    orgY += cLines.length * 3.3;
  }

  // Header right: Statement title & metadata box
  const rightX = pageWidth - margin;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(...brandRgb);
  doc.text('ACCOUNT STATEMENT', rightX, cursorY + 4.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...slate500);
  doc.text('PARTY LEDGER & TRANSACTION HISTORY', rightX, cursorY + 9, { align: 'right' });

  const metaBoxW = 62;
  const metaBoxX = rightX - metaBoxW;
  const metaBoxY = cursorY + 12.2;
  doc.setFillColor(...brandTint);
  doc.setDrawColor(...brandBorder);
  doc.setLineWidth(0.25);
  doc.roundedRect(metaBoxX, metaBoxY, metaBoxW, 14.5, 1.8, 1.8, 'FD');

  doc.setFontSize(7.2);
  doc.setTextColor(...slate500);
  doc.text('Statement Period', metaBoxX + 3, metaBoxY + 4.6);
  doc.text('Generated On', metaBoxX + 3, metaBoxY + 8.8);
  doc.text('Currency', metaBoxX + 3, metaBoxY + 12.7);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...slate900);
  doc.text(statement.periodLabel, metaBoxX + metaBoxW - 3, metaBoxY + 4.6, { align: 'right' });
  const generatedStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.text(generatedStr, metaBoxX + metaBoxW - 3, metaBoxY + 8.8, { align: 'right' });
  doc.text('INR (Rs.)', metaBoxX + metaBoxW - 3, metaBoxY + 12.7, { align: 'right' });

  cursorY = Math.max(orgY, metaBoxY + 14.5) + 5;

  // Hairline divider
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.35);
  doc.line(margin, cursorY, rightX, cursorY);
  cursorY += 4.5;

  // Two-column card row: Party Details (left) + Account Summary (right)
  const gap = 5;
  const leftCardW = contentWidth * 0.56 - gap / 2;
  const rightCardW = contentWidth * 0.44 - gap / 2;
  const rightCardX = margin + leftCardW + gap;
  const cardH = 31;

  // Party card
  doc.setFillColor(...slate50);
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, cursorY, leftCardW, cardH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...brandRgb);
  doc.text('STATEMENT FOR', margin + 3.5, cursorY + 4.6);

  const party = statement.party;
  const partyTitle = party.companyName || party.name;
  doc.setFontSize(10.2);
  doc.setTextColor(...slate900);
  doc.text(doc.splitTextToSize(partyTitle, leftCardW - 7)[0] || partyTitle, margin + 3.5, cursorY + 9.4);

  let py = cursorY + 13.4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...slate700);
  if (party.companyName && party.name && party.companyName !== party.name) {
    doc.text(`Attn: ${party.name}`, margin + 3.5, py);
    py += 3.4;
  }
  const pState = getStateByCode(party.stateCode);
  const pTax = `GSTIN: ${party.gstin || 'Unregistered'}${pState ? `  ·  State: ${pState.name} (${pState.code})` : ''}`;
  doc.text(doc.splitTextToSize(pTax, leftCardW - 7)[0] || pTax, margin + 3.5, py);
  py += 3.4;

  if (party.billingAddress) {
    const pAddrLines = doc.splitTextToSize(party.billingAddress.replace(/\n+/g, ', '), leftCardW - 7);
    doc.text(pAddrLines.slice(0, 2), margin + 3.5, py);
    py += Math.min(2, pAddrLines.length) * 3.2;
  }

  const pContact = [party.email, party.phone, `Terms: Net ${party.paymentTermsDays}d`].filter(Boolean).join('  ·  ');
  doc.setTextColor(...slate500);
  doc.text(doc.splitTextToSize(pContact, leftCardW - 7)[0] || pContact, margin + 3.5, cursorY + cardH - 3);

  // Summary card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(...brandBorder);
  doc.setLineWidth(0.3);
  doc.roundedRect(rightCardX, cursorY, rightCardW, cardH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(...brandRgb);
  doc.text('ACCOUNT SUMMARY', rightCardX + 3.5, cursorY + 4.6);

  const summaryRows: Array<{ label: string; value: string; color: RGB }> = [
    { label: 'Opening Balance', value: formatBalWithSuffix(statement.openingBalance), color: slate900 },
    { label: 'Total Debits (Billed)', value: `Rs. ${formatIndianAmount(statement.totalDebits)}`, color: slate900 },
    { label: 'Total Credits (Settled)', value: `Rs. ${formatIndianAmount(statement.totalCredits)}`, color: emerald700 },
  ];

  let sy = cursorY + 9.8;
  doc.setFontSize(7.6);
  for (const row of summaryRows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(...slate500);
    doc.text(row.label, rightCardX + 3.5, sy);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...row.color);
    doc.text(row.value, rightCardX + rightCardW - 3.5, sy, { align: 'right' });
    sy += 4.9;
  }

  // Highlighted closing balance strip inside summary card
  const closingBarY = cursorY + cardH - 8.8;
  doc.setFillColor(...brandTint);
  doc.roundedRect(rightCardX + 1.8, closingBarY, rightCardW - 3.6, 7.2, 1.3, 1.3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...brandRgb);
  doc.text(
    statement.closingBalance > 0
      ? 'Closing Due'
      : statement.closingBalance < 0
        ? 'Closing Credit'
        : 'Closing Balance',
    rightCardX + 4,
    closingBarY + 4.8,
  );
  doc.setFontSize(8.4);
  doc.setTextColor(...(statement.closingBalance > 0 ? brandRgb : emerald700));
  doc.text(formatBalWithSuffix(statement.closingBalance), rightCardX + rightCardW - 4, closingBarY + 4.8, {
    align: 'right',
  });

  cursorY += cardH + 4.5;

  // Optional Aging Strip if party has open unpaid invoices
  const totalOpenAging = statement.aging.current + statement.aging.totalOverdue;
  if (totalOpenAging > 0) {
    const agingBoxH = 12.5;
    const buckets: Array<{ label: string; value: number; highlight?: boolean }> = [
      { label: 'CURRENT (NOT DUE)', value: statement.aging.current },
      { label: '1 - 30 DAYS', value: statement.aging.days1to30, highlight: statement.aging.days1to30 > 0 },
      { label: '31 - 60 DAYS', value: statement.aging.days31to60, highlight: statement.aging.days31to60 > 0 },
      { label: '61 - 90 DAYS', value: statement.aging.days61to90, highlight: statement.aging.days61to90 > 0 },
      { label: '90+ DAYS', value: statement.aging.days90Plus, highlight: statement.aging.days90Plus > 0 },
    ];
    const colW = contentWidth / buckets.length;
    doc.setFillColor(...slate50);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.25);
    doc.roundedRect(margin, cursorY, contentWidth, agingBoxH, 1.8, 1.8, 'FD');

    buckets.forEach((b, i) => {
      const bx = margin + i * colW;
      if (i > 0) {
        doc.setDrawColor(...slate200);
        doc.line(bx, cursorY + 2, bx, cursorY + agingBoxH - 2);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.9);
      doc.setTextColor(...slate500);
      doc.text(b.label, bx + colW / 2, cursorY + 4.6, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...(b.highlight ? rose700 : slate900));
      doc.text(`Rs. ${formatIndianAmount(b.value)}`, bx + colW / 2, cursorY + 9.4, { align: 'center' });
    });

    cursorY += agingBoxH + 4.5;
  }

  // Transaction table
  const tableBody = statement.rows.map((r) => [
    r.date === '—' ? '—' : formatLedgerDate(r.date),
    r.typeLabel,
    r.particulars,
    r.reference || '—',
    r.debit > 0 ? formatIndianAmount(r.debit) : '—',
    r.credit > 0 ? formatIndianAmount(r.credit) : '—',
    formatBalWithSuffix(r.balance).replace('Rs. ', ''),
  ]);

  if (statement.entryCount === 0) {
    tableBody.push([
      '—',
      '—',
      'No transactions recorded in this period.',
      '—',
      '—',
      '—',
      '—',
    ]);
  }

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin, bottom: 20 },
    head: [['Date', 'Type', 'Particulars', 'Reference', 'Debit (Rs.)', 'Credit (Rs.)', 'Balance (Rs.)']],
    body: tableBody,
    foot: [[
      '',
      'Totals',
      `Closing Balance (${statement.closingBalance > 0 ? 'Receivable Dr' : statement.closingBalance < 0 ? 'Advance Cr' : 'Settled'})`,
      `${statement.entryCount} txn${statement.entryCount === 1 ? '' : 's'}`,
      formatIndianAmount(statement.totalDebits),
      formatIndianAmount(statement.totalCredits),
      formatBalWithSuffix(statement.closingBalance).replace('Rs. ', ''),
    ]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 7.4,
      cellPadding: { top: 2.3, bottom: 2.3, left: 2.2, right: 2.2 },
      textColor: slate700,
      lineColor: slate200,
      lineWidth: 0.2,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: brandRgb,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.2,
      cellPadding: { top: 2.8, bottom: 2.8, left: 2.2, right: 2.2 },
    },
    footStyles: {
      fillColor: brandTint,
      textColor: slate900,
      fontStyle: 'bold',
      fontSize: 7.5,
      cellPadding: { top: 2.8, bottom: 2.8, left: 2.2, right: 2.2 },
      lineColor: brandBorder,
      lineWidth: 0.3,
    },
    alternateRowStyles: {
      fillColor: [251, 252, 254],
    },
    columnStyles: {
      0: { cellWidth: 20, textColor: slate500 },
      1: { cellWidth: 19, fontStyle: 'bold' },
      2: { cellWidth: 46, textColor: slate900 },
      3: { cellWidth: 31, fontSize: 6.9, textColor: slate500 },
      4: { cellWidth: 21, halign: 'right' },
      5: { cellWidth: 21, halign: 'right', textColor: emerald700 },
      6: { cellWidth: 24, halign: 'right', fontStyle: 'bold', textColor: slate900 },
    },
    didParseCell(hook) {
      if (hook.section === 'body' && hook.row.index === 0) {
        hook.cell.styles.fillColor = slate50;
        hook.cell.styles.fontStyle = 'bold';
        hook.cell.styles.textColor = slate900;
      }
      if (hook.section === 'body' && statement.entryCount === 0 && hook.row.index === 1) {
        hook.cell.styles.fontStyle = 'italic';
        hook.cell.styles.textColor = slate500;
      }
      if (hook.section === 'head' && hook.column.index >= 4) {
        hook.cell.styles.halign = 'right';
      }
      if (hook.section === 'foot' && hook.column.index >= 4) {
        hook.cell.styles.halign = 'right';
      }
      if (hook.section === 'foot' && hook.column.index === 5) {
        hook.cell.styles.textColor = emerald700;
      }
      if (hook.section === 'foot' && hook.column.index === 6) {
        hook.cell.styles.textColor = statement.closingBalance > 0 ? brandRgb : emerald700;
      }
    },
  });

  // Position bottom payment / signatory section safely
  const autoTableDoc = doc as jsPDF & { lastAutoTable?: { finalY: number } };
  let afterTableY = (autoTableDoc.lastAutoTable?.finalY ?? cursorY + 40) + 7;
  const neededBottomH = 38;
  if (afterTableY + neededBottomH > pageHeight - 16) {
    doc.addPage();
    // Brand stripe on continuation page
    doc.setFillColor(...brandRgb);
    doc.rect(0, 0, pageWidth, 3, 'F');
    afterTableY = 16;
  }

  const bank = organization.bankDetails;
  const hasBankInfo = Boolean(
    bank?.bankName || bank?.accountNo || bank?.ifsc || organization.upiVpa,
  );

  // Payment / Notes Box (left) + Authorised Signatory (right)
  const noteBoxW = contentWidth * 0.62;
  const sigBoxX = margin + noteBoxW + 6;
  const sigBoxW = contentWidth - noteBoxW - 6;

  doc.setFillColor(...slate50);
  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.25);
  doc.roundedRect(margin, afterTableY, noteBoxW, 28, 2, 2, 'FD');

  let ny = afterTableY + 4.8;
  if (hasBankInfo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...brandRgb);
    doc.text('PAYMENT & REMITTANCE DETAILS', margin + 3.5, ny);
    ny += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...slate700);
    if (bank?.bankName) {
      doc.text(`Bank: ${bank.bankName}${bank.branch ? ` (${bank.branch})` : ''}`, margin + 3.5, ny);
      ny += 3.5;
    }
    if (bank?.accountNo || bank?.ifsc) {
      doc.text(
        [bank.accountNo ? `A/c No: ${bank.accountNo}` : '', bank.ifsc ? `IFSC: ${bank.ifsc}` : '']
          .filter(Boolean)
          .join('   ·   '),
        margin + 3.5,
        ny,
      );
      ny += 3.5;
    }
    if (organization.upiVpa) {
      doc.text(`UPI ID: ${organization.upiVpa}`, margin + 3.5, ny);
      ny += 3.8;
    }
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(...brandRgb);
    doc.text('STATEMENT NOTES', margin + 3.5, ny);
    ny += 4.2;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(...slate500);
  const disclaimer =
    'This is a computer-generated account statement reflecting posted invoices, credit/debit notes, and settled payments. Please notify us of any discrepancy within 7 days.';
  const dLines = doc.splitTextToSize(disclaimer, noteBoxW - 7);
  doc.text(dLines, margin + 3.5, Math.min(ny + 0.5, afterTableY + 20.5));

  // Signatory box
  doc.setDrawColor(...slate200);
  doc.roundedRect(sigBoxX, afterTableY, sigBoxW, 28, 2, 2, 'S');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(...slate500);
  doc.text('For', sigBoxX + sigBoxW / 2, afterTableY + 5, { align: 'center' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...slate900);
  const sigOrgLine = doc.splitTextToSize(orgDisplayName, sigBoxW - 6)[0] || orgDisplayName;
  doc.text(sigOrgLine, sigBoxX + sigBoxW / 2, afterTableY + 8.8, { align: 'center' });

  doc.setDrawColor(...slate200);
  doc.setLineWidth(0.3);
  doc.line(sigBoxX + 10, afterTableY + 21, sigBoxX + sigBoxW - 10, afterTableY + 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(...slate700);
  doc.text(organization.signatureName || 'Authorised Signatory', sigBoxX + sigBoxW / 2, afterTableY + 25, {
    align: 'center',
  });

  // Running footer across every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...slate200);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 12, rightX, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(...slate500);
    const footerLeft = [
      orgDisplayName,
      organization.gstin ? `GSTIN: ${organization.gstin}` : '',
      organization.email || organization.phone || '',
      organization.showPlatformBranding ? 'Powered by VyaparFlow' : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    doc.text(footerLeft, margin, pageHeight - 7.8);
    doc.text(`Page ${p} of ${totalPages}`, rightX, pageHeight - 7.8, { align: 'right' });
  }

  return doc;
}

export async function downloadPartyLedgerPdf(
  organization: Organization,
  statement: PartyLedgerStatement,
): Promise<string> {
  const doc = await generatePartyLedgerPdfDoc(organization, statement);
  const filename = buildLedgerFilename(statement.party, statement.dateFrom, statement.dateTo, 'pdf');
  doc.save(filename);
  return filename;
}
