/**
 * Receipt template engine (FR-604, spec §4.4) — pure, unit-testable.
 *
 * Layouts a receipt for a 58mm (32 cols) or 80mm (48 cols) thermal printer,
 * PARAMETERIZED BY TAXENGINE OUTPUT: the tax section renders the engine's
 * per-category breakdown + its mode/rate (FR-108) — nothing tax-specific is
 * hardcoded here. On-screen fallback (FR-109) renders the same rows.
 */

import type { TaxLine, TaxMode } from './tax';
import { PAYMENT_METHODS, paymentMethodsFor } from './payment';
import { formatMoney } from './money';
import type { SaleReceipt } from '../repositories/saleRepository';

export type ReceiptWidth = '58mm' | '80mm';

/** Cols per width (ESC/POS thermal: ~12.7mm per 12 cols at 384-dot width). */
export const WIDTH_COLS: Record<ReceiptWidth, number> = {
  '58mm': 32,
  '80mm': 48,
};

export interface ReceiptLineInput {
  name: string;
  qty: number;
  /** Weighed lines: the weighed amount in grams (FR-103). */
  qtyG: number | null;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface ReceiptData {
  outletName: string;
  address?: string | null;
  /** e.g. 'SL-1234'. */
  number: string;
  /** Pre-formatted stamp (keep the engine locale-free). */
  stamp: string;
  cashierName?: string | null;
  lines: ReceiptLineInput[];
  subtotalMinor: number;
  discountMinor: number;
  /** TaxEngine output — the parameterized tax section (FR-108/FR-604). */
  mode: TaxMode;
  ratePct: number;
  taxLines: TaxLine[];
  taxMinor: number;
  totalMinor: number;
  payments: Array<{ label: string; amountMinor: number; reference?: string | null }>;
  changeMinor?: number;
  currency: string;
  /** Currency display, e.g. 'SGD 12.34' (callers use formatMoney). */
  fmt: (minor: number) => string;
}

export interface ReceiptRow {
  /** Left text (already truncated to fit the width). Omit for centered rows. */
  left?: string;
  /** Right-aligned text (amounts). Omit for full-width rows. */
  right?: string;
  /** Centered single-text row (header). */
  center?: string;
  /** Dashed divider. */
  rule?: boolean;
  bold?: boolean;
  /** Indented continuation (tax categories, notes). */
  indent?: boolean;
  /**
   * Native ESC/POS barcode (price labels, issue #45) — printed by the
   * printer's own geometry instead of as text. Requires `symbology` to match
   * what `symbologyFor()` returned for `code` (12 digits → upca, Code 39
   * charset → code39); the renderer falls back to plain text if the content
   * cannot be encoded.
   */
  barcode?: { code: string; symbology: 'upca' | 'code39' };
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return `${s.slice(0, Math.max(0, n - 1))}…`;
}

/** Right-pad / right-align a value column inside a fixed width. */
function padRight(s: string, n: number): string {
  return s.length >= n ? s : ' '.repeat(n - s.length) + s;
}

function dashRule(cols: number): string {
  return '-'.repeat(cols);
}

/**
 * Layout the receipt. Returns ordered rows; the caller (printer driver or
 * on-screen view) just prints them. 58mm truncates names; 80mm rarely does.
 */
export function layoutReceipt(d: ReceiptData, width: ReceiptWidth): ReceiptRow[] {
  const cols = WIDTH_COLS[width];
  const rule: ReceiptRow = { left: dashRule(cols), rule: true };
  const rows: ReceiptRow[] = [];

  // Header
  rows.push({ center: d.outletName, bold: true });
  if (d.address) rows.push({ center: d.address });
  rows.push({ left: d.number, right: d.stamp });
  if (d.cashierName) rows.push({ left: `Cashier: ${d.cashierName}` });
  rows.push(rule);

  // Item lines: name (left, truncated) + line total (right).
  const amountW = 10;
  for (const l of d.lines) {
    const qtyLabel = l.qtyG != null ? `${l.qtyG} g` : `x${l.qty}`;
    const name = truncate(l.name, cols - amountW - qtyLabel.length - 2);
    rows.push({ left: `${name}  ${qtyLabel}`, right: d.fmt(l.lineTotalMinor) });
  }
  rows.push(rule);

  // Totals (tax section = TaxEngine output — inclusive or exclusive, FR-108)
  rows.push({ left: 'Subtotal', right: d.fmt(d.subtotalMinor) });
  if (d.discountMinor > 0) {
    rows.push({ left: 'Discount', right: `-${d.fmt(d.discountMinor)}` });
  }
  const modeLabel = d.mode === 'inclusive' ? ' incl.' : '';
  if (d.taxLines.length === 1 && d.taxLines[0]) {
    const t = d.taxLines[0];
    rows.push({
      left: `Tax ${d.ratePct}%${modeLabel} (${t.category})`,
      right: d.fmt(t.taxMinor),
    });
  } else if (d.taxLines.length > 1) {
    rows.push({ left: `Tax ${d.ratePct}%${modeLabel}`, right: d.fmt(d.taxMinor), bold: true });
    for (const t of d.taxLines) {
      rows.push({
        left: truncate(`  ${t.category} @ ${t.ratePct}%`, cols - amountW - 1),
        right: d.fmt(t.taxMinor),
        indent: true,
      });
    }
  } else {
    rows.push({ left: `Tax ${d.ratePct}%${modeLabel}`, right: d.fmt(d.taxMinor) });
  }
  rows.push({ left: 'TOTAL', right: d.fmt(d.totalMinor), bold: true });
  rows.push(rule);

  // Payments + change
  for (const p of d.payments) {
    rows.push({
      left: p.reference ? `${p.label} (${p.reference})` : p.label,
      right: d.fmt(p.amountMinor),
    });
  }
  if ((d.changeMinor ?? 0) > 0) {
    rows.push({ left: 'Change', right: d.fmt(d.changeMinor!) });
  }

  rows.push(rule);
  rows.push({ center: 'Thank you — come again!' });
  return rows;
}

/** Plain-text rendering (tests, print-driver handoff, shareable text). */
export function renderReceiptText(rows: ReceiptRow[], cols = 48): string {
  return rows
    .map((r) => {
      if (r.rule) return r.left ?? '';
      if (r.center) return r.center.length <= cols ? r.center.padStart(Math.ceil((cols + r.center.length) / 2)) : r.center;
      if (r.right != null) {
        const leftPart = truncate(r.left ?? '', Math.max(0, cols - r.right.length - 1));
        return `${leftPart} ${r.right}`;
      }
      return r.left ?? '';
    })
    .join('\n');
}

/** Escape text for safe embedding in HTML (receipt content is user-entered). */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Full HTML document for the receipt (issue #30 — Share button: rendered to a
 * PDF on-device via expo-print, then handed to the system share sheet).
 *
 * Styled like a thermal printout (monospace, ~80mm content width) so what the
 * customer receives on WhatsApp/Telegram matches what the on-screen view
 * showed — same `ReceiptRow[]` source, zero drift.
 */
export function renderReceiptHtml(rows: ReceiptRow[]): string {
  const body = rows
    .map((r) => {
      if (r.rule) return '<div class="rule"></div>';
      if (r.center) return `<div class="center${r.bold ? ' bold' : ''}">${escapeHtml(r.center)}</div>`;
      if (r.right != null) {
        const left = r.left != null ? escapeHtml(r.left) : '';
        return `<div class="lr${r.bold ? ' bold' : ''}${r.indent ? ' indent' : ''}"><span>${left}</span><span>${escapeHtml(r.right)}</span></div>`;
      }
      return `<div class="left${r.bold ? ' bold' : ''}${r.indent ? ' indent' : ''}">${escapeHtml(r.left ?? '')}</div>`;
    })
    .join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8" />
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: 'Courier New', Menlo, monospace; font-size: 11px; color: #111; width: 72mm; margin: 0 auto; padding: 8px; }
  .rule { border-top: 1px dashed #999; margin: 6px 0; }
  .center { text-align: center; margin: 2px 0; }
  .left { margin: 1px 0; }
  .lr { display: flex; justify-content: space-between; margin: 1px 0; }
  .bold { font-weight: 700; }
  .indent { padding-left: 14px; }
  h1 { font-size: 13px; text-align: center; margin: 0 0 8px; }
</style></head>
<body>
${body}
</body></html>`;
}

// ── SaleReceipt → ReceiptData (shared by the on-screen view and email) ──────

/** Locale-aware payment label (FR-601): 'PayNow QR' in en-SG, etc. */
export function paymentMethodLabel(id: string, locale: string | null | undefined): string {
  return (
    paymentMethodsFor(locale).find((m) => m.id === id)?.label ??
    PAYMENT_METHODS.find((m) => m.id === id)?.label ??
    id
  );
}

export interface ReceiptDataFromOpts {
  outletName: string;
  cashierName?: string | null;
  /** Outlet BCP-47 locale — localizes payment method labels (FR-601). */
  locale?: string | null;
  currency: string;
  changeMinor?: number;
}

/**
 * Builds the `ReceiptData` for a completed sale — the single source of truth
 * for the on-screen receipt (FR-109) AND the emailed receipt body (issue #19),
 * so the two can never drift.
 */
export function receiptDataFrom(receipt: SaleReceipt, opts: ReceiptDataFromOpts): ReceiptData {
  const { sale, totals } = receipt;
  const dt = new Date(sale.createdAt);
  return {
    outletName: opts.outletName,
    number: sale.uuid.slice(0, 8).toUpperCase(),
    stamp: dt.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
    cashierName: opts.cashierName ?? null,
    lines: sale.lines.map((l) => ({
      name: l.name,
      qty: l.qty,
      qtyG: l.qtyG,
      unitPriceMinor: l.unitPriceMinor,
      lineTotalMinor: l.lineTotalMinor,
    })),
    subtotalMinor: sale.subtotalMinor,
    discountMinor: sale.discountMinor,
    mode: totals.tax.mode,
    ratePct: totals.tax.ratePct,
    taxLines: totals.tax.lines,
    taxMinor: sale.taxMinor,
    totalMinor: sale.totalMinor,
    payments: sale.payments.map((p) => ({
      label: paymentMethodLabel(p.method, opts.locale),
      amountMinor: p.amountMinor,
      reference: p.reference ?? null,
    })),
    changeMinor: (opts.changeMinor ?? 0) > 0 ? opts.changeMinor : undefined,
    currency: opts.currency,
    fmt: (minor) => formatMoney(minor, opts.currency),
  };
}
