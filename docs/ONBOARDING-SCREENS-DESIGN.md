# Onboarding Screens — Design (issue #31)

**Status:** DESIGN APPROVED (PR #32 merged) — implemented (tsc 0 · jest 48/48
· AVD-verified: fresh install → 4 screens → Get started → choice screen →
app; never re-shows on relaunch; re-shows after Reset all data; en/ms/fil +
tablet landscape render).
**Open items:** **ALL ANSWERED — Mas, 2026-12-03 (pre-build sweep).**
O1 ✅ **4 screens** (adds the safety teaser, 2026-12-01) ·
O2 ✅ **no "Watch intro again" in 1.3.0** · O3 ✅ **all three languages** ·
O4 ✅ **re-show after factory reset**.
O2–O4 re-verified against the code on 2026-12-03 (no replay entry exists
anywhere in `src`/`app`; the 10 `onb.*` keys are present in en, ms and fil;
`resetAllData` deletes every table row — including `settings.seeded_v1` — so
the first-run gate re-evaluates and the carousel returns). No open items
remain.
**Target release:** 1.3.0 (1.2.1 is reserved for the §6 PIN-gate decision on #26).

## 1. What and why

A first-launch **onboarding screen set** (welcome carousel), shown once on a fresh
install before the existing *Set up your store* choice screen. Most apps show this;
NurLedger currently drops new users straight into the sample-data/empty choice with
no context about what the app is or why it works offline-first.

**Current behavior (verified):**
- `app/_layout.tsx` gates the tabs on `isFirstRunPending(db)` — the `seeded_v1`
  settings flag is absent until the owner picks on `FirstRunScreen`
  (sample data vs empty start; `src/db/firstRun.ts`).
- `FirstRunScreen` (`src/components/FirstRunScreen.tsx`) is the only first-run UI.
- `resetAllData` (Settings → Danger zone) clears the flag → the gate re-shows.

## 2. Proposed flow

```
fresh install / factory reset
        │
        ▼
  OnboardingCarousel (NEW — 4 screens, O1: Mas chose 4 on 2026-12-01)
  [icon + title + 2–3 lines] · dots · Next / Get started
        │  (Get started)
        ▼
  FirstRunScreen (UNCHANGED — sample vs empty)
        │
        ▼
  the app (tabs rendered)
```

**Screen content (en, translated in D5):**
1. **🏪 Your shop, on one device** — selling, stock, shifts and reports in one
   offline-first app. No internet needed to open, sell or close.
2. **📶 Offline first** — run a full day with no signal. Everything is saved on
   the device; nothing is sent anywhere unless you turn on sync.
3. **☁️ Cloud sync is optional** — your own free Supabase project backs up your
   data and shares it across devices, when you're ready. Off by default — see the
   user guide for the 5–10 minute setup.
4. **🔐 Your staff, their own PINs** — cashiers confirm refunds, discounts and
   price changes with their own PIN so the audit log always says who did what;
   the register also locks itself when you step away. (O1: the safety teaser.)

## 3. Decision log

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| D1 | Where it lives | Inside the existing first-run gate: while `seeded_v1` is pending, root layout renders `OnboardingCarousel` → (Get started) → `FirstRunScreen`. Component-internal stage state; **no new DB flag**. | Reuses the tested gate contract (`src/db/firstRun.ts`, `firstRun.test.ts`, `firstRunSqlite.test.ts` stay green). Re-appears after factory reset, consistent with the choice screen. |
| D2 | Navigation | **Next** button + dot indicators; "Get started" on the last screen. **No swipe** (no gesture/carousel dependency). | Zero new dependencies; deterministic on tablet; avoids gesture-negotiation bugs (see workspace lessons on responder capture). |
| D3 | Dependencies | None. Pure React component + i18n strings + theme tokens. | Keeps the app lean; matches the "self-contained feature" rule. |
| D4 | Visuals | Brand font (Plus Jakarta Sans), existing palette (indigo primary), one large emoji per screen (🏪 📶 ☁️). No image assets. | No binary assets in the bundle; renders identically on phone/tablet. |
| D5 | Languages | **en + ms + fil from day one** (the three languages the app ships). | Static strings, cheap now; avoids a 1.3.1 for missing translations. |
| D6 | Layout | Full-screen, centered column, max-width ~480, min 44pt tap targets; verified in phone portrait **and** tablet landscape (the POS's primary form factor). | The app is tablet-first. |
| D7 | Copy tone | Plain-language, owner-facing (no "POS"/"outbox" jargon); mirrors the user guide's voice. | Consistency with docs the tester already reads. |

## 4. Open items — CLOSED (all answered by Mas, 2026-12-03)

- **O1 — Screen count: ✅ ANSWERED (Mas, 2026-12-01): 4 screens** — the
  drafted 3 + the cashier-PIN / register-lock safety teaser.
- **O2 — Re-watch from Settings: ✅ ANSWERED (Mas, 2026-12-03): NO "Watch
  intro again" in 1.3.0.** Verified 2026-12-03 — no replay/re-watch entry
  exists anywhere in `src` or `app`, so no settings flag was needed. If it is
  wanted later it is a separate small feature (flag + re-entering the gate).
- **O3 — Languages: ✅ ANSWERED (Mas, 2026-12-03): all three (en, ms, fil).**
  Verified 2026-12-03 — all 10 `onb.*` keys (4 titles + 4 bodies + Next +
  Get started) exist in `en.ts`, `ms.ts` and `fil.ts` with no gaps.
- **O4 — Factory reset re-show: ✅ ANSWERED (Mas, 2026-12-03): the carousel
  re-appears after Settings → Reset all data.** Verified 2026-12-03 —
  `resetAllData` deletes every row except `schema_meta`, which wipes
  `settings.seeded_v1`; the gate re-evaluates and the carousel returns,
  consistent with the choice screen (D1).

## 5. Release plan

- **Target 1.3.0** — not 1.2.1 (reserved for #26 §6).
- **No EAS build until Mas's explicit GO** (Gate 2). Per the pre-build question
  sweep: O1–O4 must have explicit answers/deferrals before any build GO.
- Both platforms from the same commit; one hypothesis: *fresh-install users see
  the 4-screen intro, then the existing choice screen, and never the intro again
  (except after a factory reset).*

## 6. Verification plan

1. **Gates:** `npx tsc --noEmit` = 0 · `npx jest` all green (existing
   `firstRun.test.ts` / `firstRunSqlite.test.ts` untouched and passing; new
   component test for stage advance + "Get started" hand-off).
2. **Device (cs-test AVD, `npx expo run:android`):**
   - Fresh install (clear app data) → carousel shows, 4 screens, dots update,
     Next works, **Get started** → `FirstRunScreen` → pick sample/empty → app.
   - Carousel never re-appears on subsequent launches.
   - **Reset all data** (type-to-confirm) → carousel + choice screen re-appear.
   - Language switch to ms/fil → all intro strings render (no raw keys).
   - Tablet landscape: no clipping, tap targets ≥ 44pt.
3. **Regression:** upgrade path — an existing install (flag already set) never
   sees the carousel.
