# Release Notes — NurLedger

Store releases for the iOS App Store and Google Play. Per-milestone
development history (M1–M6 + Post-M6) lives in `MILESTONE-REPORTS.md`;
FR → file/test mapping lives in `FR-COVERAGE.md`.

---

## 1.3.0 — printing, refunds, onboarding & accents (prepared 2026-12-03, extended 2026-12-05; **not built yet**)

> Status (2026-12-05): **release candidate on `main`, no build queued.**
> Gates at this commit: `npx tsc --noEmit` 0 · `npx jest` **704/704**
> (Node 22) · `npx expo prebuild --clean` OK · expo SDK 58.0.22 · **no schema
> migrations** and **no new permissions beyond Bluetooth**. Version bump in
> `app.json`: **1.3.0 / iOS buildNumber 12 / Android versionCode 9** (EAS
> auto-bumps — verify the actual numbers from the IPA `Info.plist` / AAB
> manifest, then sync `app.json`).
>
> **Blocked on:** (a) an explicit build GO in the current exchange + a quota
> check on the expo.dev dashboard; (b) the iOS store-state reconciliation below.
> **(c) RESOLVED (Mas, 2026-12-03): the real-printer E2E is deferred to the
> production release** — no build and no physical-phone session is spent on it
> now; real users test Bluetooth printing after 1.1.0 ships. **Also 2026-12-03:
> BUILD FREEZE — no EAS build of any kind until the iOS 1.1.0 review completes.**
>
> ⚠️ **Bluetooth printing is NOT in the binary currently in review.** The
> attached build **11** is the **1.2.0** binary; Bluetooth (issue #36) ships in
> **1.3.0 / build 12**, which has not been built. So "test Bluetooth on the
> production release" happens at the **1.3.0** submission, after the freeze
> lifts — not when 1.1.0 is approved.

**Store state (verified via API 2026-12-03):**

- **Android:** 1.2.0 / vc8 **live on production** (`status=completed`).
- **iOS:** **never approved.** The only version record is **1.1.0
  `WAITING_FOR_REVIEW`**, with **build 11 (a 1.2.0 binary)** attached and
  `VALID`. Review submission `80d76d18…` is `WAITING_FOR_REVIEW` and holds
  that version; a second submission `5cf8dfea…` is an **empty draft**
  (`READY_FOR_REVIEW`, zero items) — harmless, ignore or delete it in the UI.
  There is **no 1.2.0 and no 1.3.0 version record**. No bank/agreement banner
  is outstanding (confirmed by Mas in the ASC UI, 2026-12-03).
- **Decision (Mas, 2026-12-03): do NOT withdraw 1.1.0 — let the review
  finish, then release it.** Consequence accepted: the store entry will read
  **1.1.0** while the binary inside is the 1.2.0 build, and 1.3.0 follows as
  the next version. **No `eas submit` for iOS until then.**
- **Decision (Mas, 2026-12-03): BUILD FREEZE — no EAS build of any kind
  until the 1.1.0 review completes.** The quota check + explicit build GO are
  still required afterwards; they simply cannot be acted on yet.

**What's in 1.3.0** — all four requested features, AVD-verified:

- **Bluetooth thermal printing (#36, PR #42)** — ESC/POS renderer
  (`src/lib/escpos.ts`: CP437, align/bold/cut/feed, native `GS k` barcodes) +
  SPP transport (`useThermalPrinter`) + **Settings → Print & export →
  Bluetooth printer** picker. Receipts, X/Z reports **and price labels** print
  directly when a printer is selected; with none selected everything falls back
  to the system print dialog / share sheet, so existing users see zero change.
  **Price labels (#45, added 2026-12-05)** — `buildLabelRows` turns the same
  `LabelItem[]` into rows so the printer draws UPC-A / Code 39 itself (`GS h`
  64 · `GS w` fitted to the line · `GS H` digits under the bars), which is what
  keeps them scannable; the button switches from *Generate & Share* to
  *Print labels*, and an unreachable printer fails loudly instead of silently
  sharing a file. Android-first (iOS has no SPP/MFi path —
  documented in the FAQ). New Android permissions: `BLUETOOTH`,
  `BLUETOOTH_ADMIN`, `BLUETOOTH_CONNECT` (runtime prompt, no location/scan).
- **Cashier personal-PIN gate (#33, PR #39)** — store switch (Settings →
  Security, **on by default**) that requires the **cashier's own PIN** for
  refunds, price overrides and discounts; owners/managers act directly; a
  cashier with no PIN is blocked with a clear message; every confirmation is
  audit-logged as that person's own. Switch OFF = the previous manager/owner
  PIN behaviour.
- **Shorter refund path (#37, PR #40)** — refund arrow in the **Sell header**
  and a **Refund a sale** card on **Shift**, both landing on a recent-sales
  picker (this shift / today, receipt-number search) → sale → Refund. The
  Insights → History route still works.
- **First-launch onboarding (#31, PR #41)** — 4-screen welcome carousel shown
  once on a fresh install (value props, how selling works, PIN/security,
  set-up choices), **Next + dot indicators with no Skip button** (design D2 —
  no swipe, no gesture dependency), never re-shown after completion and
  re-shown after a factory reset. All 10 strings in en/ms/fil.
- **One-tap history (#16, PR #43)** — the clock icon in the Sell header
  deep-links straight to Insights → History; re-tapping works even when
  Insights is already mounted; the tab bar still respects the user's last
  sub-tab.
- **Accent colours (#22, PR #44)** — **Indigo (default) · Blue · Violet ·
  Sky** in Settings → Theme, overlaying only `primary`/`primarySoft` (light +
  dark shades). Hues with a semantic twin (emerald/amber/rose) are
  deliberately excluded so a primary button can never look like a status
  message; corrupt stored values fall back to indigo. Per-device.
- **Email receipt (#19)** — already shipped in 1.1.0 (email sheet + QR scan +
  "Ask to email the receipt"); re-verified, no further code needed.

**Issues re-verified and fixed in this round** (device, 2026-12-03):
#8 stocktake rendering · #17 refund restock layout · #24 sync banner spacing ·
#10/#11 Add-Product scan buttons · #35 landscape rotation · #18 report naming
("Shift snapshot" / "Shift Close — Z-Report"). Remaining genuine gaps: #5
(long-press auto-fill — no design yet) and the real-printer E2E above; the
other open issues are shipped-but-awaiting-tester-verification and close in one
pass after Carol's check.

**Known limitations**

- Bluetooth printing is **Android-only** (iOS SPP/MFi wall; use AirPrint/PDF).
- Real-printer output is **not yet verified on hardware** — the AVD cannot pair
  SPP. The permission prompt, the system-dialog fallback and both print call
  sites are AVD-verified (`printspooler` confirmed).
- 1.3.0 has **not been built**; no store submission has been attempted.

---

## 1.2.0 — cashier authentication & register lock (built 2026-11-19)

> Status (2026-11-19): **both platforms built from the SAME commit `aa1df33`**
> (Mas's explicit build GO). iOS 1.2.0 = **build 11** (EAS auto-bumped the
> configured 10 → 11; verified from the IPA `Info.plist`, not the CLI) —
> binary uploaded to App Store Connect via `eas submit --path` (the known
> non-interactive trap fired again: EAS build showed FINISHED without the ASC
> upload; recovered with zero credits, per the 1.1.0 playbook). Android 1.2.0
> = **vc7** — AAB artifact verified (`com.nurlogic.nurledger` / 1.2.0 / vc7);
> Play submission pending Mas's track decision.
>
> EAS builds: iOS `db58a78a-a0bb-44a5-9bfe-5052ea9eea7c` / Android
> `d01fa953-0adc-4e00-8683-43942be28e87`. Gates at queue time: tsc 0 · jest
> 643/643 (Node 22) · `prebuild --clean` OK · expo SDK 58.0.22 · app.json
> auto-increment drift committed `37ed2a9`.

**What's in 1.2.0:**

- **Cashier authentication & register lock (issue #26)** — full 4-stage security
  feature:
  - **Store PIN + one-time offline recovery code** (owner-only master key;
    generated and displayed once at setup with Copy / Print / Email me; stored
    as a salted hash in the device Keystore — never in SQLite). Forgotten Store
    PIN recovery via the 12-digit code available from the lock screen and from
    Security Settings ("Forgot the Store PIN?").
  - **SHA-256 hash-chained audit log** (`security_events` table, insert-only —
    same discipline as the stock ledger). Any edit or deletion of an old row
    breaks the chain; integrity verified automatically at every Z-report close
    and on-demand from Security Settings. Chain status shown on the printed /
    exported Z-report.
  - **Configurable idle auto-lock** (Never / 1 / 5 / 15 / 30 min, default 5
    min). Any screen tap resets the timer; returning from device sleep
    re-evaluates immediately. Soft-lock guard: the register is never locked
    when no PIN could open it ("No PIN set = open access" — single-operator
    shops unaffected).
  - **Full-screen terminal lock screen** (native Modal — covers in-app modals;
    Android back key swallowed). Unlocks with any PIN: locked user's own PIN →
    resume; another user's PIN → register transfers (logged `user_switch`);
    Store PIN → register runs as Owner. Progressive 4–8 digit matching.
    Prefix-collision guard: a new PIN that extends an existing PIN is rejected
    at creation time.
  - **Security Settings** (owner only): set/change Store PIN, reset any cashier
    PIN, adjust auto-lock timeout, run manual audit-log integrity check.
  - **Privilege gates**: close-shift and X-report require owner/manager PIN when
    a cashier is active; open-shift proves identity when active user has a PIN.
  - **i18n** in English, Bahasa Melayu, Filipino for all security strings.
- **Receipt PDF share (issue #30)** — a Share button on the Payment Successful
  screen hands the receipt to the system share sheet as a PDF (same HTML layout
  as the on-screen receipt). Works alongside the existing Email option.
- **iOS back-label fix (issue #7, folded from 1.1.1)** — `(tabs)` route-group
  label no longer appears in the navigation back button on iOS.

---

## 1.1.0 — tester enhancement batch (2026-11-17)

> Status (2026-11-17): **both platforms built from the SAME commit `8106800`**
> (Mas's explicit GO, "Go BUILD on both platforms"). iOS 1.1.0 = **build 9**
> (EAS auto-bumped the configured 8 → 9; verified from the IPA
> `Info.plist`, not the CLI) — binary in App Store Connect (TestFlight once
> Apple's processing clears; the EAS submit job auto-creates the v1.1.0 entry
> and files it for review). Android 1.1.0 = **vc5** — EAS `preview`
> (internal) build, APK artifact sent to testers. Gates at queue time: tsc 0;
> jest 510/510; expo SDK 58.0.22; `prebuild --clean` OK.
>
> EAS builds: Android `0588fc4b-6809-40f2-a5a1-b184be7dc488` (preview),
> iOS `5f6cf0dc-0bc9-44ba-a7fb-010ababbff14` (production). The known
> non-interactive trap fired again — the iOS store build showed FINISHED but
> was NOT uploaded to ASC — recovered with zero credits: pull the IPA
> artifact → verify `Info.plist` → `eas submit --platform ios --path
> <ipa> --non-interactive` (ASC build 9 confirmed via the ASC API).
>
> All 21 tester issues (GitHub #2–#24) got replies on their threads; the
> issues stay open until testers verify on 1.1.0, then they are closed in
> one pass.

**What's in 1.1.0** — the full tester-feedback round, all device-verified:

- **Camera barcode scanning** (#5/#10/#11/#12) — built-in camera scanner
  (expo-camera + BarcodeScanner, torch support) on the **Sell tab** (camera
  icon beside the scan field — one tap, item added) and on **Add/edit
  product** (product barcode AND carton barcode). Keyboard-wedge and typed
  entry unchanged. Camera is now the app's only permission, requested only
  when the scanner opens.
- **Gear icon = global Settings entry** (#6/#15/#21) — ⚙ at the top right
  of the Sell tab header; replaces the buried Shift-tab "Change" path.
  Leaked "(tabs)" route-group labels on pushed screens are gone (#7/#9/#15).
- **Insights is tabbed** (#23/#16) — **Overview** (KPIs, Payment Mix,
  extended KPIs) · **Financials** (Profit & Loss, inventory asset position,
  operating expenses) · **Products** (top sellers/ABC, stockout forecast) ·
  **History** (searchable sales + CSV export) — the period selector applies
  to all tabs. This is now the standard refund path (History → tap a sale →
  Refund).
- **X/Z report print + share** (#13/#14/#2) — every report sheet has
  **Print** (system print dialog) and **Save / share PDF** via a pure
  `buildReportHtml` renderer; **Settings → Print & export** is the one-stop
  hub for labels, CSV, POs and reports.
- **Report naming + full localization** (#18) — tiles "Shift snapshot" /
  "Shift Close"; reports titled **"Shift Snapshot — X-Report"** /
  **"Shift Close — Z-Report"** (en; ms "Snapshot shift — Laporan X" /
  "Penutupan shift — Laporan Z"; fil equivalents); the printed HTML's row
  labels and the close-sheet hint follow the app language
  (`reportHtml` labels option, en fallback unit-tested).
- **Email receipt** (#19) — Settings → Receipt → "Ask to email the receipt";
  after each payment the register offers to email the receipt (typed address
  or scanned email QR).
- **App themes** (#22) — Settings → Theme: Light / Dark / System
  (per-device; follows the platform dark mode).
- **Refund restock placement** (#17) — the restock toggle moved up beside
  the product description with a compact label (no more scrolled-away
  control; product text wraps).
- **Sync button spacing** (#24) — the Cloud-card "Sync now" row had 0 pt
  vertical gap to the row above and read as an overlap in its disabled
  state; +8 pt `marginTop`.
- **Back buttons on iOS** (#1/#4/#8) — pushed screens navigate back
  correctly (1.0.1 carry-over fixes confirmed in this build).
- **i18n** — 651 keys × 3 languages, compiler-enforced parity; no
  hardcoded user-facing strings remain in the report surfaces.

**Docs** — `docs/USER-GUIDE.md` rewritten against the 1.1.0 UI (camera
scanning, tabbed Insights, report names, gear entry, print hub, themes,
email receipts) and the **Supabase onboarding** section reworked from real
tester Q&A (401 = wrong `anon public` key after the 1.0.1 ping fix, key
location, service_role warning, free-project sleep, schema-upgrade messages,
owner-only invite codes, confirm-email guidance).

---

## 1.0.0 — submitted (2026-11-09): first release

> Status (2026-11-09): **iOS 1.0.0 (build 3) is `WAITING_FOR_REVIEW`
> on App Store Connect; Android 1.0.0 (vc3) production rollout STARTED
> (`status=completed` via Play API, 100%), in Google's first-release
> review — becomes Available when it clears.** Both built 2026-11-09
> from the SAME commit `f40d0ce` (two EAS production builds, the only
> 1.0.0 builds — Mas's GO with all three gate elements: ASC app id,
> Play app + SA, credit balance $19). EAS `5d5508e7-e84d-4577-83f8-2f586987ad85`
> (Android) / `0c0adea6-b985-4bfc-9608-e9275d96c845` (iOS). Real
> artifact numbers verified from the files, not the CLI: AAB
> `versionCode 3` / `versionName 1.0.0`; IPA `CFBundleVersion 3` /
> `1.0.0` (configured 2 → EAS autoIncrement → 3; app.json sync
> committed `0957853`). Gates at build time: tsc 0 errors; jest
> 544/544; full smoke test on the production AAB (below).
>
> - **Android (vc3):** internal track first (verified
>   `status=completed`, not halted), then store presence completed via
>   Play API (title 30c, short 80c + full description 1368c — same
>   copy as iOS, icon 512×512, feature graphic 1024×500, 3 phone
>   screenshots), privacy policy `https://nurlogic.ai/privacy` +
>   website `https://nurlogic.ai` + release notes (445 chars) set in
>   the console, and Mas clicked "Start rollout to production" (the
>   FIRST production publish on a draft app is console-only — Play
>   API refuses it; see `LESSONS-LEARNT.md`). Verified: `production →
>   1.0.0, vc3, status=completed`. The app is now "activated" — all
>   future Android releases are API-automatable.
> - **iOS (build 3):** `eas submit --path nurledger.ipa` → binary
>   VALID in ASC (build `7ae4d0ee-1837-49f0-b9fb-cfa91f52d9ea`);
>   manual ASC REST recipe (EAS's auto version-create did not
>   complete — the existing placeholder version "1.0" was renamed to
>   1.0.0 and build 3 attached; creating a new version 409'd while
>   the placeholder existed in preparation). All API-reachable
>   metadata set + re-read: description, keywords (69c), supportUrl,
>   copyright, privacyPolicyUrl, subtitle "Offline POS & Stock",
>   contentRights, full age-rating questionnaire → 4+,
>   appStoreReviewDetails. Six console-only blockers cleared by Mas
>   (pricing Free, primary category Business, app-privacy data-usage
>   answers, review contact, demo account off, screenshots).
>   Screenshots were captured on the production universal APK on
>   exact-resolution AVDs (iPhone 1290×2796 `APP_IPHONE_67` ×3,
>   iPad 13" 2064×2752 `APP_IPAD_PRO_3GEN_129` ×2) and uploaded via
>   the ASC API. Submitted → verified `WAITING_FOR_REVIEW`. Awaits
>   Apple's review (typically 24–48h); if rejected → Resolution
>   Center reply (web UI only) then API resubmit.

**What's in 1.0.0** — the complete first-release feature set, built
across M1–M6 + Post-M6, each device-verified (see `FR-COVERAGE.md`
for the FR → files/tests audit and `MILESTONE-REPORTS.md` for the
evidence):

- **Register (M2)** — scan (keyboard-wedge/typed, incl. carton
  barcodes) or search; weighed items via scale barcodes (grams,
  per-kg rates); cart with qty/line-discount/order-discount; cash
  (tender/change), card, mobile, QR (reference stub), split payments;
  on-screen receipts; FIFO cost + live margin on every line; stock
  decrements in the same atomic transaction as the sale — **offline**.
- **Inventory (M3/M6)** — product detail (margin %, min/max,
  velocity, lots, ledger tail); stock adjustments with required
  reason; blind/visible stocktake (PIN-gated apply); purchase orders
  with batch receiving → lots + FIFO cost layers, carton break,
  supplier master, PO share; label printing (58mm roll / A4, real
  scannable barcodes); CSV import/export with row-level validation;
  margin-compression warnings with suggested price (never
  auto-applied).
- **Expiry (M3)** — FEFO radar: batches ranked nearest-expiry first,
  colour-coded urgency, expiry-waste totals.
- **Insights (M4/Post-M6)** — KPI cards (net basis) + extended KPIs
  (markup, turnover, GMROI, shrinkage, fill rate…) for Today /
  Current period / All time; Payment Mix tile; top sellers
  (velocity/ABC); stockout forecast; searchable sales history + CSV
  export; refunds start here (line-level qty ≤ sold, reason required,
  per-line restock, PIN-gated; exact full-refund invariant; Z-report
  Refunds line).
- **Shifts (M4)** — open with float (register locked when closed),
  cash in/out with reason, X-report anytime, close → counted vs
  expected → over/short/exact + persisted Z-report; fully offline.
- **Roles & PINs (M4/Post-M6)** — Owner/Manager/Cashier; 7
  PIN-gated actions (discounts, price overrides, stock adjust,
  stocktake apply, refunds, close shift, settings); progressive
  4–8 digit PIN matching (CR-15); salted-hash storage; single-action
  unlocks, never persisted.
- **Cloud sync (M5/M6/Post-M6, optional, OFF by default)** — BYO
  Supabase (ADR-010: the store owns its own free project; the vendor
  never sees the data); idempotent outbox (client UUIDs); pull
  deltas with LWW + audit; stock recomputed server-side, never
  client-merged; two-device convergence proven (9/9 E2E); invite
  codes for extra devices; rejected-upload quarantine; in-app
  **Delete cloud account** (schema v8); lossless
  disconnect/reconnect.
- **Locale engines (Post-M3/M5)** — any ISO currency (zero-decimal
  aware), tax presets (SG GST 9% incl, MY SST 10% incl, EU VAT 21%
  excl, **PH VAT 12% incl**) + custom rates; per-locale payment
  methods (incl. GCash/Maya/QR Ph in en-PH); per-locale scale
  barcodes. Nothing is hardcoded to a country.
- **Languages (M6 + 1.0.0)** — UI in **English, Bahasa Melayu and
  Filipino**, device-local toggle, persisted, compiler-enforced key
  parity.
- **Packaging (M6/1.0.0)** — no special permissions (no camera, no
  Bluetooth); `allowBackup=false`; session token in the platform
  keystore; `ITSAppUsesNonExemptEncryption=false`; tablet support
  (iPad screenshots in the store listing); 544 unit tests.

**Smoke test (production AAB, cs-test AVD, 2026-11-09)** — all
flows from the real release binary: first run + sample data → open
shift → sell (SGD 8.50, 9% GST incl, FIFO margin 54%) → tender
change → refund (reason sheet, restock 21→22) → PIN gates (owner→
cashier no PIN, cashier→owner PIN, wrong PIN rejected) → Insights
consistency → **offline sale with wifi+data disabled** → X-report →
close shift + Z-report (variance 0.00 Exact) → Settings language
(EN/BM/Fil all present). Full detail:
`docs/handoff/reports/0003-report.md`.

### Store "What's new" (Android, 445 chars — read back from the Play API)

```
NurLedger 1.0.0 — offline-first POS & inventory for small grocery stores.

• Fast checkout: barcode scan, cash with auto change, recorded card/QR/e-wallet
• Live stock with FIFO cost & margin, stocktakes, expiry radar
• One-tap refunds with restock + return reasons
• Shifts with X- and Z-reports and cash variance
• PIN-protected owner, manager & cashier roles
• Works with zero internet; optional cloud sync

English · Bahasa Melayu · Filipino
```

(iOS has no "What's new" on a first version — `whatsNew` is
persistently `409` in this ASC API version and is optional for v1.)

### Not verified before submission (stated per spec)

- **Real iPad / iPhone device checks** — store screenshots came from
  exact-resolution Android AVDs (RN UI renders platform-identically);
  hardware verification remains a §8 gate before widening beyond
  internal testers.
- **Cloud setup wizard on a live Supabase project** — verified only
  against a local Supabase instance (two-device E2E, 9/9); the
  hosted-project path (DNS, email confirmation, free-plan pause) is
  untested.
- **Release-build hygiene** (no dev menu, `allowBackup=false`,
  minimal permissions) was passed on a clean 1.0.0 APK in a prior
  task; config unchanged since.

### Known issues

- **KNOW-1 (fix in 1.0.1):** the shift **opening-float** numeric
  field places the cursor at index 0 (before the initial "0" of
  "0.00"), so typed digits **prepend** and a typed value N is stored
  as **10×N** (typed 100 → "1,000.00" persisted on the shift card).
  Reproducible on the production build; state-dependent (the
  close-shift counted-cash field behaved correctly in one pass).
  Money-amount input bug — must be fixed before any real store use.
  Full repro + the audit of other controlled numeric fields:
  `TODO.md`.
