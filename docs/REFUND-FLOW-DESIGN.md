# Refund Flow — Shorter Path (design, issue #20)

**Status:** DESIGN APPROVED (PR #37 merged) — implemented (tsc 0 · jest 48/48
· AVD-verified: both entries → picker → sale detail → refund completed with
stock restored; receipt search + empty/no-match states; Insights History
regression-checked; en/ms/fil render).
**Open items:** **ALL ANSWERED — Mas, 2026-12-03 (pre-build sweep).**
O1 ✅ **Both** (Sell header icon + Shift tab card, 2026-12-01) ·
O2 ✅ **current shift's sales, else today, cap 20** ·
O3 ✅ **picker → sale detail → refund** · O4 ✅ **slot 1.3.0**.
O2–O4 re-verified against the code on 2026-12-03 (`getRecentSalesForRefund`
`limit = 20` + shift/today scope; picker pushes `/sale/${id}`; 1.3.0 section
in `RELEASE-NOTES.md`). No open items remain.
**Target release:** 1.3.0 (1.2.1 is reserved for §6 PIN gate).
**Related:** issue #20 (tester: "Improvement on user flow"), first half already
shipped — `/sale/[id]` has an explicit **Refund sale** button (commit
`78ae966`).

## 1. What and why

The refund path today is:

```
Insights tab → History sub-tab → scroll → tap a sale row
  → /sale/[id] → "Refund sale" button → /refund/[saleId] (line-level, reason,
    restock, PIN gate)
```

Tester feedback (#20): *nobody expects refunds to live under Insights*, the
path is 4+ taps deep, and the action didn't look like an explicit refund
(fixed — the sale detail now has a prominent red **Refund sale** button).
What remains is the **short path**: get from the register to a refund in one
or two taps. The tester explicitly allows keeping the existing path as the
deep link.

## 2. Proposed design

### Entry point (D1): "Refund" action in the Sell tab header

Next to the ⚙ settings gear (top-right of the Sell tab header), a second icon
button: **refund** (`arrow-undo-outline`), tappable by anyone (the existing
`refund` gate still applies one screen later — cashiers get the PIN prompt at
the same point as today; no gate moves).

Rationale: the customer is standing at the counter when a return happens —
the register is where the cashier is. This mirrors how the tester described
the desired flow ("a 'Refund' action straight from the … Shift tab, not
hidden under Insights") while putting it on the tab the cashier actually
lives on.

### Recent-sales picker (D2)

Tapping Refund opens a lightweight picker screen (`/refund-picker`):

- Lists the **most recent sales** — scope in O2 (default: **current shift's
  sales, falling back to today** when no shift is open), newest first, capped
  (default 20), each row: time · total · payment mix · line count (same row
  rendering as Insights → History for consistency).
- Search by receipt number (the 8-char uuid prefix shown on receipts) — cheap
  and already the way staff identify a sale.
- **No refunds performed from the picker** — tapping a row pushes
  `/sale/[id]` (existing screen), which shows the full basket and the
  explicit **Refund sale** button → `/refund/[saleId]`. Context before the
  money moves (O3).

### What does not change (D4)

- Insights → History → sale → refund stays exactly as it is (tester: "you
  can keep this flow").
- Refund semantics (line-level qty ≤ sold, reason required, restock toggle,
  exact full-refund invariant, `refund` PIN gate, Z-report Refunds line,
  audit events) — **untouched**. This design only adds navigation.
- No schema changes, no new dependencies (D6).

## 3. Decision log

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| D1 | Entry point | **Sell tab header icon (beside ⚙) + Shift tab card** (Mas O1: "Both", 2026-12-01) → picker | Register-centric; both places the tester named; one tap from the register or the shift screen |
| D2 | Picker data | Recent sales (scope O2), newest first, receipt-number search | Reuses `useInsights.salesHistory` shape; no new query surface beyond a small repository helper if shift-scoping needs it |
| D3 | Tap target | Picker row → `/sale/[id]` (existing) → Refund | Full basket visible before money moves; zero new refund logic |
| D4 | Existing path | Kept unchanged | Tester asked for *an* easier path, not removal |
| D5 | Gates/audit | Unchanged — `refund` gate fires at `/refund/[saleId]` exactly as today | No security surface change; §6 (PR #34) composes on top |
| D6 | Dependencies | None (expo-router + existing repos) | Self-contained; removable by deleting the header button + picker screen |
| D7 | Languages | en + ms + fil for all new strings | App convention (compiler-enforced key parity) |

## 4. Open items — CLOSED (all answered by Mas, 2026-12-03)

- **O1 — Entry placement: ✅ ANSWERED (Mas, 2026-12-01): Both** — Sell tab
  header icon **and** a Shift tab card entry.
- **O2 — Picker scope: ✅ ANSWERED (Mas, 2026-12-03): current shift's sales,
  else today, cap 20.** Implemented as written: `getRecentSalesForRefund`
  (`limit = 20`, `s.shift_id = ?` when a shift is open, else
  `s.created_at >= startOfToday()`).
- **O3 — Tap target: ✅ ANSWERED (Mas, 2026-12-03): picker → sale detail →
  refund** (the extra tap buys full-basket context before money moves, D3).
  Implemented: the picker pushes `/sale/${s.id}`, never `/refund/…` directly.
- **O4 — Release slot: ✅ ANSWERED (Mas, 2026-12-03): 1.3.0** (alongside
  onboarding + Bluetooth). Shipped as PR #40; documented in the 1.3.0 section
  of `RELEASE-NOTES.md`.

## 5. Release plan

- Branch `design/refund-flow-20` → this doc (Gate 1). Implementation PR
  follows the merge.
- **No EAS build until Mas's explicit build GO** (Gate 2); pre-build question
  sweep = O1–O4 answered/deferred in-conversation.
- Hypothesis: *from the Sell tab one tap reaches a picker of recent sales;
  two more taps complete a refund through the existing, unchanged refund
  screen; the Insights path still works.*

## 6. Verification plan

1. **Gates:** `npx tsc --noEmit` = 0 · `npx jest` all green (new cases:
   picker lists newest-first + search filter, shift-vs-today scope, empty
   states, i18n key parity).
2. **Device (cs-test AVD):** Sell → Refund → picker shows today's sales →
   tap → sale detail → Refund sale → PIN gate for cashier → complete refund
   → stock restored + Z-report Refunds line still correct. Existing Insights
   path regression-checked. ms/fil strings render.
3. **Docs:** user guide "Refunds" section updated with the new path (MD +
   website HTML mirrored, worker re-embed byte-identical).
