/**
 * Printer repository — device-local Bluetooth printer selection.
 *
 * Kept separate from `uiSettingsRepository` so the printing feature owns its
 * own keys (`printer.address` / `printer.name`) and can be reviewed, tested
 * and removed independently of the general UI preferences (same table, same
 * non-synced rule). Issue #36 / design BLUETOOTH-PRINTING D4.
 */

import { getDb } from '../db/database';

export interface BtPrinter {
  address: string;
  name: string;
}

const PRINTER_ADDRESS_KEY = 'printer.address';
const PRINTER_NAME_KEY = 'printer.name';

/**
 * The selected Bluetooth printer — `null` (or an address that is no longer
 * paired) means the SYSTEM PRINT DIALOG (today's behavior, D4: opt-in per
 * device, zero change for existing users). Stored as two settings rows so the
 * picker can show a friendly name without re-querying the adapter.
 */
export async function getBtPrinter(): Promise<BtPrinter | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ address: string | null }>(
    `SELECT value AS address FROM settings WHERE key = '${PRINTER_ADDRESS_KEY}'`,
  );
  const address = row?.address;
  if (!address) return null;
  const nameRow = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM settings WHERE key = '${PRINTER_NAME_KEY}'`,
  );
  return { address, name: nameRow?.value ?? address };
}

export async function setBtPrinter(printer: BtPrinter): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    PRINTER_ADDRESS_KEY,
    printer.address,
  ]);
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
    PRINTER_NAME_KEY,
    printer.name,
  ]);
}

/** Clear the selection → back to the system print dialog (D4 default). */
export async function clearBtPrinter(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM settings WHERE key = ?', [PRINTER_ADDRESS_KEY]);
  await db.runAsync('DELETE FROM settings WHERE key = ?', [PRINTER_NAME_KEY]);
}
