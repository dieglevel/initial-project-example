# Module: Financial Recurring

## Purpose
Recurring income and expense rules (salary, rent, subscriptions, ...): either create the transaction automatically when due, or only remind.

## Responsibilities and Boundaries
- Owner-scoped CRUD of recurring rules (`FinancialRecurringEntity`).
- Hourly cron (`FinancialRecurringCron`) and manual `POST /run-due` process rules whose `nextRunAt` has passed.
- Advancing `nextRunAt` by frequency, from the previous `nextRunAt` (no drift).
- Reminders before the run date are NOT sent here: `financial-notification` creates `recurring_due` notifications (today / tomorrow).

## Endpoints (all scoped to the current user)
| Method | Path | Notes |
|---|---|---|
| GET | `/financial-recurring/all` | rules with `wallet` and `category`, `nextRunAt` ASC |
| POST | `/financial-recurring/create` | `FinancialRecurring_Create_Request` |
| POST | `/financial-recurring/update/:id` | partial; 404 for another account's rule |
| DELETE | `/financial-recurring/delete/:id` | soft delete; 404 if not own |
| POST | `/financial-recurring/delete-many` | `{ ids }` (1–200) → `{ deleted }`, only own rows |
| POST | `/financial-recurring/run-due` | `{ totalDueRules, createdTransactions, reminderRules, skippedRules, failedRules }` |

The controller no longer extends `CreateGenericController` (its `/paging`, `/update/:id`, `/delete/:id` were not scoped by account).

## Source Map
```
src/module/financial/financial-recurring/
├── financial-recurring.controller.ts     # owner-scoped routes above
├── financial-recurring.service.ts        # CRUD + processDue + computeNextRunAt
├── financial-recurring.module.ts
├── financial-recurring.enum.ts           # FREQUENCY (monthly|weekly|every_n_days), TYPE (salary|rent|subscription|other)
├── financial-recurring.cron.ts           # EVERY_HOUR
├── _entities/financial-recurring.entity.ts
└── dto/ upsert.dto.ts (create/update/delete-many), run-due.dto.ts
```

## Business Rules
- Create/update validation: `name`, `frequency`, `transactionType` (`income|expense`), `amount ≥ 1`, `walletId`, `nextRunAt` (ISO) required; `dayOfMonth` (1–31) required for monthly, `intervalDays` (1–365) for every_n_days. Fields that do not apply to the frequency are stored as null.
- The wallet and the category must belong to the account; the category type must match (`INCOME` for income rules, `EXPENSE` for expense rules; untyped categories allowed).
- `processDue` takes every ACTIVE rule with `nextRunAt <= now`:
  - auto (`isAutoCreate && !reminderOnly`): creates a COMPLETED transaction via `createAutomatedTransaction`, type from `transactionType` (before 2026-12-16 only `recurringType = salary` became INCOME), then advances;
  - reminder-only or manual: only advances `nextRunAt` (counted as `reminderRules`).
- Monthly: next month on `dayOfMonth`, clamped to the month length. Weekly: +7 days. Every N days: +N.
- A rule whose `nextRunAt` is far in the past is caught up one step per run (one transaction per hourly run until it is in the future).

## FE
`src/shared/pages/financial/recurring` (route `/financial/recurring?recurringId=N` opens that rule's detail, used by `recurring_due` notifications). API in `src/shared/api/financial/recurring/*`. The form loads real wallets and the category tree (`useGetFinance_Category_Options`, own query key), filters categories by income/expense, and suggests the first run (next `dayOfMonth` at 07:00, otherwise tomorrow 07:00) until the user picks a date. Summary cards show monthly equivalents (weekly × 52/12, every N days × 30/N).

## Constraints and Common Pitfalls
- No duplicate runs (cron vs manual `run-due`, or several instances):
  - each rule runs in its own DB transaction that locks the rule row `FOR UPDATE SKIP LOCKED`, re-reads it and skips (`skippedRules`) if it is locked, inactive, deleted, or its `nextRunAt` moved since the list was read;
  - transaction, item, wallet balance and the new `nextRunAt` commit together (`createAutomatedTransaction` accepts the caller's `manager`);
  - backstop: generated transactions carry `recurringId` + `recurringRunAt` (the period's `nextRunAt`), unique index `UQ_financial-transaction_recurring_run` (where `recurringId` is not null). A violation (e.g. `nextRunAt` edited back to a period that already ran) creates nothing and only advances the schedule.
  - Migration `1794000014000-AddRecurringRunToTransaction`.
- Wallet deletion cascades to its rules.

## Tests and Verification
- `pnpm run test`, `pnpm run build`.
- 2026-12-16: integration script on local with two temporary accounts (DTO validation, ownership checks, toggle, run due with auto/income/reminder/manual rules, delete-many isolation); data removed.
- 2026-12-16: duplicate-run script on local (6 concurrent run-due → 1 transaction, wallet debited once, each rule advanced one period; period edited back → nothing created; unique index rejects a manual duplicate); data removed.

## Documentation Status
- Status: Verified
- Last Verified: 2026-12-16
- Source Paths:
  - `src/module/financial/financial-recurring/financial-recurring.controller.ts`
  - `src/module/financial/financial-recurring/financial-recurring.service.ts`
  - `src/module/financial/financial-recurring/dto/upsert.dto.ts`
  - `src/module/financial/financial-recurring/_entities/financial-recurring.entity.ts`
- Known Gaps: a rule far in the past catches up one period per run (hourly).
