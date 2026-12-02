/**
 * X/Z report → printable HTML (issues #13/#14/#2).
 *
 * Pure + unit-testable: mirrors `ReportView` line-for-line (sales by method,
 * totals, refunds, cash drawer, variance, notes) so the exported PDF shows
 * exactly what the on-screen sheet shows. Money stays integer minor units;
 * display formatting goes through `formatMoney`.
 */
import { formatMoney } from './money';
import type { ReceiptRow } from './receipt';
import type { XReport, ZReport } from './shift';

export interface ReportHtmlOptions {
  /** Outlet name for the header (optional). */
  outletName?: string | null;
  /** Localized report title (issue #18). Falls back to the English default. */
  title?: string | null;
  /** Localized hint line under the title (e.g. 'Does not close the shift'). */
  hint?: string | null;
  /**
   * Localized row labels (issue #18 follow-up). The caller builds this from
   * the same i18n keys `ReportView` uses, so the PDF matches the screen.
   * Any field omitted falls back to the English default.
   */
  labels?: Partial<ReportHtmlLabels> | null;
}

/** Every translatable label in the printed report. */
export interface ReportHtmlLabels {
  salesByMethod: string;
  noSales: string;
  totalSales: string;
  refunds: string;
  cashDrawer: string;
  openingFloat: string;
  cashSales: string;
  expectedCash: string;
  countedCash: string;
  variance: string;
  varianceExact: string;
  varianceOver: string;
  varianceShort: string;
  cashIn: string;
  cashOut: string;
  expectedCashNow: string;
  notes: string;
  unknownUser: string;
  /** Issue #26 design §4: audit-log integrity line (Z-report). */
  auditLog: string;
  auditVerified: string;
  auditTampered: string;
}

const DEFAULT_LABELS: ReportHtmlLabels = {
  salesByMethod: 'Sales by payment method',
  noSales: 'No sales this shift',
  totalSales: 'Total sales',
  refunds: 'Refunds',
  cashDrawer: 'Cash drawer',
  openingFloat: 'Opening float',
  cashSales: 'Cash sales',
  expectedCash: 'Expected cash',
  countedCash: 'Counted cash',
  variance: 'Variance',
  varianceExact: 'Exact',
  varianceOver: 'Over',
  varianceShort: 'Short',
  cashIn: 'Cash in',
  cashOut: 'Cash out',
  expectedCashNow: 'Expected cash now',
  notes: 'Notes',
  unknownUser: 'Unknown',
  auditLog: 'Audit log',
  auditVerified: 'Verified — chain intact',
  auditTampered: 'TAMPERED — investigate',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function methodLabel(m: string): string {
  switch (m) {
    case 'cash':
      return 'Cash';
    case 'card':
      return 'Card';
    case 'mobile':
      return 'Mobile / e-wallet';
    case 'qr':
      return 'QR / scan-pay';
    default:
      return m;
  }
}

function fmtStamp(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Builds a self-contained HTML document for `Print.printAsync` /
 * `printToFileAsync`. No external assets, print-friendly monochrome layout.
 */
export function buildReportHtml(
  report: XReport | ZReport,
  currency: string,
  opts: ReportHtmlOptions = {},
): string {
  const isZ = report.kind === 'Z';
  const money = (minor: number) => formatMoney(minor, currency);
  const total = Object.values(report.salesByMethod).reduce((s, v) => s + v, 0);

  const title = opts.title ?? (isZ ? 'Shift Close — Z-Report' : 'Shift Snapshot — X-Report');
  const L = { ...DEFAULT_LABELS, ...(opts.labels ?? {}) };
  const varianceLabel = isZ
    ? { exact: L.varianceExact, over: L.varianceOver, short: L.varianceShort }[report.varianceClass]
    : '';
  const endAt = isZ ? report.closedAt : report.generatedAt;
  const range = isZ ? `${fmtStamp(report.openedAt)} → ${fmtStamp(endAt)}` : fmtStamp(report.openedAt);

  const salesRows = Object.entries(report.salesByMethod)
    .map(([method, minor]) => `<tr><td>${esc(methodLabel(method))}</td><td class="num">${esc(money(minor))}</td></tr>`)
    .join('');

  const zRows = isZ
    ? [
        ...report.cashMoves.map(
          (m) =>
            `<tr class="indent"><td>${m.type === 'in' ? '+' : '−'} ${esc(m.reason)}</td><td class="num">${esc(money(m.amountMinor))}</td></tr>`,
        ),
        `<tr class="strong"><td>${esc(L.expectedCash)}</td><td class="num">${esc(money(report.expectedMinor))}</td></tr>`,
        `<tr class="strong"><td>${esc(L.countedCash)}</td><td class="num">${esc(money(report.countedMinor))}</td></tr>`,
        `<tr class="strong"><td>${esc(L.variance)} (${esc(varianceLabel)})</td><td class="num">${esc(money(report.varianceMinor))}</td></tr>`,
        ...(isZ && (report as ZReport).audit
          ? [`<tr class="audit ${isZ && !(report as ZReport).audit!.ok ? 'bad' : ''}"><td>${esc(L.auditLog)}</td><td class="num">${esc((report as ZReport).audit!.ok ? L.auditVerified : L.auditTampered)}</td></tr>`]
          : []),
      ].join('')
    : [
        ...(report.cashInMinor > 0 ? [`<tr><td>${esc(L.cashIn)}</td><td class="num">${esc(money(report.cashInMinor))}</td></tr>`] : []),
        ...(report.cashOutMinor > 0 ? [`<tr><td>${esc(L.cashOut)}</td><td class="num">${esc(money(report.cashOutMinor))}</td></tr>`] : []),
        `<tr class="strong"><td>${esc(L.expectedCashNow)}</td><td class="num">${esc(money(report.expectedCashMinor))}</td></tr>`,
      ].join('');

  const refundsRow = isZ ? `<tr><td>${esc(L.refunds)}</td><td class="num">−${esc(money(report.refundsMinor))}</td></tr>` : '';
  const notes = isZ && report.notes ? `<h2>${esc(L.notes)}</h2><p class="notes">${esc(report.notes)}</p>` : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 14mm; }
  body { font-family: -apple-system, 'Helvetica Neue', Arial, sans-serif; color: #0f172a; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 2px 0; }
  h2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; margin: 14px 0 4px 0; }
  .meta { color: #64748b; margin: 0 0 2px 0; }
  .hint { color: #64748b; font-style: italic; margin: 0 0 10px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 3px 0; border-bottom: 1px solid #e2e8f0; }
  td.num { text-align: right; font-family: 'SF Mono', Menlo, monospace; white-space: nowrap; }
  tr.strong td { font-weight: 600; border-top: 1.5px solid #0f172a; }
  tr.indent td { padding-left: 18px; color: #475569; }
  tr.audit td { color: #16a34a; }
  tr.audit.bad td { color: #dc2626; font-weight: 600; }
  .notes { white-space: pre-wrap; }
</style>
</head>
<body>
  ${opts.outletName ? `<p class="meta">${esc(opts.outletName)}</p>` : ''}
  <h1>${esc(title)}</h1>
  ${opts.hint ? `<p class="hint">${esc(opts.hint)}</p>` : ''}
  <p class="meta">${esc(report.cashierName ?? L.unknownUser)} · ${esc(range)}</p>
  <h2>${esc(L.salesByMethod)}</h2>
  <table>
    ${salesRows || `<tr><td colspan="2">${esc(L.noSales)}</td></tr>`}
    <tr class="strong"><td>${esc(L.totalSales)}</td><td class="num">${esc(money(total))}</td></tr>
    ${refundsRow}
  </table>
  <h2>${esc(L.cashDrawer)}</h2>
  <table>
    <tr><td>${esc(L.openingFloat)}</td><td class="num">${esc(money(report.floatMinor))}</td></tr>
    <tr><td>${esc(L.cashSales)}</td><td class="num">${esc(money(report.cashSaleMinor))}</td></tr>
    ${zRows}
  </table>
  ${notes}
</body>
</html>`;
}

/**
 * X/Z report → `ReceiptRow[]` for the Bluetooth thermal path (issue #36,
 * design O2 default scope: receipts + X/Z). Mirrors `buildReportHtml`
 * line-for-line — same labels, same order, same money — so the paper and
 * the PDF cannot drift apart (CR-09 lesson: one content source per list).
 * The rows feed `renderEscPos` (escpos.ts) exactly like `layoutReceipt` does.
 */
export function buildReportRows(
  report: XReport | ZReport,
  currency: string,
  opts: ReportHtmlOptions = {},
): ReceiptRow[] {
  const isZ = report.kind === 'Z';
  const money = (minor: number) => formatMoney(minor, currency);
  const total = Object.values(report.salesByMethod).reduce((s, v) => s + v, 0);

  const title = opts.title ?? (isZ ? 'Shift Close — Z-Report' : 'Shift Snapshot — X-Report');
  const L = { ...DEFAULT_LABELS, ...(opts.labels ?? {}) };
  const varianceLabel = isZ
    ? { exact: L.varianceExact, over: L.varianceOver, short: L.varianceShort }[report.varianceClass]
    : '';
  const endAt = isZ ? report.closedAt : report.generatedAt;
  const range = isZ ? `${fmtStamp(report.openedAt)} → ${fmtStamp(endAt)}` : fmtStamp(report.openedAt);

  const rule: ReceiptRow = { rule: true };
  const rows: ReceiptRow[] = [];

  if (opts.outletName) rows.push({ center: opts.outletName });
  rows.push({ center: title, bold: true });
  if (opts.hint) rows.push({ center: opts.hint });
  rows.push({ center: `${report.cashierName ?? L.unknownUser} · ${range}` });
  rows.push(rule);

  // Sales by payment method
  rows.push({ left: L.salesByMethod, bold: true });
  const entries = Object.entries(report.salesByMethod);
  if (entries.length === 0) rows.push({ left: L.noSales });
  for (const [method, minor] of entries) {
    rows.push({ left: methodLabel(method), right: money(minor) });
  }
  rows.push({ left: L.totalSales, right: money(total), bold: true });
  if (isZ) rows.push({ left: L.refunds, right: `−${money(report.refundsMinor)}` });
  rows.push(rule);

  // Cash drawer
  rows.push({ left: L.cashDrawer, bold: true });
  rows.push({ left: L.openingFloat, right: money(report.floatMinor) });
  rows.push({ left: L.cashSales, right: money(report.cashSaleMinor) });

  if (isZ) {
    const z = report as ZReport;
    for (const m of z.cashMoves) {
      rows.push({ left: `${m.type === 'in' ? '+' : '−'} ${m.reason}`, right: money(m.amountMinor), indent: true });
    }
    rows.push({ left: L.expectedCash, right: money(z.expectedMinor), bold: true });
    rows.push({ left: L.countedCash, right: money(z.countedMinor), bold: true });
    rows.push({
      left: `${L.variance} (${varianceLabel})`,
      right: money(z.varianceMinor),
      bold: true,
    });
    if (z.audit) {
      rows.push({
        left: L.auditLog,
        right: z.audit.ok ? L.auditVerified : L.auditTampered,
        bold: !z.audit.ok,
      });
    }
  } else {
    const x = report as XReport;
    if (x.cashInMinor > 0) rows.push({ left: L.cashIn, right: money(x.cashInMinor) });
    if (x.cashOutMinor > 0) rows.push({ left: L.cashOut, right: money(x.cashOutMinor) });
    rows.push({ left: L.expectedCashNow, right: money(x.expectedCashMinor), bold: true });
  }

  if (isZ && (report as ZReport).notes) {
    rows.push(rule);
    rows.push({ left: L.notes, bold: true });
    for (const line of ((report as ZReport).notes ?? '').split('\n')) {
      rows.push({ left: line, indent: true });
    }
  }

  return rows;
}
