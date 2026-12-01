/**
 * @jest-environment node
 *
 * Refund picker query (issue #20, design D2/O2) against a REAL SQLite engine
 * (node:sqlite) — the picker's scope rules (current shift vs today), newest-
 * first ordering, receipt-number search and caps are exactly the kind of
 * thing a mock cannot catch. Skipped automatically on Node < 22.5.
 */
import type { SQLiteDatabase } from 'expo-sqlite';
import { SCHEMA_SQL } from '../db/schema';
import { getRecentSalesForRefund } from '../repositories/insightsRepository';

jest.mock('../db/database', () => ({ getDb: async () => mockDb }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockDb: any = null;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { DatabaseSync } = require('node:sqlite');
const d = DatabaseSync ? describe : describe.skip;

function mk() {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(SCHEMA_SQL);
  raw.exec(
    "INSERT INTO outlet (id, name, currency, locale, tax_engine, created_at) VALUES ('o1', 'Test', 'SGD', 'en-SG', 'sg_gst_inclusive', 0);",
  );
  mockDb = {
    getAllAsync: async (s: string, p: unknown[] = []) => raw.prepare(s).all(...p),
    getFirstAsync: async (s: string, p: unknown[] = []) => raw.prepare(s).get(...p) ?? null,
    runAsync: async (s: string, p: unknown[] = []) => raw.prepare(s).run(...p),
  };
  return raw;
}

let saleSeq = 0;
function sale(
  raw: ReturnType<typeof mk>,
  opts: { uuid: string; createdAt: number; shiftId?: string | null; status?: string },
) {
  const id = `sale-${++saleSeq}`;
  raw
    .prepare(
      `INSERT INTO sale (id, uuid, outlet_id, shift_id, status, subtotal_minor, total_minor, created_at)
       VALUES (?, ?, 'o1', ?, ?, 1000, 1000, ?)`,
    )
    .run(id, opts.uuid, opts.shiftId ?? null, opts.status ?? 'completed', opts.createdAt);
  return id;
}

d('getRecentSalesForRefund (issue #20 picker)', () => {
  it('shift scope: lists only that shift, newest first, capped at 20', () => {
    const raw = mk();
    // Shift A: 25 sales spread over an hour; shift B + today sales must NOT leak in.
    for (let i = 0; i < 25; i++) {
      sale(raw, { uuid: `AAAA${String(i).padStart(4, '0')}-x`, createdAt: 1000 + i, shiftId: 'shift-a' });
    }
    sale(raw, { uuid: 'BBBB0001-x', createdAt: 5000, shiftId: 'shift-b' });
    sale(raw, { uuid: 'CCCC0001-x', createdAt: 6000, shiftId: null });

    return getRecentSalesForRefund({ shiftId: 'shift-a', fromMs: 0 }, '').then((rows) => {
      expect(rows).toHaveLength(20);
      expect(rows[0]?.uuid).toBe('AAAA0024-x'); // newest first
      expect(rows[19]?.uuid).toBe('AAAA0005-x'); // 25 - 20 = 5 oldest dropped
      expect(rows.every((r) => r.uuid.startsWith('AAAA'))).toBe(true);
    });
  });

  it('today scope (no open shift): created_at >= fromMs, excludes older sales', () => {
    const raw = mk();
    sale(raw, { uuid: 'OLD-1-x', createdAt: 999 });
    sale(raw, { uuid: 'NEW-1-x', createdAt: 1001 });
    sale(raw, { uuid: 'NEW-2-x', createdAt: 2000 });

    return getRecentSalesForRefund({ shiftId: null, fromMs: 1000 }, '').then((rows) => {
      expect(rows.map((r) => r.uuid)).toEqual(['NEW-2-x', 'NEW-1-x']);
    });
  });

  it('receipt search matches the uuid prefix case-insensitively', () => {
    const raw = mk();
    sale(raw, { uuid: 'a1b2c3d4-1111', createdAt: 1 });
    sale(raw, { uuid: 'A1B2C3D4-2222', createdAt: 2 });
    sale(raw, { uuid: 'ffff0000-3333', createdAt: 3 });

    return getRecentSalesForRefund({ shiftId: null, fromMs: 0 }, 'a1b2c3d4').then((rows) => {
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.uuid.toUpperCase().startsWith('A1B2C3D4'))).toBe(true);
    });
  });

  it('empty search returns everything in scope; no matches returns []', async () => {
    const raw = mk();
    sale(raw, { uuid: 'S1-x', createdAt: 1 });
    const all = await getRecentSalesForRefund({ shiftId: null, fromMs: 0 }, '');
    expect(all).toHaveLength(1);
    const none = await getRecentSalesForRefund({ shiftId: null, fromMs: 0 }, 'ZZZZZZZZ');
    expect(none).toEqual([]);
  });

  it('skips non-completed sales (voided) and maps the history shape', async () => {
    const raw = mk();
    sale(raw, { uuid: 'GOOD-x', createdAt: 1 });
    sale(raw, { uuid: 'VOID-x', createdAt: 2, status: 'voided' });
    const rows = await getRecentSalesForRefund({ shiftId: null, fromMs: 0 }, '');
    expect(rows.map((r) => r.uuid)).toEqual(['GOOD-x']);
    // History-shape contract the picker row renders:
    expect(rows[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        createdAt: 1,
        totalMinor: 1000,
        itemCount: 0,
        cashierName: null,
      }),
    );
  });
});
