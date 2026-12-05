/**
 * ESC/POS renderer (issue #36, design BLUETOOTH-PRINTING D1) — rows → bytes.
 * Pure: no native module involved (that's src/hooks/useThermalPrinter.ts).
 */

import { renderEscPos, encodeEscPosText, foldSmart, barcodeModuleCount, barcodeModuleWidth } from '../lib/escpos';
import type { ReceiptRow } from '../lib/receipt';

/**
 * Decode to text for assertions. Command bytes are marked, but ESC's operand
 * is printable ASCII (64='@', 97='a', 69='E'), so `stripCmds` removes the
 * known command sequences first — what remains is the printed line.
 */
function decode(bytes: number[]): string {
  return bytes.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : `‹${b}›`)).join('');
}

function stripCmds(s: string): string {
  return s
    .replace(/‹27›@/g, '') // ESC @ init
    .replace(/‹27›[aE]‹\d+›/g, '') // ESC a n (align), ESC E n (bold)
    .replace(/‹29›V‹0›/g, '') // GS V 0 cut (V=86 is printable)
    .replace(/‹\d+›/g, ''); // remaining (LF etc.)
}

describe('foldSmart', () => {
  it('folds typographic punctuation to ASCII', () => {
    expect(foldSmart('Thank you — come again!')).toBe('Thank you - come again!');
    expect(foldSmart('a – b')).toBe('a - b');
    expect(foldSmart('“quoted” and ‘single’')).toBe('"quoted" and \'single\'');
    expect(foldSmart('1…9')).toBe('1...9');
    expect(foldSmart('−5.00')).toBe('-5.00'); // U+2212 minus (reports)
  });

  it('leaves plain ASCII untouched', () => {
    expect(foldSmart('SGD 12.34 x3')).toBe('SGD 12.34 x3');
  });
});

describe('encodeEscPosText', () => {
  it('passes ASCII through byte-for-byte', () => {
    expect(encodeEscPosText('Aa1!')).toEqual([65, 97, 49, 33]);
  });

  it('maps Latin-1 accents through CP437 (é → 0x82)', () => {
    expect(encodeEscPosText('é')).toEqual([0x82]);
    expect(encodeEscPosText('ñ')).toEqual([0xa4]);
    expect(encodeEscPosText('ü')).toEqual([0x81]);
  });

  it('folds accents CP437 lacks to their ASCII base (À → A, ã → a)', () => {
    expect(encodeEscPosText('À')).toEqual([65]);
    expect(encodeEscPosText('ã')).toEqual([97]);
  });

  it('replaces unmappable chars with ?', () => {
    expect(encodeEscPosText('中')).toEqual([63]);
    expect(encodeEscPosText('€')).toEqual([63]);
  });

  it('folds smart punctuation before encoding (em dash → hyphen)', () => {
    expect(encodeEscPosText('—')).toEqual([45]);
    expect(encodeEscPosText('…')).toEqual([46, 46, 46]);
  });

  it('always emits one byte per folded char (column math stays flush)', () => {
    const s = 'Café — naïve Àñ';
    expect(encodeEscPosText(s).length).toBe(foldSmart(s).length);
  });
});

describe('renderEscPos', () => {
  const rows: ReceiptRow[] = [
    { center: 'MY SHOP', bold: true },
    { left: 'Item x1', right: 'SGD 8.50' },
    { rule: true },
    { left: 'TOTAL', right: 'SGD 8.50', bold: true },
  ];

  it('starts with ESC @ (init) and ends with feed + GS V cut', () => {
    const b = renderEscPos(rows, '58mm');
    expect(b.slice(0, 2)).toEqual([27, 64]);
    // 3 feeds (LF×3) then GS V 0 → …10, 10, 10, 29, 86, 0
    expect(b.slice(-6)).toEqual([10, 10, 10, 29, 86, 0]);
  });

  it('emits align-center (ESC a 1) for center rows and back to left', () => {
    const b = renderEscPos(rows, '58mm');
    const s = decode(b);
    // ESC=27 is marked; 'a' (97) and its operand are printable ASCII.
    // The center row is also bold, so ESC E 1 follows the align before text.
    expect(s).toContain('‹27›a‹1›‹27›E‹1›MY SHOP');
    expect(s).toContain('‹27›a‹0›‹27›E‹0›Item x1');
  });

  it('wraps bold rows in ESC E 1 / ESC E 0', () => {
    const b = renderEscPos(rows, '58mm');
    const s = decode(b);
    expect(s).toContain('‹27›E‹1›MY SHOP');
    expect(s).toContain('‹27›E‹1›TOTAL');
    // bold must be OFF before the cut (no dangling state)
    expect(s.endsWith('‹27›E‹0›‹10›‹10›‹10›‹29›V‹0›')).toBe(true);
  });

  it('right-aligns values flush at 32 cols (58mm)', () => {
    const b = renderEscPos([{ left: 'TOTAL', right: 'SGD 8.50' }], '58mm');
    const printable = stripCmds(decode(b));
    expect(printable).toBe(`TOTAL${' '.repeat(32 - 5 - 8)}SGD 8.50`);
  });

  it('right-aligns values flush at 48 cols (80mm)', () => {
    const b = renderEscPos([{ left: 'TOTAL', right: 'SGD 8.50' }], '80mm');
    expect(stripCmds(decode(b)).length).toBe(48);
  });

  it('truncates an over-long left side so the value still fits', () => {
    const b = renderEscPos([{ left: 'X'.repeat(40), right: '9.99' }], '58mm');
    const printable = stripCmds(decode(b));
    expect(printable.length).toBe(32);
    expect(printable.endsWith('9.99')).toBe(true);
  });

  it('prints rule-only rows as full-width dashes (report path)', () => {
    const b = renderEscPos([{ rule: true }], '58mm');
    expect(decode(b)).toContain('-'.repeat(32));
  });

  it('handles a rule with explicit left text (layoutReceipt path)', () => {
    const b = renderEscPos([{ left: '-'.repeat(32), rule: true }], '58mm');
    expect(decode(b)).toContain('-'.repeat(32));
  });

  it('indents indent:true rows (parity with the HTML renderer)', () => {
    const plain = stripCmds(decode(renderEscPos([{ left: 'reason', right: '1.00' }], '58mm')));
    const indented = stripCmds(decode(renderEscPos([{ left: 'reason', right: '1.00', indent: true }], '58mm')));
    // right-aligned: both fill the full width, value flush right either way —
    // the indent only pushes the left text two spaces in.
    expect(plain.length).toBe(32);
    expect(indented.length).toBe(32);
    expect(indented.startsWith('  reason')).toBe(true);
    expect(plain.startsWith('reason')).toBe(true);
    expect(indented.endsWith('1.00')).toBe(true);
    // left-only rows too (Z-report notes lines)
    expect(stripCmds(decode(renderEscPos([{ left: 'note', indent: true }], '58mm')))).toBe('  note');
  });

  it('encodes non-ASCII row text through CP437', () => {
    const b = renderEscPos([{ left: 'Café' }], '58mm');
    expect(b).toContain(0x82); // é
  });
});

/**
 * Price labels straight to the thermal printer (issue #45).
 *
 * The printer draws the symbol itself (`GS k`), so these assertions are about
 * the COMMAND STREAM — symbology byte, length prefix, payload, and the
 * height/width/HRI settings around it — not about bar geometry (that is the
 * printer's job, and label.test.ts already pins our SVG geometry against
 * ZXing/Zint/ZBar).
 */
describe('barcodes (issue #45)', () => {
  /** Every `GS <op> n` value in the stream, in order. */
  const gs = (bytes: number[], op: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i + 2 < bytes.length; i++) {
      if (bytes[i] === 0x1d && bytes[i + 1] === op) out.push(bytes[i + 2]!);
    }
    return out;
  };

  /** The `GS k m n d1..dn` block, if present. */
  const findBarcode = (bytes: number[]) => {
    for (let i = 0; i + 3 < bytes.length; i++) {
      if (bytes[i] === 0x1d && bytes[i + 1] === 0x6b) {
        const m = bytes[i + 2]!;
        const n = bytes[i + 3]!;
        return { m, n, data: bytes.slice(i + 4, i + 4 + n) };
      }
    }
    return null;
  };

  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

  it('prints UPC-A with the printer geometry and restores its defaults', () => {
    const code = '012345678905';
    const b = renderEscPos([{ barcode: { code, symbology: 'upca' } }], '58mm');

    const k = findBarcode(b);
    expect(k).not.toBeNull();
    expect(k!.m).toBe(65); // UPC-A
    expect(k!.n).toBe(12);
    expect(k!.data).toEqual(ascii(code));

    // GS h: label height 64 first, default 42 restored afterwards
    expect(gs(b, 0x68)).toEqual([64, 42]);
    // GS H: digits under the bars, then off again
    expect(gs(b, 0x48)).toEqual([2, 0]);
    // GS w: 95 modules into 384 dots → width 4, then default 2 restored
    expect(gs(b, 0x77)).toEqual([4, 2]);
  });

  it('uses CODE39 (m=69) for a SKU and sizes the module width to fit', () => {
    const b = renderEscPos([{ barcode: { code: 'RICE-5KG', symbology: 'code39' } }], '58mm');
    const k = findBarcode(b);
    expect(k).not.toBeNull();
    expect(k!.m).toBe(69);
    expect(k!.data).toEqual(ascii('RICE-5KG'));
    // 15 + 8×16 + 15 = 158 modules → floor(384/158) = 2
    expect(gs(b, 0x77)[0]).toBe(2);
  });

  it('picks a module width that fits the line, clamped to 1..6', () => {
    expect(barcodeModuleCount('012345678905', 'upca')).toBe(95);
    expect(barcodeModuleWidth(95, 32)).toBe(4); // UPC-A on 58 mm
    expect(barcodeModuleWidth(254, 32)).toBe(1); // long Code 39 — thin, never clipped
    expect(barcodeModuleWidth(254, 48)).toBe(2); // same code on 80 mm
    expect(barcodeModuleWidth(1, 32)).toBe(6); // clamp high
    expect(barcodeModuleWidth(10_000, 32)).toBe(1); // clamp low
  });

  it('falls back to plain text when the content cannot be encoded', () => {
    const b = renderEscPos([{ barcode: { code: 'café!', symbology: 'upca' } }], '58mm');
    expect(findBarcode(b)).toBeNull(); // no GS k — UPC-A needs 12 digits
    expect(stripCmds(decode(b))).toContain('caf');
    // the throw happens before anything is written, so the printer defaults
    // are never touched on the failure path
    expect(gs(b, 0x68)).toEqual([]);
    expect(gs(b, 0x48)).toEqual([]);
  });

  it('leaves ordinary rows untouched after a barcode', () => {
    const rows: ReceiptRow[] = [{ barcode: { code: '012345678905', symbology: 'upca' } }, { left: 'TOTAL', right: '8.50' }];
    const b = renderEscPos(rows, '58mm');
    const printable = stripCmds(decode(b));
    expect(printable).toContain('TOTAL');
    expect(printable.endsWith('8.50')).toBe(true);
  });
});
