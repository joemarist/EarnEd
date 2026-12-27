# Workplace Penalty Tracking

## Overview

EarnEd records company penalties separately from Daily Logs. Daily Logs remain the source of gross class income; confirmed penalties are a separate deduction ledger used by Payments, Reports, the Dashboard, and Smart Income Insights.

## Workplace configuration

In Add/Edit Workplace, open **Advanced options · Penalty rules** and add one or more rules:

- **Fixed amount** — deduct the configured amount once.
- **Per affected class** — multiply the configured amount by the affected class count. A matching Daily Log prefills the class count; otherwise the user enters it.
- **Percentage of session income** — calculate the percentage against the affected portion of a matching Daily Log. Without a matching log, EarnEd estimates the affected session income using the workplace's current rate and entered class count.

The optional **maximum total penalty deductions per pay period** caps confirmed penalties for each workplace and exact pay-period date range. Leave it blank for no cap.

## Recording and status

The Penalties page supports a configured rule or a one-time custom amount. The selected date and workplace can be prefilled from the Daily Logs shortcut. EarnEd assigns the record to an existing saved payment period when one covers the date; otherwise it uses the workplace's configured pay schedule.

Saving the form is an explicit confirmation that the user received the penalty from the company. Entries can later be disputed, reconfirmed, or reversed:

- `confirmed` — included in net expected pay.
- `disputed` — retained in history but excluded from deductions.
- `reversed` — retained in history but excluded from deductions.

Each record stores a snapshot of its rule name, calculation type, configured amount, requested amount, applied amount, currency, date, and pay-period boundaries. Editing workplace rules does not rewrite old penalty records.

## Reconciliation

For each workplace and exact pay period:

- Gross earnings = qualifying Daily Log income.
- Confirmed deductions = sum of confirmed penalty amounts.
- Net expected pay = max(gross earnings - confirmed deductions, 0).
- Outstanding = max(net expected pay - payments received, 0).

If deductions exceed gross earnings, net expected pay remains zero and the excess is shown as unapplied. If a workplace cap limits a penalty, the requested amount and applied amount are both retained. Excess deductions are **not automatically carried forward** to a later period.

If a penalty is recorded after a payment was already received, Payments displays any amount received above the adjusted net expected pay so the user can reconcile it. EarnEd does not silently reassign that amount to another pay period.

## Database and security

- `workplace_penalty_rules` stores workplace-specific reusable rules.
- `workplace_penalties` stores individual penalty ledger events and rule snapshots.
- Both tables have RLS policies scoped to `auth.uid()`.
- Database triggers validate workplace ownership, currency, pay-period dates, linked Daily Log ownership, and the optional per-period cap.
- The payment validation trigger checks new payments against gross Daily Log income minus confirmed penalties for the same exact pay period.

## Tests

Run `npm run test:penalties` for calculation and cap tests. The production-check workflow also runs the existing Smart Income Insights tests, penalty tests, TypeScript validation, and production build.
