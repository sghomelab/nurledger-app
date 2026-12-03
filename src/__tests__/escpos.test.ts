/**
 * ESC/POS renderer (issue #36, design BLUETOOTH-PRINTING D1) — rows → bytes.
 * Pure: no native module involved (that's src/hooks/useThermalPrinter.ts).
 */

import { renderEscPos, encodeEscPosText, foldSmart } from '../lib/escpos';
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
