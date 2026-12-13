# EarnEd AI Foundation: Data Contract and System Notes

Last reviewed: 2026-12-14

## Purpose

This document records the existing EarnEd data model and calculation rules that future AI features must follow. It is a preparation document, not an AI implementation. AI must not independently invent or recalculate authoritative financial values.

## Current authoritative data sources

| Topic | Source | Existing behavior / AI rule |
|---|---|---|
| Teaching activity | `public.daily_logs` | Use `log_date`, `classes`, `workplace_id`, `workplace`, and `income`. |
| Historical class rate | `public.daily_logs.rate_per_class` | Treat as the saved rate for that log, not the workplace's current rate. |
| Workplace settings | `public.workplaces` | Supplies currency, rate, schedule, cutoff, payday configuration, archive state and bi-weekly anchor. |
| Payments received | `public.payments` | Sum payment `amount` by workplace and exact period; use `payment_date` for cash-received reporting. |
| Payment periods | `src/lib/paymentPeriods.ts` and `src/pages/PaymentsPage.tsx` | Use the existing schedule/period rules. Do not invent a new period assignment algorithm for AI. |
| Income goals | `public.goals` and `src/pages/GoalsPage.tsx` | Progress is earned income inside the inclusive goal date range, matched to the goal currency. |
| Account timezone | Supabase Auth user metadata (currently read by notification generation) | Use only as a display/calendar preference after validating the IANA timezone; never use user-editable metadata for authorization. |

## Financial definitions

### Earned income

- The stored `daily_logs.income` value is the authoritative amount earned for that log.
- Class count and rate are useful explanatory fields, but AI must not overwrite the stored income or recompute historical records from the current workplace rate.
- The existing Payments and Reports views generally consider a log a payable/earned teaching record when `classes > 0`.
- Preserve each workplace's currency. Never add amounts across currencies without a separately sourced, dated conversion rate and explicit user-facing conversion disclosure.
- Keep historical logs associated with their saved workplace identity. Legacy rows may have `workplace_id IS NULL` and a text workplace name; use the existing compatibility matching carefully.

### Received income

- Received income is the sum of saved `payments.amount` records.
- For a received-income timeline, group by `payments.payment_date`, not by the teaching log date.
- Do not treat an expected payment or an outstanding balance as cash received.

### Expected payment and balance

- Expected income for a period is derived from eligible Daily Logs assigned to that workplace's configured pay period.
- The current Payments page preserves manually entered historical payment ranges and splits generated periods around existing ranges to avoid overlap.
- Received amount is the sum of payments attached to the same workplace and exact period.
- Displayed balance is `max(expected - received, 0)`.
- Only call a payment overdue when the configured payday calculation says it is past due. A balance alone is not proof that a workplace has failed to pay.
- The database trigger `public.validate_payment_amount()` prevents payment records from exceeding recorded eligible income and rejects overlapping ranges for a workplace.

### Goal progress

- Goal earned amount is calculated from Daily Logs whose `log_date` is between `start_date` and `end_date`, inclusive.
- The current Goals page includes logs whose workplace currency matches the goal currency.
- Remaining amount is `max(target_amount - earned, 0)`.
- Goal pace and projections are estimates. Label them as estimates and do not promise that a goal will be reached.

## Currency constraints and caveats

- `public.workplaces.currency` currently permits only USD, PHP, and EUR.
- `public.goals.currency` accepts any uppercase three-letter code, so the two parts of the current product are not fully aligned.
- Future currency expansion should use a validated ISO 4217 allowlist and a deliberate migration. Do not loosen the workplace constraint casually as part of AI work.
- Dashboard, Reports and Daily Logs already separate many totals by currency. AI responses must preserve that separation.

## Security contract for future AI functions

1. Require a valid authenticated Supabase user JWT for user-facing AI endpoints.
2. Derive the user ID from the verified token; never accept a client-supplied user ID as authority.
3. Prefer a user-scoped Supabase client with RLS for reads.
4. If service-role access is unavoidable, explicitly filter every user-owned query by the verified user ID.
5. Never expose service-role keys, AI provider keys, or Resend keys to the browser.
6. Send the AI provider only the minimum aggregated metrics needed for the question. Do not send raw notes, email addresses, avatar paths, or unrelated profile data by default.
7. Validate AI output against a strict response schema. Treat model output as explanatory text, never as authoritative financial data or executable actions.
8. AI starts read-only. It must not create, edit, or delete Daily Logs, Payments, Workplaces, or Goals.
9. Keep currencies separate and distinguish earned, received, expected, outstanding, and projected amounts.
10. Explain estimates, date ranges, data gaps, and insufficient history.

## Current Row Level Security review

At the 2026-12-14 review, all seven public tables had RLS enabled. Their authenticated policies restricted reads and writes to rows whose `user_id` (or profile `user_id`) matches `auth.uid()`. The notifications table additionally has a restricted update grant intended to permit marking notifications as read without allowing users to change delivery metadata.

Re-run Supabase security checks after any schema or policy changes. Do not assume the existing policies automatically protect future AI tables.

## Deployed Edge Functions

The deployed source has been copied into this repository without changing the live deployments:

- `generate-notifications` — deployed version 1; JWT verification enabled.
- `send-notification-email` — deployed version 4; JWT verification enabled.
- `delete-account` — deployed version 3; JWT verification enabled.

The source is stored under `supabase/functions/<function-name>/index.ts`. When modifying a function, review its current deployed version first, test in a controlled manner, and deploy only after source review. Never commit secrets.

## Known foundation gaps

- The three functions were previously deployed remotely without source files in GitHub; this has now been corrected by source capture.
- Notification generation currently depends on app activity; a secure scheduled process is a separate task and is not configured by this source backup.
- Supabase Auth leaked-password protection is currently disabled according to the project's security advisor. Enable it in the Supabase Dashboard under Authentication password security settings. Confirm plan availability first; Supabase documents this as available on Pro and above.
- The repository's existing migration directory is incomplete as a from-scratch database history. Some base tables were originally configured separately. Do not treat these migrations alone as a complete production bootstrap.
- No automated end-to-end suite was found. Add focused calculation tests before relying on AI recommendations.

## Metrics to expose to AI later

Only compute these in trusted application/server code, with a currency and date range attached to each metric:

- Earned income by day, week, month, year, and workplace.
- Received income by payment date and workplace.
- Expected amount, received amount, and remaining balance by exact pay period.
- Class count and teaching days by period and workplace.
- Goal target, earned amount, remaining amount, elapsed days, and required pace.
- Comparisons against the immediately preceding equivalent period.
- Projection values only when enough historical data exists, with method and confidence/limitations recorded.

Do not expose a single combined income total when multiple currencies are present.
