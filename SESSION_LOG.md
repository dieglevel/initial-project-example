# Current Session

## 2026-12-31: Test database on the dev machine

- `docker-compose.yml`: Postgres 17 on 127.0.0.1:5433 (`db:local:up` / `db:local:down`). `DATABASE_REFRESH_DATA=real` keeps real data, refused unless Test is on localhost.
- Restore now runs per section and drops Aiven's `pg_attver` column option, so plain Postgres can be a target.
- Roles `prod_readonly` / `test_app` created on Aiven; refreshed both Aiven `dieglevel_test` (sanitized) and the local database (real data).

## 2026-12-31: Production / Test database workflow

- `DATABASE_ENV` + `DATABASE_URL_PRODUCTION` / `DATABASE_URL_TEST` (`database-target.ts`); legacy `POSTGRES_*` still works. App refuses Production unless `NODE_ENV=production`.
- `db:refresh-test` (dump → staging DB → sanitize → swap), `db:status`, `migration:run:test`, `migration:run:production` (confirmation). TypeORM CLI now targets Test only. `start:dev:prod` removed.
- New text / JSON columns must be added to `tools/sanitize.config.ts`, otherwise refresh stops.
- Verification: unit specs plus end-to-end runs on a throwaway Postgres 17 container with fake data.

## 2026-12-31: Upload storage → Cloudinary

- New `CloudinaryAdapter`, default for new uploads; existing `LocalDisk` rows still read / deleted locally. No migration (enum value already existed).
- Temp-file cron deletes by the row's provider; freed size no longer concatenates bigint strings.
- Requires `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in each env file; uploads return 503 until set. Not exercised against a real Cloudinary account.

## 2026-12-28: Transaction list filters

- `GET /financial-transaction/get` accepts `categoryId` (matches any item in the category or its descendants).
- FE: search box and filter modal (type / status / category) on the transactions page are now sent to the API; options come from the full wallet / category lists via `useTransactionFilterOptions`, also used by the original-transaction picker.
- Verification: BE Jest 87/87, BE/FE tsc clean; `categoryId` counts compared with independent SQL on the dev DB (read-only), 9/9 categories match. UI not checked in a browser.

## 2026-12-16: Notification core fix + header bell

- Budget alert query referenced `transaction.categoryId` (column does not exist) → cron always threw, zero notifications ever created (credit-card alerts never ran either). Rewritten: current spending cycle + per-month budgets + transaction items; per-account/per-kind error isolation; Vietnamese texts; VN dates; cron hourly 07–22 with timeZone.
- Controller no longer extends `CreateGenericController` (unscoped `/paging`, `/update`, `/delete`); new scoped `list`, `unread-count`, `mark-all-read`, soft `delete`. Removed unused create/update/paging/delete DTOs.
- FE: `NotificationBell` in header (desktop + mobile), runs smart alerts once per session; `useMutation` supports `options.meta.silent` (no global loading).
- Verification: integration script on local DB with temporary data (2 budget + 1 credit card alert, dedupe, deleted not recreated, mark read/all, foreign account 404) passed, data cleaned up; BE Jest 87/87; BE/FE tsc + ESLint clean; FE vite build OK. Bell UI not checked in a browser. No migration needed.
- Not done yet (see proposal in chat): report rewrite by cycle, new alert kinds (pending/uncategorized, goal, debt, recurring, cycle start, end-of-cycle summary), persisted notification settings, realtime push.

## 2026-12-14: Socket test page + game "4 Liên Tiếp"

- `AppGateway` re-enabled on the HTTP port (was port 8000, commented out); `message` handler needs no login. Global `AuthGuard` now skips non-HTTP contexts.
- New module `game-connect4` (doc `docs/ai/modules/game-connect4.md`): Socket.IO namespace `/connect4`, anonymous players (id + hashed secret), rooms, spectators, per-room chat in DB, leaderboard, 30 s reconnect grace.
- Migration `1794000011000-CreateConnect4Tables` applied to local `defaultdb` (test rows removed) and production (2026-12-14).
- FE: `/socket-test` and `/connect4?room=CODE` (menu "Công cụ"), `socket.io-client` added.
- Verification: connect4 logic spec 5/5; socket end-to-end scripts against a temp server (register/restore/impersonation, create/join, auto start, spectator, turn checks, win, chat + history on rejoin, leaderboard, rematch, forfeit, reconnect grace) all passed; BE/FE tsc + ESLint clean; FE vite build OK. UI not checked in a browser.

## 2026-12-10: Kỳ chi tiêu nhập tay + transaction list

- New module `financial-cycle` (table `financial-cycle`, unique accountId+month): per-month cycle start date; cycle M ends the day before cycle M+1 starts; months without a row fall back to `cycleStartDate`. Endpoints: `GET current|list|range/:month`, `PUT /:month`, `POST start-today`, `DELETE /:month`. Doc: `docs/ai/modules/financial-cycle.md`.
- Dashboard MONTHLY and category budget summary now use `FinancialCycleService` (dashboard's inline cycle copy removed).
- Migration `1794000009000-CreateFinancialCycles` creates the table and backfills past cycles from the largest income near each default start (≥ 50% of median, source DETECTED). Applied 2026-12-10 to local `defaultdb` (detected 2026-08/09/10) and **production** (detected 2026-08/09/10/11, all on "Lương" incomes); `DebtHistoryInterest1794000008000` was also applied to production in the same run.
- Follow-up: removed `financial-setting.cycleStartDate` (entity, setting service, dashboard `period`, FE Settings select + types + i18n). Months without a stored cycle are now inferred from the nearest stored cycle keeping its day of month (no row at all → day 1). Upsert/reset validate increasing starts up to the nearest stored neighbours. Migration `1794000010000-DropSettingCycleStartDate` applied 2026-12-10 to local `defaultdb` and **production** — any BE build older than this change will fail on `financial-setting` queries (it still selects the column).
- Transactions: `POST /financial-transaction/delete-many` (all-or-nothing); `/get` default sort `createdAt DESC, id DESC`.
- FE: `useCycleRange` (server ranges) on transactions & categories pages, Settings card "Kỳ chi tiêu" (edit / reset / "Bắt đầu kỳ mới hôm nay"), removed `utils/helper/cycle.ts`; transaction page pagination fixed + bulk delete.
- Verification: financial Jest 78/78 (cycle helper spec 9), BE/FE `tsc --noEmit` and scoped ESLint pass. Migration and endpoints not exercised against a live DB.

## 2026-11-16: Budget summary theo chu kỳ

- `GET /financial-category/budget-summary/:month` now sums `totalSpent` / `actualIncome` over the spending cycle that starts in `month` (`cycleStartDate` from financial-setting), not the calendar month.
- New `financial-setting/cycle.helper.ts` (`getCycleRangeForMonth`, `normalizeCycleStartDate`; day > month length clamps to the last day) + spec. Dashboard still has its own inline copy of the cycle logic.
- Verification: financial Jest 73/73, `tsc --noEmit` and scoped ESLint pass. Not exercised against a live DB.

## 2026-11-09: Debt — gộp nhiều lần vay của một người vào một khoản

- Model: one debt per person + direction. New `POST /financial-debt/:id/increase` (vay / cho vay thêm; reopens PAID_OFF), `POST /financial-debt/merge` (same direction, ACTIVE only; sources → status `MERGED`, `mergedIntoId`, outstanding 0; history `MERGED_OUT` / `MERGED_IN`; no wallet change), `POST /financial-debt/person-payment` (FIFO by `startDate`, `id`; one wallet change for the total, one PAYMENT history per debt).
- Person matching: `normalizePersonName` (trim, collapse spaces, lower case) in `financial-debt.allocation.ts`; merge does not require identical names (lets users merge typo variants).
- Migration `1794000007000-DebtMergeAndIncrease` (enum values + `mergedIntoId`) **not run yet** — run `pnpm run migration:run` on each DB before deploying.
- Follow-up: payments may exceed the outstanding amount (single and person payment). Debt goes to 0 / PAID_OFF, wallet moves the full amount, the excess is a separate `INTEREST` history row (person payment: excess on the newest debt). Migration `1794000008000-DebtHistoryInterest`. Both migrations applied to local `defaultdb` (production not yet). Allocation spec 7/7.
- Verification: allocation spec 4/4, `pnpm run build` and `tsc --noEmit` pass, scoped ESLint clean. Endpoints not exercised against a live DB.

## 2026-11-07: Financial goal overhaul

- Owner-scoped goal `paging` / `update` / `delete` (were open to any user); update copies only whitelisted fields, status changes via cancel / pause / resume.
- Wallet link: optional `walletId` on manual contribution, pending confirmation, withdrawal (new) and cancel refund; goal `walletId` = default auto-contribution wallet. Shared `financial-wallet/wallet-balance.helper.ts` (debt now uses it too). ADR-009.
- Daily auto-contribution cron (00:10 VN): debits default wallet when enough, else creates PENDING; idempotent per (goalId, period) with a partial unique index.
- Contributions can no longer exceed the remaining amount; `isLocked` blocks withdraw/refund; INACTIVE = paused; projection DTO fixed + deadline metrics; dashboard goals = ACTIVE only.
- Migration `1794000006000-GoalWalletLinkAndWithdrawals` applied to `defaultdb` and **production** (prod had 0 goals; pre-checked for duplicate SYSTEM rows).
- Dependency fix: `node_modules` had been reinstalled with pnpm (2026-11-06 14:42), which hid packages the code imports but `package.json` did not declare. Declared them at the versions already in the lock: `express@^5.2.1`, `socket.io@^4.8.3`, `dotenv@^16.6.1`, `@opentelemetry/core@^2.12.0`, `@opentelemetry/sdk-trace-base@^2.12.0`. pnpm reports ignored build scripts (bcrypt, @swc/core…) — bcrypt v6 ships prebuilds and was verified to hash.
- Verification: goal spec 17/17, full Jest 62/62, `pnpm run build` passes, app boots (`dist/src/main.js` on a temp port) with all 15 goal routes mapped once; unauthenticated call → 401.

## 2026-11-02: Step (a) transactionDate migration

- Added date-only `transactionDate` to financial transactions and migrated category, dashboard, report, notification, and transaction filters/grouping away from `createdAt`.
- Legacy `createdAt` is `timestamp without time zone` containing UTC values, so the production backfill uses UTC -> Asia/Ho_Chi_Minh conversion; a corrective migration repaired the first applied backfill.
- Verification: production sample matched stored dates after correction; migration and index verified; full Jest 38/38 passed; backend build passed; full lint retains unrelated pre-existing errors.

## 2026-11-02: Step (b) monthly budgets

- Added `financial-category-budget` with nullable amount and unique `(categoryId, month)`.
- Backfilled each category from its first transaction month through the current month; current/next month rollover is idempotent with `ON CONFLICT DO NOTHING`.
- Verification: production migration created 34 unique rows; 23 nullable amounts preserved; full Jest 40/40 passed; backend build and scoped ESLint passed.

## 2026-11-02: Step (c) and (d) income plans and budget calculations

- Added independent `income_plans` GET/PUT API and pure budget/income allocation calculators.
- Category list responses now include uncapped percent, status, remaining, child allocation, and over-allocation fields; budget summary exposes expected income allocation.
- Verification: income plan and calculator tests pass; backend build passes. UI remains unchanged.

## 2026-11-02: Legacy category budget backfill repair

- Added idempotent migrations to create missing budget rows for active categories and copy non-null legacy `monthlyBudget` values into existing null budget rows.
- Production verification: legacy limits for `Trọ`, `Ăn uống`, `Di chuyển`, `Shopping / Mua sắm`, and `Sức khỏe & Y tế` are present in the new budget table.
- `Điện`, `Nước`, `Phòng`, and `Đồ uống` remain unlimited because their legacy `monthlyBudget` values are already NULL in the database.

## Status
Completed

## Objective
Synchronize the production PostgreSQL database schema with TypeORM entity definitions and safely migrate user settings data without data loss.

## Work Completed
1. Inspected production database structure against TypeORM schema builder diff.
2. Identified major discrepancies:
   - `account_entity` in DB vs `account` entity in TypeORM (plus added `type: AccountType` enum column).
   - `profile_entity` in DB vs `profile` entity in TypeORM (plus added `darkMode`, `theme`, and `language` enum columns).
   - Missing `feedback` and `feedback-files` tables and their associated enums.
   - All foreign keys from child tables pointing to `account_entity`.
3. Created TypeORM migration `1787717000000-SyncProductionSchemaAndMigrateData.ts`:
   - Created all required enum types (`account_type_enum`, `profile_darkmode_enum`, `profile_theme_enum`, `profile_language_enum`, `feedback_*_enum`).
   - Renamed `account_entity` -> `account` and updated primary/unique constraints.
   - Renamed `profile_entity` -> `profile` and updated primary/unique/foreign key constraints.
   - Preserved all child FK relationships.
   - Migrated user preferences (`themeMode` -> `darkMode`, `theme` -> `theme`, `language` -> `language`) from `financial-setting` into `profile`.
   - Created `feedback` and `feedback-files` tables with full relational constraints and indexes.
4. Executed `npm run migration:run` successfully against production database.
5. Verified that 0 schema differences remain (except standard cosmetic interval default comparison for `idempotency_record`). Verified sample data integrity in `account` and `profile`.
6. Verified application build cleanly compiles via `npm run build`.

## Files Created or Updated
- `src/common/database/migrations/1787717000000-SyncProductionSchemaAndMigrateData.ts`
- `SESSION_LOG.md`
- `SESSION_HISTORY.md`

## Verification Results
- Ran `npm run migration:run` (Exit code 0).
- Ran schema difference inspection (0 remaining structural differences, all tables and data verified).
- Ran `npm run build` (Exit code 0).

## Unresolved Issues
- None. Database schema is now 100% matched with TypeORM entities, and user settings data has been migrated cleanly.

## Next Steps
- Verify frontend interaction with user profile and feedback submission.

### 2026-12-16: Notification click → open exact place
- FE bell builds the target from `type` + `metadata`: budget alert → category page with `?month&categoryId` (switches cycle, opens detail modal); credit card due → wallet page with `?walletId` (clears filters, scrolls, 3 s outline). Routes `financial/category` and `financial/wallet` got `validateSearch`; pages clear the query after handling.
- Verified: FE tsc, eslint, prettier, vite build. Not opened in a browser.

### 2026-12-16: Bank balance (SDC) mismatch notification
- VietinBank adapter now returns `remainingBalance` (SDC). After a bank notification creates its PENDING transaction, `FinancialNotificationService.checkBankBalance` compares SDC with wallet balance + pending net; a gap ≥ 1 đ creates `balance_mismatch` (dedupe per wallet/day/gap). FE bell opens the wallet.
- Migration `1794000012000-AddBalanceMismatchNotificationType` run on local only (not prod).
- Verified: tsc, eslint, jest, integration script on local (match, two pendings, mismatch, dedupe, no SDC, after completing a pending); test data cleaned.
- 2026-12-16: migration `1794000012000-AddBalanceMismatchNotificationType` also run on prod (`production`).

### 2026-12-16: 7 new smart alerts
- Split smart alerts into `financial-notification/alerts/*` (one class per kind) run by `FinancialSmartAlertsService`; `FinancialNotificationWriter` owns dedupe. Budget / credit card logic moved unchanged.
- New: pending_transaction (>24 h), uncategorized_transaction (current cycle), goal (reached / ≤7 days / overdue), debt_due (≤3 days / overdue), recurring_due (today / tomorrow), cycle_suggestion (salary-like income vs cycle start), cycle_summary (first 7 days of a cycle).
- `run-smart-alerts` response is now `{ created: {kind: n}, total, failed }`.
- FE: new types; cycle summary opens category page at that month; "Áp dụng" button on cycle suggestion.
- Migration `1794000013000-AddSmartAlertNotificationTypes` run on local only.
- Verified: BE tsc, eslint, jest 87/87, integration script (10 checks) on local with temp account; FE tsc, eslint, build. Bell not opened in a browser.
- 2026-12-16: migration `1794000013000-AddSmartAlertNotificationTypes` also run on prod (`production`).

### 2026-12-16: Notification bell UI redesign (FE)
- `notification-bell/index.tsx` + new `index.css` (colors from antd tokens via `--nb-*` vars): header with "N mới", Tất cả / Chưa đọc tabs (server `unreadOnly`), groups Hôm nay / Hôm qua / Trước đó, icon per type tinted by level, relative time, unread dot, 2-line clamp, delete button on hover (always on touch).
- Verified: FE tsc, eslint, prettier, build; static mock of the CSS screenshotted in headless Chromium (dark). Real app not opened.

### 2026-12-16: Notification click → exact place for the remaining types
- BE: `GET /financial-transaction/get?uncategorized=true` (EXPENSE with an item lacking category); pending alert metadata gains `month` (cycle of oldest stale pending).
- FE: transaction route `?month&status&uncategorized` (+ clickable "Chưa phân loại" card), goal `?goalId` (detail modal + flash), debt `?debtId` (history modal), setting `?section=cycles` (scroll + flash). Shared `flashElement` helper.
- Recurring page is still mock data, so recurring_due only opens the page.
- Verified: BE tsc, eslint, jest, uncategorized filter vs SQL count on local (34/34); FE tsc, eslint, build. Not clicked through in a browser.

### 2026-12-16: Recurring page wired to the API
- BE: recurring controller no longer extends CreateGenericController (unscoped update/delete). Owner-scoped `all/create/update/delete/delete-many/run-due`, validated DTOs (`dto/upsert.dto.ts`), wallet/category ownership + category type check. `processDue` now uses `transactionType` for INCOME/EXPENSE and also advances manual (non auto-create) rules.
- FE: `api/financial/recurring/*`; page, form (real wallets + category tree, suggested first run), summary (monthly equivalents), toggle/delete/delete-many/run-due; `?recurringId` opens detail from notifications.
- Verified: BE tsc, eslint, jest 87/87, integration script (19 checks) on local; FE tsc, eslint, build. UI not opened in a browser. No migration.

### 2026-12-16: Recurring run-due no longer runs twice
- `processDue` runs each rule in its own DB transaction with a `SKIP LOCKED` row lock and re-checks `nextRunAt`; transaction + schedule advance commit together. Response gains `skippedRules`.
- Transactions gain `recurringId` + `recurringRunAt` with unique index `UQ_financial-transaction_recurring_run` as a DB backstop. `createAutomatedTransaction` accepts an outer `manager` and `recurring`.
- Migration `1794000014000-AddRecurringRunToTransaction` run on local only (not prod).
- FE: run-due message shows skipped count.
- Verified: BE tsc, eslint, jest 87/87, integration script (11 checks, 6 concurrent runs) on local; test data cleaned; FE tsc, eslint.
- 2026-12-21: migration `1794000014000-AddRecurringRunToTransaction` also run on prod (`production`).
