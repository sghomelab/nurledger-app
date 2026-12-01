# Bluetooth Thermal Printing (design, issue #36)

**Status:** DRAFT — awaiting review (merge = design approved).
**Target release:** 1.3.0 (1.2.1 is reserved for §6 PIN gate).
**Related:** issues #36 (BT printer) and #25 (print button "not working" —
same root cause: the system dialog cannot see a Bluetooth-only printer).

## 1. What and why

**Current behavior (verified in code):** every print surface goes through
`expo-print` → the OS print dialog — `Print.printAsync({ html })` for X/Z
reports (`app/(tabs)/shift.tsx`) and now receipts (`app/(tabs)/index.tsx`,
issue #27), `printToFileAsync` for PDF share. On Android that dialog lists
printers discovered by the **Print framework**: WiFi/AirPrint printers and
printers whose **vendor Print Service app** is installed. On iOS it lists
AirPrint printers only.

**The gap:** cheap 58mm thermal printers in this market pair over
**Bluetooth SPP** and ship with no Print Service — so they are invisible to
the dialog. The tester (#36): *"App does not print to printer connected via
Bluetooth, only for printers connected via WiFi."* (#25 — "print button not
working" — is the same failure: the dialog opens with *No printers*.)

## 2. Proposed design (phased)

### M0 — guidance, zero code (ships regardless)

User guide + FAQ: how to print today (WiFi/AirPrint; or install the
printer vendor's Android Print Service app so the system dialog sees the
Bluetooth printer). Closes the confusion in #25 immediately.

### M1 — raw ESC/POS over Bluetooth SPP (Android-first)

- **Renderer (pure TS):** an `escpos.ts` builder that turns the existing
  `ReceiptRow[]` (the same source as the on-screen/PDF/HTML receipt) into
  ESC/POS byte commands — text, alignment, cut, and the existing barcode
  rendering. Pure logic → fully unit-testable (money/rows already tested at
  this layer).
- **Transport (native):** Bluetooth SPP (RFCOMM) socket to a paired device.
  Candidate libraries (npm, 2026-12-01 research — all forks of
  `react-native-bluetooth-escpos-printer`, all bare RN native modules):
  `tp-react-native-bluetooth-printer@1.5.0`, `rn-bluetooth-printer@1.0.1`,
  `ble-react-native-bluetooth-printer@1.5.6` (BLE transport), original
  `react-native-bluetooth-escpos-printer@0.0.5`. **Choice deferred to the
  implementation PR after a compile spike** (O1).
- **Picker:** Settings → Printers (or a prompt on first print): list paired
  Bluetooth devices → select → "Test print". Stored as a `uiSettings` value
  (device name/address), default = system dialog (today's behavior).
- **Permissions:** `BLUETOOTH_CONNECT` + `BLUETOOTH_SCAN` (API 31+),
  legacy `BLUETOOTH`/`BLUETOOTH_ADMIN` (+ location on API ≤ 30 for
  discovery). The app's only permission today is the camera — this is a
  store-disclosure change (Play data-safety + App Store privacy updates) and
  a user-visible runtime prompt.

### M2 (optional) — WiFi raw printing (both platforms)

Same ESC/POS renderer, TCP transport (printer IP, port 9100). Works on iOS
too (no SPP on iOS). Only if M1 leaves an unmet need (O2).

### iOS reality (D3)

iOS does **not** expose Bluetooth SPP to apps (MFi/External Accessory only);
BLE ESC/POS works only if the printer supports BLE (most cheap printers are
SPP-only). **M1 is Android-only**; iOS keeps the system dialog (AirPrint /
WiFi printers), documented in the guide. (O3 confirms this limitation is
acceptable.)

## 3. Decision log

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| D1 | Rendering | Pure-TS ESC/POS builder from the existing `ReceiptRow[]` | One receipt source for screen/PDF/HTML/thermal; unit-testable; no native render code |
| D2 | Transport M1 | Bluetooth SPP (RFCOMM), Android-only, library chosen after a compile spike | SPP is what the market's printers speak; old forks need a RN 0.88 / New Arch compile check before commitment |
| D3 | iOS | System dialog stays; BT raw printing not attempted (documented) | iOS blocks SPP; BLE-only support is printer-dependent — false support would be worse than a documented limit |
| D4 | Default printer behavior | System dialog unless the user picks a Bluetooth printer in Settings | Zero change for existing users; opt-in per store |
| D5 | Permissions | Request only when the user opens the Bluetooth printer picker (lazy) | No permission at install; store disclosure updated in the same release |
| D6 | Dependencies | One native module (TBD by spike) + no JS deps otherwise | Policy: peer-dep check vs RN 0.88 / React 19.3, config-plugin/prebuild autolinking verified, New Arch compile proven **before** the implementation PR |
| D7 | Languages | en + ms + fil | App convention |

## 4. Open items (need Mas's call before build GO)

- **O1 — Printer model:** *which printer does the tester (Carol) actually
  use?* Make/model decides SPP vs BLE and protocol quirks — ask on #36
  before the spike. *Default: proceed with generic ESC/POS SPP.*
- **O2 — Scope:** receipts + X/Z reports (default) · labels too? · M2 (WiFi)
  in the same release or later? *Default: receipts + X/Z; labels later; M2
  only if needed.*
- **O3 — iOS limitation:** ship Android-only raw BT with the iOS limitation
  documented (default) · wait for a cross-platform solution? *Default: yes,
  Android-first.*
- **O4 — Release slot:** 1.3.0 (default) — alongside onboarding and the
  refund-path work? *Default: 1.3.0.*

## 5. Release plan

- Branch `design/bluetooth-printing-36` → this doc (Gate 1). Implementation
  PR after merge + O1–O4.
- **Compile spike first** (hypothesis: *the candidate library builds and
  runs on RN 0.88 / New Arch via `expo prebuild` + local
  `npx expo run:android`* — local gradle build, **no EAS credit**). Any EAS
  build (dev or store) needs Mas's explicit build GO + quota check.
- Store disclosures (permissions) updated in the same release train as the
  feature.

## 6. Verification plan

1. **Gates:** `npx tsc --noEmit` = 0 · `npx jest` all green — new unit tests
   for the ESC/POS builder (rows → expected byte sequences, barcode, cut,
   58mm/80mm widths, ms/fil text encoding).
2. **Device:** *real Android phone + real Bluetooth printer* (the AVD's
   virtual Bluetooth cannot pair SPP devices — state this in the PR): pair →
   picker → test print → receipt + X/Z report print with correct money
   lines; system-dialog default unchanged when no picker selection; lazy
   permission prompt appears only on opening the picker.
3. **Docs:** guide printing section + FAQ updated (MD + website mirrored,
   worker re-embed byte-identical); #25/#36 replied with the shipped path.
