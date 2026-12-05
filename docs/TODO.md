# TODO / Roadmap

_Last updated: 2026-12-03 — **1.2.0 live on Android (vc8); iOS store
state needs reconciliation; 1.3.0 prepared on `main`, not built
(second-round review fixes + the pre-build question sweep closed
2026-12-03).** Store states and per-release detail are tracked in
`RELEASE-NOTES.md`; this file is what to do next._

## Next release — 1.3.0 (**built & submitted 2026-12-05**)

- [x] **KNOW-1 fixed** — the opening-float field no longer starts as
      "0.00" with the cursor at index 0: `initialMoneyText(0)` returns
      an empty string (`src/lib/money.ts`), with a regression test
      (`money.test.ts` → `initialMoneyText — KNOW-1 regression`).
      The float, discount, price-override and shift cash prompts all
      start empty (no "0.00" to prepend into).
- [x] **Real-printer E2E — DEFERRED TO PRODUCTION (Mas, 2026-12-03).**
      The AVD cannot pair SPP, so this was the only unverified user path in
      1.3.0. Mas's call: **do not spend a build or a phone session on it now** —
      wait for the iOS 1.1.0 review to finish, release, and let real users test
      Bluetooth printing on the production release instead. The code path is
      still covered by `escpos.test.ts` (18 cases: encoding, alignment,
      right-align flush at 32/48 cols, wrap, indent, cut) and the AVD covers
      the picker/permission/dialog flow; only the physical SPP hop is untested.
      **If production printing fails, it is a fix + rebuild, not a design gap.**
- [x] **BUILD FREEZE (Mas, 2026-12-03): no EAS build of any kind until the
      iOS 1.1.0 review completes.** This overrides the standing quota/GO
      checklist as a *timing* rule — the GO + quota check are still required
      afterwards, they just cannot be acted on yet. 1.3.0 stays a prepared,
      unbuilt release candidate on `main`.
- [ ] **iOS store reconciliation** — ASC currently holds only version
      **1.1.0 `WAITING_FOR_REVIEW`** (submitted 22 Nov) with a **1.2.0
      build** attached; withdraw it in the ASC UI, then submit 1.3.0
      (build 13). Bank account + Paid Apps Agreement still pending.
- [x] **Pre-build question sweep CLEARED (Mas, 2026-12-03)** — every
      design-doc open item is now an explicit answer, not a documented
      default: refund path O2 current shift/today cap 20 · O3 via sale
      detail · O4 1.3.0; Bluetooth O2 receipts + X/Z (+ price labels, #45, added
      2026-12-05) ·
      O3 Android-only, **no BLE research spike** · O4 1.3.0; onboarding O2
      no "Watch intro again" · O3 all three languages · O4 re-show after
      factory reset. PIN gate O1–O4 were answered 2026-12-01. Each was
      re-verified against the code the same day (see the three design
      docs' §"Open items — CLOSED"). **Nothing left to answer before a
      build except quota + the GO.**
- [x] **BUILT AND SUBMITTED (2026-12-05)** — Mas's explicit GO + quota
      confirmed. **Same commit both platforms: `e82bd50`.**
      - Android EAS `cb3e6442` → AAB **1.3.0 / vc10** → Play **production**
        track, API `status=completed`.
      - iOS EAS `cae60ce5` → IPA **1.3.0 / build 13** (verified from
        `Info.plist`) → uploaded, build `VALID`, attached to the **1.3.0**
        version record → **`WAITING_FOR_REVIEW`**.
      - The stuck 1.1.0 submission was **withdrawn** and its record **renamed
        to 1.3.0**, preserving all 7 screenshots + metadata.
      - `app.json` drift committed (buildNumber **13**, versionCode **10**).
- [ ] **Wait for Apple's review decision** (and Play's review of 1.3.0).
      If Apple raises the bank account / Paid Apps Agreement at approval,
      that is a console action for Mas.

## Open release gates — before widening beyond internal testers (§8)

1.0.0 went out to internal tracks + public first-release review
while these were still open (documented in `RELEASE-NOTES.md` →
"Not verified before submission"). They must clear before inviting
beyond the first testers:

- [ ] **Real iPad + iPhone device checks** — tablet layout pass
      (`supportsTablet: true` is in the shipped build; iPad
      screenshots are in the store listing), plus the iOS-only paths
      (share sheets, keyboard behaviour, secure-store sign-in
      restore).
- [ ] **Cloud wizard on a hosted Supabase project** — a live run of
      the whole wizard (sign-up → project → script → claim code →
      owner login → sync ON → second device via invite code) on a
      throwaway hosted project; also the free-plan
      pause/wake path.
- [ ] **Real-device failure paths** — flaky network mid-drain,
      server-side rejects mid-batch (rejected-upload quarantine UX),
      pull with a stale local schema (upgrade-script prompt).
- [ ] **Native-speaker review of Filipino + Bahasa Melayu** — both
      dictionaries were written by the developers; a native review
      is the §8 gate.
- [ ] **Legal sign-off** — PH: not a BIR-registered receipting
      system (wording in the guide + store listings), Data Privacy
      Act duties of the store owner; PDPA/GDPR-lite posture (NFR-9)
      of the BYO-cloud design.
- [ ] **Support process + tester triage** — `https://nurlogic.ai/support`
      is live; define who answers and how tester reports (the §7
      briefing text in `docs/handoff/reports/0003-report.md`) get
      triaged.

## v2 (explicitly out of 1.0.0)

- **FR-100 — camera scan** — ✅ **done in 1.1.0** (2026-11-17;
  `expo-camera` + BarcodeScanner on Sell + Add/edit product, torch).
  Keyboard-wedge + typed barcodes + scale barcodes still work as before.
- **FR-109 / FR-604 tail — physical ESC/POS printing + re-print from
  history.** ✅ **shipped in 1.3.0** (#36) for Android Bluetooth
  printers; iOS uses AirPrint/PDF (no SPP/MFi path).
- **FR-106 — held / parked orders.** The schema exists, there is no
  UI, and it was never built — **decision taken at the 1.0.0 docs
  sync (2026-11-09): parked for v2**, not a v1 gap. (One active
  order at a time is the shipped behaviour.)
- **FR-605 — e-invoicing adapters** (interface scope only).
- **FR-315 — stock transfers between outlets** (schema-ready, no
  v1 UI — v1 is single-outlet).
- **Loyalty** (NFR-9 consent flow) — out of launch scope; nothing
  collects loyalty data yet.

## Engineering debt

- CI for the 544-test suite (currently run on the dev machine).
- `app/(tabs)/insights.tsx` is a large screen; the Payment Mix tile
  is not i18n'd (the Insights tab is outside the M6 i18n sweep by
  convention — English chrome, business-locale data).
