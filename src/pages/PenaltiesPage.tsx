import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CalendarDays, CheckCircle2, ShieldAlert, Undo2 } from "lucide-react";
import { Badge, Button, Card, Input, PageHeader, Select } from "../components/ui";
import { getPayPeriodForDate } from "../lib/paymentPeriods";
import { applyPenaltyPeriodCap, calculatePenaltyAmount } from "../lib/penalties";
import { supabase } from "../lib/supabase";
import { useSearchParams } from "react-router";

type Workplace = {
  id: string;
  name: string;
  currency: string;
  rate: number;
  penalty_max_per_period: number | null;
  schedule: string;
  cutoff_day_of_week: number | null;
  cutoff_rule: string;
  pay_cycle_anchor_date: string | null;
  payday_type: "day_of_week" | "day_of_month" | "days_after_cutoff" | "no_fixed_date";
  payday_day_of_week: number | null;
  payday_day_of_month: number | null;
  payday_offset_days: number | null;
  archived: boolean;
};

type PenaltyRule = {
  id: string;
  workplace_id: string;
  name: string;
  calculation_type: "fixed" | "per_class" | "percentage";
  amount: number;
  is_active: boolean;
};

type SavedPeriod = {
  workplace_id: string | null;
  workplace_name: string;
  period_start: string;
  period_end: string;
};

type DailyLog = {
  id: string;
  workplace_id: string | null;
  workplace: string;
  log_date: string;
  classes: number;
  rate_per_class: number;
  income: number;
};

type Penalty = {
  id: string;
  workplace_id: string;
  rule_id: string | null;
  rule_name: string;
  calculation_type: "fixed" | "per_class" | "percentage" | "custom";
  rule_amount: number;
  classes_affected: number;
  penalty_date: string;
  period_start: string;
  period_end: string;
  amount: number;
  requested_amount: number | null;
  currency: string;
  reason: string;
  status: "confirmed" | "disputed" | "reversed";
  notes: string | null;
};

function localDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
  }
}

function readableDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function PenaltiesPage() {
  const [searchParams] = useSearchParams();
  const [workplaces, setWorkplaces] = useState<Workplace[]>([]);
  const [rules, setRules] = useState<PenaltyRule[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [savedPeriods, setSavedPeriods] = useState<SavedPeriod[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [workplaceId, setWorkplaceId] = useState("");
  const [ruleId, setRuleId] = useState("custom");
  const [penaltyDate, setPenaltyDate] = useState(searchParams.get("date") || localDate());
  const [reason, setReason] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const [classesAffected, setClassesAffected] = useState("1");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [historyLimit, setHistoryLimit] = useState(6);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) throw new Error("Please sign in to manage penalties.");
        const [workplaceResult, ruleResult, logResult, periodResult, penaltyResult] = await Promise.all([
          supabase.from("workplaces")
            .select("id, name, currency, rate, penalty_max_per_period, schedule, cutoff_day_of_week, cutoff_rule, pay_cycle_anchor_date, payday_type, payday_day_of_week, payday_day_of_month, payday_offset_days, archived")
            .eq("user_id", userData.user.id).order("created_at", { ascending: true }),
          supabase.from("workplace_penalty_rules")
            .select("id, workplace_id, name, calculation_type, amount, is_active")
            .eq("user_id", userData.user.id).eq("is_active", true).order("created_at", { ascending: true }),
          supabase.from("daily_logs")
            .select("id, workplace_id, workplace, log_date, classes, rate_per_class, income")
            .eq("user_id", userData.user.id),
          supabase.from("payments")
            .select("workplace_id, workplace_name, period_start, period_end")
            .eq("user_id", userData.user.id),
          supabase.from("workplace_penalties")
            .select("id, workplace_id, rule_id, rule_name, calculation_type, rule_amount, classes_affected, penalty_date, period_start, period_end, amount, requested_amount, currency, reason, status, notes")
            .eq("user_id", userData.user.id).order("penalty_date", { ascending: false }).order("created_at", { ascending: false }),
        ]);
        if (workplaceResult.error) throw new Error(workplaceResult.error.message);
        if (ruleResult.error) throw new Error(ruleResult.error.message);
        if (logResult.error) throw new Error(logResult.error.message);
        if (periodResult.error) throw new Error(periodResult.error.message);
        if (penaltyResult.error) throw new Error(penaltyResult.error.message);
        if (active) {
          const loadedWorkplaces = (workplaceResult.data ?? []) as Workplace[];
          setWorkplaces(loadedWorkplaces);
          setRules((ruleResult.data ?? []) as PenaltyRule[]);
          setLogs((logResult.data ?? []) as DailyLog[]);
          setSavedPeriods((periodResult.data ?? []) as SavedPeriod[]);
          setPenalties((penaltyResult.data ?? []) as Penalty[]);
          setWorkplaceId((current) => current || loadedWorkplaces.find((item) => item.name === searchParams.get("workplace"))?.id || loadedWorkplaces.find((item) => !item.archived)?.id || loadedWorkplaces[0]?.id || "");
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load penalty records.");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [reloadKey]);

  const workplace = workplaces.find((item) => item.id === workplaceId);
  const workplaceRules = rules.filter((item) => item.workplace_id === workplaceId);
  const selectedRule = workplaceRules.find((item) => item.id === ruleId);
  const matchingLog = logs.find((item) =>
    item.log_date === penaltyDate &&
    (item.workplace_id === workplaceId || (!item.workplace_id && item.workplace === workplace?.name)),
  );
  const affectedClasses = Math.max(Number(classesAffected) || 0, 0);
  const affectedIncome = matchingLog
    ? (Number(matchingLog.classes ?? 0) > 0
      ? Number(matchingLog.income ?? 0) * (affectedClasses / Number(matchingLog.classes))
      : 0)
    : affectedClasses * Number(workplace?.rate ?? 0);
  const calculationType = selectedRule?.calculation_type ?? "custom";
  const calculatedAmount = calculatePenaltyAmount({
    calculationType,
    ruleAmount: Number(selectedRule?.amount ?? 0),
    classesAffected: affectedClasses,
    affectedIncome,
    customAmount: Number(customAmount),
  });
  const savedPeriod = workplace ? savedPeriods.find((item) =>
    (item.workplace_id === workplace.id || (!item.workplace_id && item.workplace_name === workplace.name)) &&
    penaltyDate >= item.period_start && penaltyDate <= item.period_end
  ) : undefined;
  const payPeriod = savedPeriod
    ? { start: savedPeriod.period_start, end: savedPeriod.period_end }
    : workplace ? getPayPeriodForDate(penaltyDate, workplace) : null;

  useEffect(() => {
    if (selectedRule) setReason(selectedRule.name);
    else setReason("Other / custom penalty");
  }, [ruleId, selectedRule?.id]);

  useEffect(() => {
    if (matchingLog && selectedRule?.calculation_type === "per_class") {
      setClassesAffected(String(matchingLog.classes || 1));
    }
  }, [matchingLog?.id, selectedRule?.id]);

  const activeDeductions = useMemo(
    () => penalties.filter((item) => item.status === "confirmed").reduce((sum, item) => sum + Number(item.amount), 0),
    [penalties],
  );
  const totalByCurrency = useMemo(() => {
    const values = new Map<string, number>();
    for (const item of penalties.filter((entry) => entry.status === "confirmed")) {
      values.set(item.currency, (values.get(item.currency) ?? 0) + Number(item.amount));
    }
    return Array.from(values.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [penalties]);

  async function savePenalty() {
    if (!workplace) { setError("Choose a workplace first."); return; }
    if (!reason.trim()) { setError("Enter a penalty reason."); return; }
    if (!payPeriod) {
      setError(workplace.schedule.toLowerCase().includes("bi-weekly")
        ? "Set the first day of the 14-day cycle in Workplace Settings before recording a penalty."
        : "EarnEd could not determine this date's pay period. Check the workplace schedule.");
      return;
    }
    if (calculatedAmount <= 0) { setError("The calculated penalty must be greater than zero. Check the rule, affected classes, or custom amount."); return; }

    setSaving(true);
    setError("");
    setSuccess("");
    try {
      let appliedAmount = calculatedAmount;
      if (workplace.penalty_max_per_period != null) {
        const { data: existingPenaltyRows, error: existingPenaltyError } = await supabase
          .from("workplace_penalties")
          .select("amount")
          .eq("workplace_id", workplace.id)
          .eq("period_start", payPeriod.start)
          .eq("period_end", payPeriod.end)
          .eq("status", "confirmed");
        if (existingPenaltyError) throw new Error(existingPenaltyError.message);
        const alreadyDeducted = (existingPenaltyRows ?? []).reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
        const capped = applyPenaltyPeriodCap(calculatedAmount, alreadyDeducted, Number(workplace.penalty_max_per_period));
        if (capped.amount <= 0.005) {
          throw new Error("This workplace's maximum penalty deduction for the selected pay period has already been reached.");
        }
        appliedAmount = capped.amount;
      }

      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) throw new Error("You must be signed in to save a penalty.");
      const { error: insertError } = await supabase.from("workplace_penalties").insert({
        user_id: userData.user.id,
        workplace_id: workplace.id,
        rule_id: selectedRule?.id ?? null,
        daily_log_id: matchingLog?.id ?? null,
        rule_name: selectedRule?.name ?? reason.trim(),
        calculation_type: selectedRule?.calculation_type ?? "custom",
        rule_amount: Number(selectedRule?.amount ?? 0),
        classes_affected: selectedRule?.calculation_type === "per_class" ? affectedClasses : 0,
        penalty_date: penaltyDate,
        period_start: payPeriod.start,
        period_end: payPeriod.end,
        amount: appliedAmount,
        requested_amount: calculatedAmount,
        currency: workplace.currency,
        reason: reason.trim(),
        status: "confirmed",
        notes: notes.trim() || null,
      });
      if (insertError) throw new Error(insertError.message);
      setSuccess(appliedAmount < calculatedAmount ? `The workplace cap limited this penalty from ${money(calculatedAmount, workplace.currency)} to ${money(appliedAmount, workplace.currency)} for this pay period. The excess will not carry forward.` : `Penalty recorded. ${money(appliedAmount, workplace.currency)} will be deducted from the ${payPeriod.start} – ${payPeriod.end} pay period.`);
      setReason("");
      setNotes("");
      setCustomAmount("");
      setRuleId("custom");
      setReloadKey((value) => value + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save this penalty.");
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(item: Penalty, status: Penalty["status"]) {
    setUpdatingId(item.id);
    setError("");
    try {
      const { error: updateError } = await supabase.from("workplace_penalties")
        .update({ status }).eq("id", item.id);
      if (updateError) throw new Error(updateError.message);
      setReloadKey((value) => value + 1);
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Unable to update this penalty.");
    } finally {
      setUpdatingId(null);
    }
  }

  if (loading) return <div className="p-6 text-sm text-muted">Loading penalties...</div>;

  return (
    <>
      <PageHeader eyebrow="Income deductions" title="Penalties" description="Record a company penalty once. EarnEd assigns it to the correct pay period and updates your net expected pay." />
      {error && <Card className="mb-4 border-red-200 p-3 text-sm text-red-700 dark:border-red-900 dark:text-red-300"><div className="flex items-start gap-2"><AlertCircle size={17} className="mt-0.5 shrink-0" />{error}</div></Card>}
      {success && <Card className="mb-4 border-emerald-200 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:text-emerald-300"><div className="flex items-start gap-2"><CheckCircle2 size={17} className="mt-0.5 shrink-0" />{success}</div></Card>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)]">
        <Card className="p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark"><ShieldAlert size={19} /></span>
            <div><h2 className="font-bold">Record a penalty</h2><p className="mt-1 text-sm text-muted">Choose the workplace rule and date. EarnEd calculates the amount where possible.</p></div>
          </div>
          {workplaces.length === 0 ? (
            <p className="mt-5 rounded-xl bg-soft p-4 text-sm text-muted">Add a workplace before recording a penalty.</p>
          ) : (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-semibold sm:col-span-2">Workplace
                <Select className="mt-2 w-full" value={workplaceId} onChange={(event) => { setWorkplaceId(event.target.value); setRuleId("custom"); setReason("Other / custom penalty"); }} >
                  {workplaces.map((item) => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
                </Select>
              </label>
              <label className="text-sm font-semibold">Penalty date
                <Input type="date" value={penaltyDate} onChange={(event) => setPenaltyDate(event.target.value)} className="mt-2" />
              </label>
              <label className="text-sm font-semibold">Penalty rule
                <Select className="mt-2 w-full" value={ruleId} onChange={(event) => setRuleId(event.target.value)}>
                  <option value="custom">Custom / one-time amount</option>
                  {workplaceRules.map((rule) => <option key={rule.id} value={rule.id}>{rule.name} · {rule.calculation_type.replace("_", " ")}</option>)}
                </Select>
              </label>
              {ruleId === "custom" ? (
                <label className="text-sm font-semibold sm:col-span-2">Reason
                  <Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="e.g. Late cancellation" maxLength={120} className="mt-2" />
                </label>
              ) : (
                <div className="rounded-xl bg-soft/70 px-3 py-2.5 text-sm sm:col-span-2">
                  <p className="text-xs font-medium text-muted">Selected reason</p>
                  <p className="mt-0.5 font-semibold">{selectedRule?.name}</p>
                </div>
              )}
              {selectedRule?.calculation_type === "per_class" && (
                <label className="text-sm font-semibold">Affected classes
                  <Input type="number" min="1" step="1" value={classesAffected} onChange={(event) => setClassesAffected(event.target.value)} className="mt-2" />
                  <span className="mt-1 block text-xs font-normal text-muted">{matchingLog ? `Prefilled from ${matchingLog.classes} classes in Daily Logs.` : "Enter the affected class count; EarnEd will use it with this rule."}</span>
                </label>
              )}
              {selectedRule?.calculation_type === "percentage" && (
                <div className="rounded-xl bg-soft p-3 text-sm sm:col-span-2">
                  <p className="font-semibold">{selectedRule.amount}% of affected session income</p>
                  <p className="mt-1 text-xs text-muted">{matchingLog ? `Estimated affected session income: ${money(affectedIncome, workplace?.currency ?? "USD")}` : `Estimated from ${classesAffected || 0} affected class(es) × current workplace rate (${money(Number(workplace?.rate ?? 0), workplace?.currency ?? "USD")}).`}</p>
                </div>
              )}
              {ruleId === "custom" && (
                <label className="text-sm font-semibold sm:col-span-2">Penalty amount
                  <Input type="number" min="0.01" step="0.01" value={customAmount} onChange={(event) => setCustomAmount(event.target.value)} placeholder="Enter the amount from your company" className="mt-2" />
                </label>
              )}
              <div className="rounded-xl border border-line bg-soft/60 p-3 sm:col-span-2">
                <div className="flex items-center justify-between gap-3"><span className="text-sm text-muted">Calculated deduction</span><strong className="text-lg">{money(calculatedAmount, workplace?.currency ?? "USD")}</strong></div>
                <p className="mt-1 text-xs text-muted">{payPeriod ? `Assigned pay period: ${readableDate(payPeriod.start)} – ${readableDate(payPeriod.end)}` : "Pay period will appear when the workplace schedule is complete."}</p>
                {matchingLog && <p className="mt-1 text-xs text-muted">Matched Daily Log: {matchingLog.classes} classes · {money(affectedIncome, workplace?.currency ?? "USD")} gross income.</p>}
              </div>
              <details className="group sm:col-span-2">
                <summary className="cursor-pointer text-sm font-semibold text-muted marker:text-brand">Add a note (optional)</summary>
                <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={500} placeholder="Add any useful details from the company..." className="mt-2 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-3 focus:ring-brand/10" />
                <p className="mt-1 text-right text-[11px] text-muted">{notes.length}/500</p>
              </details>
              <div className="sm:col-span-2"><Button className="w-full" onClick={savePenalty} disabled={saving || !workplace || calculatedAmount <= 0 || !payPeriod}>{saving ? "Saving penalty..." : "Confirm and record penalty"}</Button><p className="mt-2 text-xs text-muted">By confirming, you are recording a penalty you have actually received from the company. It will immediately reduce net expected pay for this period.</p></div>
            </div>
          )}
        </Card>

        <Card className="p-4 sm:p-5">
          <h2 className="font-bold">Confirmed deductions</h2>
          <p className="mt-1 text-sm text-muted">Only confirmed entries reduce expected pay. Disputed and reversed entries remain visible but are excluded.</p>
          <div className="mt-4 space-y-2">
            {totalByCurrency.length === 0 ? <p className="rounded-xl bg-soft p-3 text-sm text-muted">No confirmed penalties recorded yet.</p> : totalByCurrency.map(([currency, amount]) => <div key={currency} className="flex items-center justify-between rounded-xl bg-soft p-3"><span className="text-sm text-muted">{currency} total</span><strong>{money(amount, currency)}</strong></div>)}
          </div>
          <div className="mt-4 rounded-xl border border-line p-3 text-xs leading-relaxed text-muted"><strong className="text-ink">How deductions work:</strong> gross Daily Log income is preserved. Confirmed penalties reduce expected pay for their assigned pay period. If deductions exceed gross income, net expected pay stops at zero; the extra amount is shown as unapplied rather than silently carried into another period.</div>
        </Card>
      </div>

      <Card className="mt-7 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4 sm:p-5">
          <div><h2 className="font-bold">Penalty history</h2><p className="mt-1 text-xs text-muted">{penalties.length} recorded entr{penalties.length === 1 ? "y" : "ies"} · Newest first</p></div>
          {penalties.length > 0 && <span className="rounded-full bg-soft px-3 py-1 text-xs text-muted">Showing {Math.min(historyLimit, penalties.length)} of {penalties.length}</span>}
        </div>
        {penalties.length === 0 ? <div className="p-8 text-center text-sm text-muted"><CalendarDays className="mx-auto mb-2" size={24} />No penalties recorded yet.</div> : <div className="divide-y divide-line">{penalties.slice(0, historyLimit).map((item) => {
          const workplaceName = workplaces.find((entry) => entry.id === item.workplace_id)?.name ?? "Workplace";
          return <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{item.reason}</p><Badge status={item.status === "confirmed" ? "success" : item.status === "disputed" ? "warning" : "muted"}>{item.status}</Badge></div><p className="mt-1 text-xs text-muted">{workplaceName} · {readableDate(item.penalty_date)} · Pay period {item.period_start} – {item.period_end}</p><p className="mt-1 text-xs text-muted">{item.rule_name}{item.requested_amount != null && Number(item.requested_amount) > Number(item.amount) ? ` · Period cap applied; requested ${money(Number(item.requested_amount), item.currency)}` : ""}{item.notes ? ` · ${item.notes}` : ""}</p></div>
            <div className="flex items-center justify-between gap-3 sm:justify-end"><strong>{money(Number(item.amount), item.currency)}</strong>{item.status === "confirmed" ? <div className="flex gap-2"><Button variant="secondary" className="min-h-9 px-3 text-xs" disabled={updatingId === item.id} onClick={() => updateStatus(item, "disputed")}>Dispute</Button><Button variant="ghost" className="min-h-9 px-3 text-xs" disabled={updatingId === item.id} onClick={() => updateStatus(item, "reversed")}><Undo2 size={14} /> Reverse</Button></div> : item.status === "disputed" ? <Button variant="secondary" className="min-h-9 px-3 text-xs" disabled={updatingId === item.id} onClick={() => updateStatus(item, "confirmed")}>Confirm</Button> : null}</div>
          </div>;
        })}</div>}
        {penalties.length > historyLimit && (
          <div className="flex justify-center border-t border-line p-4">
            <Button variant="secondary" className="min-h-9 px-4 text-xs" onClick={() => setHistoryLimit((limit) => Math.min(limit + 6, penalties.length))}>Show 6 more</Button>
          </div>
        )}
        {historyLimit > 6 && penalties.length > 6 && (
          <div className="flex justify-center px-4 pb-4">
            <button type="button" className="text-xs font-semibold text-muted hover:text-ink" onClick={() => setHistoryLimit(6)}>Show less</button>
          </div>
        )}
      </Card>
    </>
  );
}
