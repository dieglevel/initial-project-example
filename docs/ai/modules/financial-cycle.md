# Module: Financial Cycle

## Purpose
Single source of truth for the date range of a spending cycle ("kỳ chi tiêu"). Each user can set the real start date of each cycle (e.g. the day the salary arrived) instead of one fixed day of month.

## Model
- A cycle is labelled by a month `YYYY-MM`.
- `start(M)` = row in `financial-cycle` for (account, M) if any; otherwise inferred from the nearest stored cycle (previous first, else next), shifted by whole months keeping the day of month (clamped, e.g. 31 → 28/29 in Feb, measured from the anchor so it never drifts). No stored cycle at all → the 1st of the month.
- There is no fixed day-of-month setting any more (`financial-setting.cycleStartDate` was removed).
- `end(M)` = `start(M+1) - 1 day` → cycles are always contiguous (no gap / overlap) whatever mix of stored and default starts.
- A stored start for month M must be within `[first day of M-1, last day of M+1]`. Upsert and reset re-check that starts stay strictly increasing between the nearest stored cycles on both sides (inferred months included).
- Transactions are NOT linked to a cycle: membership is by `transactionDate`, so editing a cycle start re-buckets everything automatically.

## Source Map
```
src/module/financial/financial-cycle/
├── financial-cycle.controller.ts   # /financial-cycle/*
├── financial-cycle.service.ts      # getRange / getCurrent / list / upsert / startToday / reset
├── financial-cycle.module.ts       # exports FinancialCycleService
├── financial-cycle.enum.ts         # FINANCIAL_CYCLE_SOURCE: MANUAL | DETECTED | DEFAULT (= inferred, no row)
├── _entities/financial-cycle.entity.ts   # table "financial-cycle", unique (accountId, month)
└── dto/financial-cycle.dto.ts
src/module/financial/financial-setting/cycle.helper.ts  # pure functions (resolveCycleRange, findCycleMonth, findNonIncreasingCycle, detectCycleStartsFromIncome)
```

## Endpoints
| Method | Path | Notes |
|---|---|---|
| GET | `/financial-cycle/current?date=` | cycle containing `date` (default: today, Asia/Ho_Chi_Minh) |
| GET | `/financial-cycle/list?fromMonth=&toMonth=` | newest first; default last 12 cycles + next one; max 36 |
| GET | `/financial-cycle/range/:month` | `{ month, startDate, endDate, source }` |
| PUT | `/financial-cycle/:month` | body `{ startDate }` → source MANUAL |
| POST | `/financial-cycle/start-today` | next cycle starts today (current one ends yesterday); no-op if the current cycle already starts today |
| DELETE | `/financial-cycle/:month` | hard delete → start is inferred again |

## Consumers
- `FinancialDashboardService` (MONTHLY timeFrame + `offset`).
- `FinancialCategoryService.getBudgetSummary` (budget month = cycle labelled with that month).
- FE: `useCycleRange` (transactions page, categories page), Settings → "Kỳ chi tiêu".

## Legacy backfill
Migration `1794000009000-CreateFinancialCycles` creates the table, then for each account detects past cycle starts from salary-like income (`detectCycleStartsFromIncome`):
- detection window of cycle M = halfway between default starts of M-1/M and M/M+1 (windows partition time → detected starts are strictly increasing);
- candidate = largest INCOME (status ≠ FAILED, not deleted) in the window, earliest on ties;
- kept only if ≥ 50% of the median of those per-cycle maxima, otherwise the month keeps the default;
- stored with `source = DETECTED`, `ON CONFLICT DO NOTHING`.

## Risks / Notes
- A large non-salary income (self-transfer from another bank, refund) can be detected as the cycle start; users fix it in Settings.
- The backfill (migration 9000) still used the old `cycleStartDate` as the nominal day for its detection windows; it ran before the column was dropped (migration 10000).
