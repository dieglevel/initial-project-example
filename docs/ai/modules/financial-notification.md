# Module: Financial Notification

## Purpose
Financial smart alert and notification engine. Computes and delivers spending alerts, budget exceedance warnings, debt due date reminders, and recurring payment triggers.

## Responsibilities and Boundaries
- Store notifications per account (`FinancialNotificationEntity`), levels `info | warning | critical`.
- Smart alerts (cron every hour 07:00–22:00 Asia/Ho_Chi_Minh, plus `POST /run-smart-alerts` which the FE bell calls once per session). `FinancialSmartAlertsService` runs every class in `alerts/` for each account that has a wallet, goal or debt:

| kind | type | When | Level | dedupeKey |
|---|---|---|---|---|
| `budget` | `budget_alert` | budget of the CURRENT cycle (`financial-category-budget`, month = cycle month) reaches 80% / 100%; spent = items of EXPENSE transactions in the cycle (same as categories page) | warning / critical | `BUDGET:{categoryId}:{month}:{80\|100}` |
| `creditCard` | `credit_card_due` | `credit_card` wallet with `dueDay`, `currentDebt > 0`, due ≤ 3 days | warning, today critical | `CC_DUE:{walletId}:{dueDate}` |
| `pendingTransaction` | `pending_transaction` | PENDING transactions created > 24 h ago (count + total) | warning | `PENDING:{newest id}`: repeats only when another one goes stale |
| `uncategorized` | `uncategorized_transaction` | COMPLETED EXPENSE items without category in the current cycle, item created > 1 h ago | info | `UNCATEGORIZED:{newest item id}` |
| `goal` | `goal` | ACTIVE goal: reached (`kind: reached`), ≤ 7 days to deadline (`deadline`), past deadline (`overdue`) | info / warning / critical | `GOAL_REACHED:{id}:{target}`, `GOAL_DEADLINE:{id}:{date}`, `GOAL_OVERDUE:{id}:{date}` |
| `debt` | `debt_due` | ACTIVE/PENDING debt, outstanding > 0, due ≤ 3 days or overdue. OUTGOING = I owe (trả nợ), INCOMING = owed to me (thu nợ) | warning, today/overdue critical | `DEBT_DUE:{id}:{dueDate}`, `DEBT_OVERDUE:{id}:{dueDate}` |
| `recurring` | `recurring_due` | active rule whose `nextRunAt` (VN date) is today or tomorrow; auto-create → info, reminder-only / manual → warning | info / warning | `RECURRING:{id}:{runDate}` |
| `cycleSuggestion` | `cycle_suggestion` | largest INCOME in the last 7 days ≥ 70% of the largest INCOME 20–45 days before it; target = the cycle whose start is closest to that date; only when its source is DEFAULT and the start differs | info | `CYCLE_SUGGEST:{month}:{date}` |
| `cycleSummary` | `cycle_summary` | first 7 days of a cycle: income, expense, net, top category, over-budget categories of the previous cycle (non-FAILED transactions) | info, deficit warning | `CYCLE_SUMMARY:{month}` |

- Each alert kind runs per account inside its own try/catch: a failure is logged and counted (`failed`), never blocks the others. `run-smart-alerts` returns `{ created: { [kind]: n }, total, failed }`.
- All notifications go through `FinancialNotificationWriter.createIfAbsent` (dedupe incl. soft-deleted rows).
- Texts are Vietnamese; `metadata.link` is the FE route opened when the notification is clicked.

## Endpoints (all scoped to the current user)
| Method | Path | Notes |
|---|---|---|
| GET | `/financial-notification/list?limit=&beforeId=&unreadOnly=` | newest first, `{ items, hasMore, unreadCount }`, limit ≤ 50 |
| GET | `/financial-notification/unread-count` | `{ count }` (FE polls every 60 s) |
| GET | `/financial-notification/unread` | legacy |
| POST | `/financial-notification/mark-read/:id`, `/mark-all-read` | |
| DELETE | `/financial-notification/delete/:id` | soft delete — keeps the dedupeKey so the cron does not recreate it |
| POST | `/financial-notification/run-smart-alerts` | run now for the current user |

The controller no longer extends `CreateGenericController` (its `/paging`, `/update/:id`, `/delete/:id` were not scoped by account).

## Source Map
```
src/module/financial/financial-notification/
├── financial-notification.controller.ts
├── financial-notification.service.ts   # inbox + bank balance (SDC) check
├── financial-smart-alerts.service.ts   # runs alerts/* per account
├── financial-notification.writer.ts    # createIfAbsent (dedupe)
├── notification.util.ts                # todayVN, money, date helpers, NewNotification
├── alerts/                             # one class per alert kind (SmartAlert)
│   ├── budget.alert.ts, credit-card-due.alert.ts, transaction-hygiene.alert.ts
│   └── goal.alert.ts, debt-due.alert.ts, recurring-due.alert.ts, cycle.alert.ts
├── financial-notification.cron.ts      # "0 7-22 * * *" Asia/Ho_Chi_Minh
├── financial-notification.module.ts    # imports FinancialCycleModule
├── financial-notification.enum.ts
├── _entities/financial-notification.entity.ts
└── dto/ list.dto.ts, get-all.dto.ts, mark-read.dto.ts, run-smart-alerts.dto.ts
```

## Bank balance check (SDC)
`FinancialRecordService.processIncomingRecord` calls `checkBankBalance` after it saves the PENDING transaction, when the adapter returns `remainingBalance` (today only VietinBank parses `SDC:`). Wallet balance only moves on COMPLETED transactions, so expected = `wallet.balance` + net of the wallet's PENDING transactions with id ≤ this one (INCOME/REFUND/ADJUSTMENT +, EXPENSE/TRANSFER −). A gap ≥ 1 đ creates a `balance_mismatch` warning. Credit-card wallets are skipped. Errors are only logged; the transaction is kept. Migration `1794000012000-AddBalanceMismatchNotificationType` adds the enum value.

Known limits: bank notifications processed out of order, or a pending transaction whose amount the user later edits, can produce a false gap; incoming transfers left PENDING are counted as outgoing (same as the COMPLETED path).

## FE
`src/shared/components/notification-bell` in the header (desktop and mobile, logged-in only): unread badge, popover with the latest 30, mark read / all read, delete. Click opens the exact place, built from `type` + `metadata` (`metadata.link` is only the fallback):
- `budget_alert` → `/financial/category?month=YYYY-MM&categoryId=N`: the page switches to that cycle and opens the category detail modal.
- `credit_card_due` and `balance_mismatch` → `/financial/wallet?walletId=N`: the page clears filters, scrolls to the wallet card and outlines it for 3 s.
- `cycle_summary` → `/financial/category?month=YYYY-MM` (that cycle).
- `pending_transaction` → `/financial/transaction?month=YYYY-MM&status=PENDING` (cycle of the oldest stale pending, PENDING tab).
- `uncategorized_transaction` → `/financial/transaction?month=YYYY-MM&uncategorized=true` (server filter `uncategorized=true` on `GET /financial-transaction/get`; the "Chưa phân loại" summary card toggles it too).
- `goal` → `/financial/goal?goalId=N`: clears filters, opens the goal detail modal, flashes the card.
- `debt_due` → `/financial/debt?debtId=N`: opens the debt history modal.
- `cycle_suggestion` → `/financial/setting?section=cycles`: scrolls to and flashes the cycles card; the item also has an "Áp dụng" button (`PUT financial-cycle/:month` with `suggestedStartDate`).
- `recurring_due` → `/financial/recurring?recurringId=N`: opens the rule detail.
Flash helper: `shared/utils/helper/flash-element.ts` + `.focus-flash` in `App.css`.
Every target page clears the query after handling it, so closing the modal does not reopen it.

Fields of a notification: `id, title, message, type (see table above, plus balance_mismatch and system), level (info|warning|critical), isRead, metadata (jsonb), dedupeKey, createdAt/updatedAt/deletedAt, account`.
- `budget_alert` metadata: `link, categoryId, month, spent, budget, percentage`; dedupeKey `BUDGET:{categoryId}:{month}:{80|100}`.
- `balance_mismatch` metadata: `link, walletId, bankBalance, appBalance, pendingAmount, pendingCount, expectedBalance, difference, transactionId, recordId`; dedupeKey `BALANCE:{walletId}:{YYYY-MM-DD VN}:{round(difference)}` (same gap reported once per day).
- `credit_card_due` metadata: `link, walletId, dueDate, currentDebt, daysUntilDue`.
- `pending_transaction`: `link, status, month, count, total, oldestDate, newestId`.
- `uncategorized_transaction`: `link, uncategorized, month, startDate, endDate, count, total, newestItemId`.
- `goal`: `link, kind, goalId, currentAmount, targetAmount, deadline, daysLeft`.
- `debt_due`: `link, debtId, direction, outstandingAmount, dueDate, daysUntilDue`.
- `recurring_due`: `link, recurringId, runDate, amount, transactionType, isAutoCreate`.
- `cycle_suggestion`: `link, month, suggestedStartDate, currentStartDate, transactionId, amount`.
- `cycle_summary`: `link, month, startDate, endDate, income, expense, net, topCategory, overBudgetCategories`. Notification mutations use `options.meta.silent` so they do not trigger the global loading overlay.

## Constraints and Common Pitfalls
- Dedupe keys must include the period (cycle month / due date) so the next period alerts again.
- New notification types need a migration (`financial-notification_type_enum`): `1794000012000` (balance_mismatch), `1794000013000` (the 7 smart-alert types). Run it before deploying the code.
- Before 2026-12-16 the budget query used a non-existent `transaction.categoryId` column, so the cron always failed and no notification was ever created.

## Tests and Verification
- Run `pnpm run test` for unit tests.
- Run `pnpm run build` to verify type safety.
- 2026-12-16: integration script on local with a temporary account covered every new kind (create, second run creates nothing, cycle summary after setting a cycle 4 days ago); data removed afterwards.

## Documentation Status
- Status: Verified
- Last Verified: 2026-12-16
- Source Paths:
  - `src/module/financial/financial-notification/financial-notification.controller.ts`
  - `src/module/financial/financial-notification/financial-notification.service.ts`
  - `src/module/financial/financial-notification/financial-notification.cron.ts`
  - `src/module/financial/financial-notification/_entities/financial-notification.entity.ts`
- Known Gaps: None.
