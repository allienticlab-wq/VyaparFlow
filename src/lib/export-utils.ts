export function downloadBlob(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel cells starting with =, +, -, @, tab, CR).
 * Numeric values are preserved as genuine numbers.
 */
export function sanitizeSpreadsheetText(value: unknown): string {
  const s = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function buildCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean>>,
  totalsRow?: Array<string | number | boolean>,
): string {
  const esc = (v: string | number | boolean) => {
    const raw = typeof v === 'number' && Number.isFinite(v) ? String(v) : sanitizeSpreadsheetText(v);
    if (/[,"\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
    return raw;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  if (totalsRow) lines.push(totalsRow.map(esc).join(','));
  return lines.join('\r\n');
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean>>,
  totalsRow?: Array<string | number | boolean>,
) {
  const csv = `\uFEFF${buildCsvString(headers, rows, totalsRow)}`;
  downloadBlob(filename, csv, 'text/csv;charset=utf-8;');
}

export interface ExcelSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

function escapeXmlAttrOrText(s: unknown): string {
  return String(s ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeExcelSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Sheet1').slice(0, 31);
}

export function buildMultiSheetExcelXmlString(sheets: ExcelSheetInput[]): string {
  const renderCell = (c: string | number, styleId?: string) => {
    const isNum = typeof c === 'number' && Number.isFinite(c);
    const styleAttr = styleId ? ` ss:StyleID="${styleId}"` : '';
    if (isNum) {
      return `<Cell${styleAttr}><Data ss:Type="Number">${c}</Data></Cell>`;
    }
    return `<Cell${styleAttr}><Data ss:Type="String">${escapeXmlAttrOrText(sanitizeSpreadsheetText(c))}</Data></Cell>`;
  };

  const worksheets = sheets
    .map((sheet) => {
      const safeName = escapeXmlAttrOrText(sanitizeExcelSheetName(sheet.name));
      const headerCells = sheet.headers.map((h) => renderCell(h, 'Header')).join('');
      const bodyRows = sheet.rows
        .map((r) => `<Row>${r.map((c) => renderCell(c, typeof c === 'number' && Number.isFinite(c) ? 'Num' : undefined)).join('')}</Row>`)
        .join('');
      const totalXml = sheet.totalsRow
        ? `<Row>${sheet.totalsRow
            .map((c) => renderCell(c, typeof c === 'number' && Number.isFinite(c) ? 'TotalNum' : 'Total'))
            .join('')}</Row>`
        : '';

      return `  <Worksheet ss:Name="${safeName}">
    <Table>
      <Row>${headerCells}</Row>
      ${bodyRows}
      ${totalXml}
    </Table>
  </Worksheet>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#4F46E5" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="Num">
      <NumberFormat ss:Format="0.00"/>
    </Style>
    <Style ss:ID="Total">
      <Font ss:Bold="1"/>
      <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
    </Style>
    <Style ss:ID="TotalNum">
      <Font ss:Bold="1"/>
      <Interior ss:Color="#F1F5F9" ss:Pattern="Solid"/>
      <NumberFormat ss:Format="0.00"/>
    </Style>
  </Styles>
${worksheets}
</Workbook>`;
}

export function exportMultiSheetExcelXml(filename: string, sheets: ExcelSheetInput[]) {
  const xml = buildMultiSheetExcelXmlString(sheets);
  downloadBlob(filename, xml, 'application/vnd.ms-excel;charset=utf-8;');
}

export function exportToExcelXml(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number>>,
  totalsRow?: Array<string | number>,
) {
  exportMultiSheetExcelXml(filename, [{ name: sheetName, headers, rows, totalsRow }]);
}

export function exportToTallyXml(
  companyName: string,
  vouchers: Array<{
    invoiceNumber: string;
    issueDate: string;
    partyName: string;
    grandTotal: number;
    taxableSubtotal: number;
    totalTax: number;
  }>,
) {
  const esc = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const voucherXml = vouchers
    .map(
      (v) => `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Sales" ACTION="Create">
          <DATE>${esc(v.issueDate.replace(/-/g, ''))}</DATE>
          <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${esc(v.invoiceNumber)}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${esc(v.partyName)}</PARTYLEDGERNAME>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${esc(v.partyName)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
            <AMOUNT>-${v.grandTotal.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>GST Sales</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.taxableSubtotal.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>Output GST</LEDGERNAME>
            <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
            <AMOUNT>${v.totalTax.toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
        </VOUCHER>
      </TALLYMESSAGE>`,
    )
    .join('\n');

  const envelope = `<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${esc(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>
      <REQUESTDATA>${voucherXml}</REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
  downloadBlob(`tally_sales_${companyName.toLowerCase().replace(/\s+/g, '_')}.xml`, envelope, 'application/xml');
}
