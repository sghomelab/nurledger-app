# Bluetooth Thermal Printing (design, issue #36)

**Status:** DESIGN APPROVED (PR #38 merged) — **implemented** (D6 compile
spike BUILD SUCCESSFUL on RN 0.88 / New Arch · tsc 0 · jest 704/704 ·
AVD: picker + lazy permission + D4 system-dialog default on receipts, X/Z
and price labels verified). **Real-SPP print: DEFERRED TO PRODUCTION (Mas, 2026-12-03)**
— the AVD cannot pair SPP devices, so the physical-printer hop is verified
by real users after release instead of by a pre-release build or phone
session (see the verification plan below; the renderer itself is unit-tested
in `escpos.test.ts`).
**Open items:** **ALL ANSWERED — Mas, 2026-12-03 (pre-build sweep).**
O1 ✅ **Goojprt JP-58H/58K** (2026-12-01) ·
O2 ✅ **receipts + X/Z (2026-12-03) + price labels (#45, 2026-12-05); no M2 unless needed** ·
O3 ✅ **Android-only, iOS limitation documented — NO BLE research spike** ·
O4 ✅ **slot 1.3.0**.
O2–O4 re-verified against the code on 2026-12-03 (`printRowsThermal` is called
from exactly two places — `app/(tabs)/index.tsx` receipts and
`app/(tabs)/shift.tsx` X/Z; `expo-bluetooth-thermal-printer` declares
`platforms: ["android"]` and iOS carries no Bluetooth permission). **Extended
2026-12-05 (Mas: "Fixed #45 and release it in this build too")** — a third
call site, `app/labels/index.tsx`, sends price labels to the printer as a roll
strip; with no printer selected they still go through the share sheet. No open
items remain.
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

- **Target printer (O1 — ANSWERED, Mas on PR #38, 2026-12-01):**
  **Goojprt JP-58H / JP-58K (Bluetooth + USB version)** — 58mm direct-thermal,
  **ESC/POS emulation confirmed** (spec sheets + manual), Bluetooth **Classic
  SPP (RFCOMM)** pairing with PIN `0000` (appears as e.g. `JP58H_7749`), USB
  option also present. Key render params: 48mm effective print width,
  **384 dots/line @ 8 dots/mm → 32 chars/line (Font A)**, no cutter (mini
  sticker form factor — `GS V` cut is a harmless no-op), native barcode/QR
  support (we still render text lines ourselves). Protocol is the standard
  ESC/POS subset (`ESC @`, `ESC a n`, `GS ! n`, `ESC E`, `GS ( k` QR) — the
  same commands the reverse-engineered GOOJPRT PT-210 SDK emits, so no
  vendor-quirk layer expected; `DLE EOT` status reads available for a
  "printer out of paper" check if we want it later.
- **Renderer (pure TS):** an `escpos.ts` builder that turns the existing
  `ReceiptRow[]` (the same source as the on-screen/PDF/HTML receipt) into
  ESC/POS byte commands — text, alignment, wrap at 32 cols, and the existing
  barcode rendering. Pure logic → fully unit-testable (money/rows already
  tested at this layer).
- **Transport (native):** Bluetooth SPP (RFCOMM) socket to a paired device.
  **Lead candidate: `expo-bluetooth-thermal-printer`** (Expo Modules API /
  JSI, claims New Arch + SDK 51+ / RN 0.74+, Android-only, SPP with
  secure→insecure→reflection RFCOMM fallbacks, built-in ESC/POS command set,
  paired-device listing) — an Expo-native module fits this codebase far
  better than the bare-RN forks. Fallback candidates (all forks of
  `react-native-bluetooth-escpos-printer`, bare RN native modules):
  `tp-react-native-bluetooth-printer@1.5.0`, `rn-bluetooth-printer@1.0.1`,
  `ble-react-native-bluetooth-printer@1.5.6` (BLE transport — only relevant
  if the JP-58H's BLE mode is needed, not expected for SPP pairing).
  **Final choice after a compile spike against RN 0.88 / New Arch**
  (peer-dep check per D6). USB OTG (same ESC/POS bytes over `UsbManager`)
  noted as a possible follow-up transport — the printer has a USB port —
  out of scope for M1.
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
| D2 | Transport M1 | Bluetooth SPP (RFCOMM), Android-only; lead candidate `expo-bluetooth-thermal-printer`, final choice after a RN 0.88 / New Arch compile spike | Target printer confirmed (Goojprt JP-58H/58K = Classic SPP + ESC/POS); Expo-native module preferred over bare-RN forks, spike decides |
| D3 | iOS | System dialog stays; BT raw printing not attempted (documented) | iOS blocks SPP; BLE-only support is printer-dependent — false support would be worse than a documented limit |
| D4 | Default printer behavior | System dialog unless the user picks a Bluetooth printer in Settings | Zero change for existing users; opt-in per store |
| D5 | Permissions | Request only when the user opens the Bluetooth printer picker (lazy) | No permission at install; store disclosure updated in the same release |
| D6 | Dependencies | One native module (TBD by spike) + no JS deps otherwise | Policy: peer-dep check vs RN 0.88 / React 19.3, config-plugin/prebuild autolinking verified, New Arch compile proven **before** the implementation PR |
| D7 | Languages | en + ms + fil | App convention |

## 4. Open items — CLOSED (all answered by Mas, 2026-12-03)

- **O1 — Printer model: ✅ ANSWERED (2026-12-01, Mas on PR #38):** Goojprt
  JP-58H/58K Bluetooth+USB. Confirmed ESC/POS + Classic SPP → generic M1
  plan applies, lead library candidate `expo-bluetooth-thermal-printer`
  (see M1). No further input needed on O1.
- **O2 — Scope: ✅ ANSWERED (Mas, 2026-12-03): receipts + X/Z reports;
  M2 (WiFi) only if needed. Labels: ✅ added by Mas on 2026-12-05 ("Fixed #45
  and release it in this build too").** `printRowsThermal` now has three call
  sites — receipts, X/Z and `app/labels/index.tsx`; with no printer selected
  the labels still render HTML through the share sheet exactly as before.
- **O3 — iOS limitation: ✅ ANSWERED (Mas, 2026-12-03): ship Android-only raw
  Bluetooth with the iOS limitation documented, and do NOT spend an M2
  research spike on a BLE transport for iOS.** The conditional BLE probe
  (connect Carol's JP-58H with the official GOOJPRT iOS app) is dropped —
  revisit only if iOS thermal printing becomes a real requirement. The iOS
  story stays: system dialog / AirPrint + Share → PDF, with the reason stated
  in `printers.iosBody` and the user-guide FAQ.
- **O4 — Release slot: ✅ ANSWERED (Mas, 2026-12-03): 1.3.0**, alongside
  onboarding and the refund-path work. Shipped as PR #42.

## 5. Release plan

- Branch `design/bluetooth-printing-36` → this doc (Gate 1). Implementation
  PR after merge + O2–O4 (O1 answered).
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
2. **Device:** *real Android phone + the actual Goojprt JP-58H/58K* (the
   AVD's virtual Bluetooth cannot pair SPP devices — state this in the PR):
   pair (PIN 0000) → picker → test print → receipt + X/Z report print with
   correct money lines at 32 cols/line; system-dialog default unchanged when
   no picker selection; lazy permission prompt appears only on opening the
   picker. USB-OTG fallback spot-check optional (printer has a USB port).
3. **Docs:** guide printing section + FAQ updated (MD + website mirrored,
   worker re-embed byte-identical); #25/#36 replied with the shipped path.

## 7. iOS specifics — what is actually possible (research, 2026-12-01)

Mas asked what "cannot print from iOS without its vendor app" means, and
asked for concrete instructions for the user guide/FAQ. Answer, verified
against multiple independent sources (vendor SDK docs, iOS thermal-printer
plugins, MobiWeb bridge, tauri-plugin-thermal-printer, printzen guide):

**Why the JP-58H cannot print from an iOS app:** iOS exposes **no API for
Bluetooth Classic SPP/RFCOMM** to third-party apps. Classic-profile access
requires an **MFi-certified accessory** (Apple-licensed chip + the
ExternalAccessory framework) — the Goojprt JP-58H is not MFi. This is an OS
restriction, not an app bug: the socket simply does not exist to open. (USB
is equally blocked: iOS only accepts AirPrint-capable printers over a
Lightning/USB-C adapter, and this printer is not AirPrint.)

**The three transports an iOS app CAN use with a generic thermal printer:**

| Transport | Works with JP-58H? | Notes |
|---|---|---|
| **BLE (CoreBluetooth)** | **Unknown — depends on the unit** | Many cheap 58mm printers are dual mode (Classic + BLE). If this unit exposes a BLE service, any iOS app can write ESC/POS bytes to it — no pairing in Settings, the app scans and connects directly. |
| **WiFi (raw TCP 9100 / AirPrint)** | No | JP-58H is Bluetooth + USB only. |
| **Bluetooth Classic SPP** | No (iOS) · Yes (Android) | MFi-only on iOS. |

**Why "vendor app" works:** vendor/companion iOS apps (GOOJPRT, CaysnPrinter)
talk to the printer over **BLE** (or an MFi chip on pricier models) instead of
SPP — that is the only channel they get. **Verification step for Carol:**
install the official GOOJPRT iOS app and connect the printer. If it connects
and prints → the unit has a BLE mode → a future NurLedger iOS BLE transport is
feasible (conditional M2 research item). If it does not → iOS can never print
to this printer, full stop.

**Instructions for the user guide/FAQ (added to `docs/USER-GUIDE.md`):**
1. **Android (recommended for Bluetooth printing):** pair the printer in the
   phone's Bluetooth settings (PIN `0000`) → select it in NurLedger's printer
   picker (M1) → Print.
2. **iPhone/iPad today:** the Print button opens the iOS system dialog, which
   lists **AirPrint (WiFi) printers only** — a Bluetooth-only printer never
   appears there. Workaround that works now: **Share receipt** → PDF → print
   the PDF from anything that opens it (or hand it to the printer's vendor
   app).
3. **Future iOS support** hinges on the BLE-mode check above; documented as
   roadmap in the guide, not as a shipped feature.
