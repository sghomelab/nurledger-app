/**
 * ESC/POS byte builder (issue #36, design BLUETOOTH-PRINTING D1) — pure,
 * unit-testable. Turns the SHARED `ReceiptRow[]` (the same rows the on-screen
 * receipt, the PDF share and the HTML print render) into raw ESC/POS command
 * bytes for a Bluetooth SPP thermal printer — one receipt source for every
 * output (D1).
 *
 * Commands are the standard ESC/POS subset the target printer (Goojprt
 * JP-58H/58K, design O1) is confirmed to emulate:
 *   ESC @      initialize/reset
 *   ESC a n    alignment (0 left, 1 center, 2 right)
 *   ESC E n    bold on/off
 *   LF         line feed
 *   GS V 0     full cut — a harmless no-op on the cutterless JP-58H
 *
 * Encoding: ESC/POS printers default to code page CP437 (the ESC/POS "US"
 * page), so non-ASCII text is mapped through it. Smart punctuation (em/en
 * dashes, U+2212 minus, curly quotes, ellipsis) folds to ASCII first so
 * money/signs render on any code page; accented Latin chars CP437 cannot
 * represent fold to their ASCII base (À → A); anything else becomes '?'.
 * Every emitted character is exactly ONE byte, so column arithmetic done on
 * the folded string matches the byte stream (right-alignment stays flush).
 */

import { WIDTH_COLS, type ReceiptRow, type ReceiptWidth } from './receipt';
import { code39Modules, upcaModules, type Symbology } from './label';

// ── Command bytes ────────────────────────────────────────────────────────────

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const INIT: readonly number[] = [ESC, 0x40];
const CUT: readonly number[] = [GS, 0x56, 0x00]; // full cut (no-op without cutter)
const FEED_LINES = 3; // trailing feed so the last row clears the tear bar

const align = (n: 0 | 1 | 2): number[] => [ESC, 0x61, n];
const bold = (on: boolean): number[] => [ESC, 0x45, on ? 1 : 0];

// ── Barcodes (issue #45 — price labels straight to the thermal printer) ─────
//
// `GS h` height in dots, `GS w` module width, `GS k m n d1..dn` prints the
// symbol with the printer's OWN geometry (function B — length-specified, so
// no NUL terminator). The printer draws the bars, which is what makes the
// result scannable: our own module maths is only used to pick a `GS w` that
// fits the line.

/** 8 dots/mm × 12 dots per character column → 384 dots (58 mm), 576 (80 mm). */
const DOTS_PER_COL = 12;
/** Label barcodes are taller than the default 42 dots — easier to scan. */
const BARCODE_HEIGHT_DOTS = 64;
const BARCODE_MIN_W = 1;
const BARCODE_MAX_W = 6;
/** `GS k` symbology bytes: 65 = UPC-A, 69 = CODE39. */
const K_UPCA = 65;
const K_CODE39 = 69;

const barcodeHeight = (n: number): number[] => [GS, 0x68, n];
const barcodeWidth = (n: number): number[] => [GS, 0x77, n];
/** `GS H n` human-readable interpretation — 2 = printed under the bars. */
const barcodeHri = (n: number): number[] => [GS, 0x48, n];
const barcodeCmd = (m: number, data: number[]): number[] => [GS, 0x6b, m, data.length, ...data];

/** Module count of a symbol — what `GS w` has to fit into the line. */
export function barcodeModuleCount(code: string, symbology: Symbology): number {
  return symbology === 'upca' ? upcaModules(code).length : code39Modules(code).length;
}

/**
 * Widest `GS w` that still fits the line, clamped to the ESC/POS range.
 *
 * UPC-A is a fixed 95 modules → width 4 on 58 mm (380 of 384 dots). Code 39
 * grows with the content: a short SKU gets width 2–3, a long one falls to 1.
 * We deliberately allow **1** rather than clipping — Epson documents 2–6, but
 * a barcode that runs off the right edge can never be scanned, whereas a thin
 * one still can. Long SKUs scan best at the 80 mm width setting.
 */
export function barcodeModuleWidth(modules: number, cols: number): number {
  const dots = cols * DOTS_PER_COL;
  const w = Math.floor(dots / Math.max(1, modules));
  return Math.min(BARCODE_MAX_W, Math.max(BARCODE_MIN_W, w));
}

// ── Text folding + CP437 encoding ────────────────────────────────────────────

/** Typographic chars → ASCII (so signs/quotes render on any code page). */
const SMART_FOLD: Record<string, string> = {
  '—': '-', // em dash
  '–': '-', // en dash
  '‐': '-', // hyphen
  '‑': '-', // non-breaking hyphen
  '−': '-', // minus sign (U+2212 — report variance/refunds use this)
  '…': '...', // ellipsis (receipt truncate() emits this)
  '‘': "'",
  '’': "'", // curly single quotes
  '“': '"',
  '”': '"', // curly double quotes
  ' ': ' ', // nbsp
  '•': '*',
};

/**
 * Latin-1 → CP437 byte positions (only where they differ). Generated from
 * the canonical CP437 table; chars missing from CP437 entirely (À, Á, ã,
 * õ, ø, …) are absent here and fall through to the ASCII-base fold below.
 */
const CP437: Record<number, number> = {
  0xa0: 0xff, 0xa1: 0xad, 0xa2: 0x9b, 0xa3: 0x9c, 0xa5: 0x9d,
  0xaa: 0xa6, 0xab: 0xae, 0xac: 0xaa, 0xb0: 0xf8, 0xb1: 0xf1,
  0xb2: 0xfd, 0xb5: 0xe6, 0xb7: 0xfa, 0xba: 0xa7, 0xbb: 0xaf,
  0xbc: 0xac, 0xbd: 0xab, 0xbf: 0xa8, 0xc4: 0x8e, 0xc5: 0x8f,
  0xc6: 0x92, 0xc7: 0x80, 0xc9: 0x90, 0xd1: 0xa5, 0xd6: 0x99,
  0xdc: 0x9a, 0xdf: 0xe1, 0xe0: 0x85, 0xe1: 0xa0, 0xe2: 0x83,
  0xe4: 0x84, 0xe5: 0x86, 0xe6: 0x91, 0xe7: 0x87, 0xe8: 0x8a,
  0xe9: 0x82, 0xea: 0x88, 0xeb: 0x89, 0xec: 0x8d, 0xed: 0xa1,
  0xee: 0x8c, 0xef: 0x8b, 0xf1: 0xa4, 0xf2: 0x95, 0xf3: 0xa2,
  0xf4: 0x93, 0xf6: 0x94, 0xf7: 0xf6, 0xf9: 0x96, 0xfa: 0xa3,
  0xfb: 0x97, 0xfc: 0x81, 0xff: 0x98,
};

/** Smart punctuation → ASCII (string-level, before any column math). */
export function foldSmart(s: string): string {
  let out = '';
  for (const ch of s) out += SMART_FOLD[ch] ?? ch;
  return out;
}

/**
 * Fold to printer bytes: ASCII passthrough, CP437 for the rest, ASCII-base
 * fold for accented chars CP437 lacks (À → A), '?' when nothing works.
 * Always exactly one byte per folded character.
 */
export function encodeEscPosText(s: string): number[] {
  const out: number[] = [];
  for (const ch of foldSmart(s)) {
    const code = ch.codePointAt(0)!;
    if (code <= 0x7f) {
      out.push(code);
      continue;
    }
    if (code <= 0xff && CP437[code] !== undefined) {
      out.push(CP437[code]);
      continue;
    }
    // Accented Latin without a CP437 slot (À, ã, ø, …) → ASCII base char.
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (base.length === 1 && base.codePointAt(0)! <= 0x7f) {
      out.push(base.codePointAt(0)!);
      continue;
    }
    out.push(0x3f); // '?'
  }
  return out;
}

// ── Row rendering ────────────────────────────────────────────────────────────

/**
 * Render receipt rows to one ESC/POS byte stream.
 *
 * `width` picks the column count (58mm → 32, 80mm → 48 — the same
 * `WIDTH_COLS` the on-screen/PDF receipt lays out with), so right-aligned
 * amounts land flush at the printer's right margin. Rows are pre-fitted by
 * `layoutReceipt`; only center rows (outlet name, footer) may exceed the
 * width — the printer wraps those itself.
 */
export function renderEscPos(rows: ReceiptRow[], width: ReceiptWidth): number[] {
  const cols = WIDTH_COLS[width];
  const out: number[] = [...INIT];
  let isBold = false;

  for (const r of rows) {
    if (r.rule) {
      // layoutReceipt builds full-width dash rules; reports pass rule-only.
      const ruleText = r.left ?? '-'.repeat(cols);
      if (isBold) {
        out.push(...bold(false));
        isBold = false;
      }
      out.push(...align(0), ...encodeEscPosText(ruleText), LF);
      continue;
    }

    // Price labels (issue #45): the barcode is drawn by the printer itself.
    // Centered, own height/module width, then defaults restored so the rows
    // that follow (receipts, reports) render exactly as before.
    if (r.barcode) {
      if (isBold) {
        out.push(...bold(false));
        isBold = false;
      }
      const { code, symbology } = r.barcode;
      const data = [...code.toUpperCase()].map((ch) => ch.charCodeAt(0));
      try {
        const modules = barcodeModuleCount(code, symbology);
        const w = barcodeModuleWidth(modules, cols);
        const k = symbology === 'upca' ? K_UPCA : K_CODE39;
        out.push(...align(1), ...barcodeHeight(BARCODE_HEIGHT_DOTS), ...barcodeWidth(w));
        out.push(...barcodeHri(2), ...barcodeCmd(k, data), LF);
        out.push(...barcodeHri(0), ...barcodeHeight(42), ...barcodeWidth(2), ...align(0));
      } catch {
        // Content does not match the symbology (or is empty) — never crash a
        // print: show the code as text so the label is still usable.
        out.push(...align(1), ...encodeEscPosText(code), LF, ...align(0));
      }
      continue;
    }

    const center = r.center != null;
    out.push(...align(center ? 1 : 0));
    if (!!r.bold !== isBold) {
      isBold = !!r.bold;
      out.push(...bold(isBold));
    }

    // `indent` rows (Z-report cash moves, notes, receipt tax categories) are
    // indented by the HTML renderer (padding-left); paper needs the same or
    // the hierarchy flattens. Two spaces = one level, well inside 32 cols.
    const ind = r.indent ? '  ' : '';

    if (center) {
      out.push(...encodeEscPosText(r.center!), LF);
    } else if (r.right != null) {
      // Right-align: fold first (byte length == folded char length), then pad
      // the left part so the value sits flush at `cols`.
      const right = foldSmart(r.right);
      const left = ind + foldSmart(r.left ?? '');
      const fitted = left.length > cols - right.length ? left.slice(0, Math.max(0, cols - right.length - 1)) : left;
      const pad = ' '.repeat(Math.max(1, cols - fitted.length - right.length));
      out.push(...encodeEscPosText(fitted + pad + right), LF);
    } else {
      out.push(...encodeEscPosText(ind + foldSmart(r.left ?? '')), LF);
    }
  }

  if (isBold) out.push(...bold(false));
  for (let i = 0; i < FEED_LINES; i++) out.push(LF);
  out.push(...CUT);
  return out;
}
