/**
 * Bluetooth SPP thermal-print transport (issue #36, design BLUETOOTH-PRINTING
 * D2/D4/D5) — the native-module side of the pure `src/lib/escpos.ts` renderer.
 *
 * - **Android-only, lazily required** (D3): `expo-bluetooth-thermal-printer`
 *   is an Expo Modules package with `platforms: ["android"]`, and its JS
 *   entry calls `requireNativeModule(...)` at IMPORT time — a top-level import
 *   would throw on iOS. Metro still bundles the JS; the Platform guard means
 *   iOS never executes it.
 * - **D4:** a stored printer selection routes prints here; NO selection (or
 *   iOS, or unsupported) → `not-configured` → the caller keeps today's system
 *   print dialog, byte-for-byte.
 * - **D5 (lazy permission):** the runtime `BLUETOOTH_CONNECT` request happens
 *   only when the picker opens (`ensureBtPermission`), never at install and
 *   never from the print path — a revoked permission surfaces as a failed
 *   connect with a clear message.
 */

import { PermissionsAndroid, Platform } from 'react-native';
import { renderEscPos } from '../lib/escpos';
import { getBtPrinter } from '../repositories/uiSettingsRepository';
import type { ReceiptRow, ReceiptWidth } from '../lib/receipt';

export interface PairedPrinter {
  name: string;
  address: string;
}

type BtModule = typeof import('expo-bluetooth-thermal-printer');

// Ambient declaration: the tsconfig has no node types (types: ["jest"]), and
// this is a type-only erase — the runtime `require` below is handled by Metro.
declare function require(id: string): BtModule;

let cachedModule: BtModule | null | undefined;

function btModule(): BtModule | null {
  if (Platform.OS !== 'android') return null;
  if (cachedModule === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      cachedModule = require('expo-bluetooth-thermal-printer');
    } catch {
      cachedModule = null; // module missing/broken → treat as unsupported
    }
  }
  return cachedModule;
}

/** True when this platform can raw-print over Bluetooth SPP (Android only). */
export function isThermalPrintingSupported(): boolean {
  return Platform.OS === 'android' && btModule() !== null;
}

/**
 * D5 — the ONE runtime permission request, called by the picker on open.
 * API ≤ 30: `BLUETOOTH`/`BLUETOOTH_ADMIN` are install-time normal permissions
 * (nothing to ask). API 31+: `BLUETOOTH_CONNECT` is a dangerous permission.
 */
export async function ensureBtPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (typeof Platform.Version === 'number' && Platform.Version < 31) return true;
  try {
    if (await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT)) return true;
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
    return res === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

/** Bonded (already-paired) devices — pairing itself happens in system settings. */
export async function listPairedPrinters(): Promise<PairedPrinter[]> {
  const m = btModule();
  if (!m) return [];
  try {
    return m.getBondedDevices();
  } catch {
    return []; // permission revoked since the picker opened, or no adapter
  }
}

export async function isBluetoothOn(): Promise<boolean> {
  const m = btModule();
  if (!m) return false;
  try {
    return m.isBluetoothEnabled();
  } catch {
    return false;
  }
}

export type ThermalPrintResult =
  | { outcome: 'sent' }
  | { outcome: 'not-configured' }
  | { outcome: 'failed'; error: string };

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Send ONE rendered receipt/report to the stored Bluetooth printer
 * (connect → write → disconnect, one shot per print). Returns:
 *   `not-configured` — no printer selected (caller falls back to the system
 *                      print dialog — the D4 default), or unsupported platform;
 *   `sent`           — bytes written and flushed;
 *   `failed`         — printer selected but unreachable (off, out of range,
 *                      permission revoked…) with the native error message.
 */
export async function printRowsThermal(
  rows: ReceiptRow[],
  width: ReceiptWidth,
): Promise<ThermalPrintResult> {
  const m = btModule();
  if (!m) return { outcome: 'not-configured' };
  const printer = await getBtPrinter();
  if (!printer) return { outcome: 'not-configured' };

  try {
    await m.connect(printer.address);
  } catch (e) {
    return { outcome: 'failed', error: errMsg(e) };
  }
  try {
    await m.writeBytes(renderEscPos(rows, width));
    return { outcome: 'sent' };
  } catch (e) {
    return { outcome: 'failed', error: errMsg(e) };
  } finally {
    try {
      m.disconnect();
    } catch {
      // already gone — the socket closes itself on process death anyway
    }
  }
}
