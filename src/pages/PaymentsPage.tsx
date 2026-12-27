import {
  AlertCircle,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  Download,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge, Button, Card, Input, PageHeader, Select } from "../components/ui";
import { getPayPeriodForDate } from "../lib/paymentPeriods";
import { calculateNetExpected, calculateUnappliedDeduction } from "../lib/penalties";
import { supabase } from "../lib/supabase";
import { downloadText } from "../lib/utils";

type Workplace = {
  id: string;
  name: string;
  currency: string;
  archived: boolean;
  schedule: string;
  cutoff_rule: string;
  cutoff_day_of_week: number | null;
  pay_cycle_anchor_date: string | null;
  payday_type: "day_of_week" | "day_of_month" | "days_after_cutoff" | "no_fixed_date";
  payday_day_of_week: number | null;
  payday_day_of_month: number | null;
  payday_offset_days: number | null;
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

type Payment = {
  id: string;
  workplace_id: string | null;
  workplace_name: string;
  period_start: string;
  period_end: string;
  amount: number;
  currency: string;
  payment_date: string;
  payment_method: string | null;
  reference_number: string | null;
  notes: string | null;
};

type Penalty = {
  id: string;
  workplace_id: string;
  period_start: string;
  period_end: string;
  amount: number;
  status: "confirmed" | "disputed" | "reversed";
};

type PeriodSummary = {
  key: string;
  workplaceId: string | null;
  workplace: string;
  currency: string;
  start: string;
  end: string;
  dueDate: string;
  grossExpected: number;
  deductions: number;
  unappliedDeductions: number;
  expected: number;
  received: number;
  payments: Payment[];
  balance: number;
  status: "Paid" | "Partial" | "Unpaid" | "Upcoming";
};

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);
  }
}

function todayLocal() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function displayDate(value: string) {
  if (!value) return "—";
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function csvCell(value: string | number) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

function sameWorkplace(
  item: { workplace_id: string | null; workplace_name?: string; workplace?: string },
  workplace: Workplace,
) {
  return item.workplace_id === workplace.id ||
    (!item.workplace_id && (item.workplace_name ?? item.workplace) === workplace.name);
}

function addDateDays(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function getPaymentDueDate(periodEnd: string, workplace: Workplace) {
  const [year, month, day] = periodEnd.split("-").map(Number);
  const endDate = new Date(Date.UTC(year, month - 1, day));

  if (workplace.payday_type === "days_after_cutoff") {
    return addDateDays(periodEnd, Math.max(workplace.payday_offset_days ?? 0, 0));
  }

  if (workplace.payday_type === "day_of_week") {
    const targetDay = workplace.payday_day_of_week ?? 5;
    const currentDay = endDate.getUTCDay() || 7;
    let offset = (targetDay - currentDay + 7) % 7;
    if (offset === 0) offset = 7;
    return addDateDays(periodEnd, offset);
  }

  if (workplace.payday_type === "day_of_month") {
    const targetDay = workplace.payday_day_of_month ?? 15;
    const dueMonth = targetDay >= day ? month - 1 : month;
    const dueYear = year + Math.floor(dueMonth / 12);
    const normalizedMonth = (dueMonth + 12) % 12;
    const lastDay = new Date(Date.UTC(dueYear, normalizedMonth + 1, 0)).getUTCDate();
    return [
      dueYear,
      String(normalizedMonth + 1).padStart(2, "0"),
      String(Math.min(targetDay, lastDay)).padStart(2, "0"),
    ].join("-");
  }

  return periodEnd;
}

function buildPeriodSummaries(
  logs: DailyLog[],
  payments: Payment[],
  workplaces: Workplace[],
  penalties: Penalty[],
): PeriodSummary[] {
  const groups = new Map<string, PeriodSummary>();
  const getGroup = (
    workplace: Workplace,
    start: string,
    end: string,
  ) => {
    const key = [workplace.id, start, end].join("|");
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        workplaceId: workplace.id,
        workplace: workplace.name,
        currency: workplace.currency || "USD",
        start,
        end,
        dueDate: getPaymentDueDate(end, workplace),
        grossExpected: 0,
        deductions: 0,
        unappliedDeductions: 0,
        expected: 0,
        received: 0,
        payments: [],
        balance: 0,
        status: "Unpaid",
      });
    }
    return groups.get(key)!;
  };

  for (const log of logs) {
    // A saved Daily Log only qualifies for a pay period when it records
    // at least one completed class. Empty/zero-class entries must not create
    // otherwise misleading payment periods.
    if (Number(log.classes ?? 0) <= 0) continue;

    const workplace = workplaces.find((item) =>
      item.id === log.workplace_id || (!log.workplace_id && item.name === log.workplace),
    );
    if (!workplace) continue;

    const scheduled = getPayPeriodForDate(log.log_date, workplace);
    if (!scheduled) {
      // A bi-weekly workplace may not have its one-time anchor configured yet.
      // Still calculate historical periods that already have saved payment dates.
      const legacyPayment = payments.find((payment) =>
        sameWorkplace(payment, workplace) &&
        log.log_date >= payment.period_start &&
        log.log_date <= payment.period_end,
      );
      if (legacyPayment) {
        getGroup(workplace, legacyPayment.period_start, legacyPayment.period_end).grossExpected +=
          Math.max(Number(log.income ?? 0), 0);
      }
      continue;
    }

    // Preserve existing manually-entered ranges. New periods are split around
    // legacy ranges so an automatic period can never overlap an existing one.
    const overlappingPayments = payments
      .filter((payment) =>
        sameWorkplace(payment, workplace) &&
        payment.period_start <= scheduled.end &&
        payment.period_end >= scheduled.start,
      )
      .sort((a, b) => a.period_start.localeCompare(b.period_start));

    const coveringPayment = overlappingPayments.find((payment) =>
      log.log_date >= payment.period_start && log.log_date <= payment.period_end,
    );

    let start = scheduled.start;
    let end = scheduled.end;

    if (coveringPayment) {
      start = coveringPayment.period_start;
      end = coveringPayment.period_end;
    } else if (overlappingPayments.length > 0) {
      const previous = overlappingPayments
        .filter((payment) => payment.period_end < log.log_date)
        .sort((a, b) => b.period_end.localeCompare(a.period_end))[0];
      const next = overlappingPayments
        .filter((payment) => payment.period_start > log.log_date)
        .sort((a, b) => a.period_start.localeCompare(b.period_start))[0];

      if (previous) start = addDateDays(previous.period_end, 1);
      if (next) end = addDateDays(next.period_start, -1);
      if (start > end || log.log_date < start || log.log_date > end) continue;
    }

    getGroup(workplace, start, end).grossExpected += Math.max(Number(log.income ?? 0), 0);
  }

  for (const penalty of penalties) {
    if (penalty.status !== "confirmed") continue;
    const workplace = workplaces.find((item) => item.id === penalty.workplace_id);
    if (!workplace) continue;
    getGroup(workplace, penalty.period_start, penalty.period_end).deductions += Math.max(Number(penalty.amount ?? 0), 0);
  }

  for (const penalty of penalties) {
    if (penalty.status !== "confirmed") continue;
    const workplace = workplaces.find((item) => item.id === penalty.workplace_id);
    if (!workplace) continue;
    getGroup(workplace, penalty.period_start, penalty.period_end).deductions += Math.max(Number(penalty.amount ?? 0), 0);
  }

  for (const payment of payments) {
    const workplace = workplaces.find((item) => item.id === payment.workplace_id) ??
      workplaces.find((item) => !payment.workplace_id && item.name === payment.workplace_name);
    if (!workplace) continue;

    // Attach saved payments only to a period that was generated from at least
    // one qualifying Daily Log. Do not create an automatic period from a
    // payment record alone when no class entry exists for that workplace.
    const key = [workplace.id, payment.period_start, payment.period_end].join("|");
    const group = groups.get(key);
    if (!group) continue;

    group.received += Number(payment.amount ?? 0);
    group.payments.push(payment);
  }

  return Array.from(groups.values())
    .map((group) => {
      const expected = calculateNetExpected(group.grossExpected, group.deductions);
      const unappliedDeductions = calculateUnappliedDeduction(group.grossExpected, group.deductions);
      const balance = Math.max(expected - group.received, 0);
      const status: PeriodSummary["status"] =
        expected > 0 && balance <= 0.005
          ? "Paid"
          : group.received > 0
            ? "Partial"
            : group.dueDate > todayLocal()
              ? "Upcoming"
              : "Unpaid";
      return { ...group, expected, unappliedDeductions, balance, status };
    })
    .sort((a, b) =>
      b.end.localeCompare(a.end) || a.workplace.localeCompare(b.workplace),
    );
}

export function PaymentsPage() {
  const [workplaces, setWorkplaces] = useState<Workplace[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [selected, setSelected] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedPeriods, setExpandedPeriods] = useState<string[]>([]);
  const [collapsedWorkplaces, setCollapsedWorkplaces] = useState<string[]>([]);
  const [showSettledPeriods, setShowSettledPeriods] = useState<string[]>([]);
  const [recordingPeriod, setRecordingPeriod] = useState<PeriodSummary | null>(null);
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pageError, setPageError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadData() {
      setLoading(true);
      setPageError("");

      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError || !sessionData.session?.user) {
          throw new Error("Please sign in to view your payment records.");
        }

        const [workplaceResult, logResult, paymentResult, penaltyResult] = await Promise.all([
          supabase
            .from("workplaces")
            .select("id, name, currency, archived, schedule, cutoff_rule, cutoff_day_of_week, pay_cycle_anchor_date, payday_type, payday_day_of_week, payday_day_of_month, payday_offset_days")
            .eq("user_id", sessionData.session.user.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("daily_logs")
            .select("id, workplace_id, workplace, log_date, classes, rate_per_class, income")
            .eq("user_id", sessionData.session.user.id)
            .order("log_date", { ascending: true }),
          supabase
            .from("payments")
            .select("id, workplace_id, workplace_name, period_start, period_end, amount, currency, payment_date, payment_method, reference_number, notes")
            .eq("user_id", sessionData.session.user.id)
            .order("payment_date", { ascending: false }),
          supabase
            .from("workplace_penalties")
            .select("id, workplace_id, period_start, period_end, amount, status")
            .eq("user_id", sessionData.session.user.id),
        ]);

        if (workplaceResult.error) throw new Error(workplaceResult.error.message);
        if (logResult.error) throw new Error(logResult.error.message);
        if (paymentResult.error) throw new Error(paymentResult.error.message);
        if (penaltyResult.error) throw new Error(penaltyResult.error.message);
        if (penaltyResult.error) throw new Error(penaltyResult.error.message);

        if (active) {
          setWorkplaces((workplaceResult.data ?? []) as Workplace[]);
          setLogs((logResult.data ?? []) as DailyLog[]);
          setPayments((paymentResult.data ?? []) as Payment[]);
          setPenalties((penaltyResult.data ?? []) as Penalty[]);
          setPenalties((penaltyResult.data ?? []) as Penalty[]);
        }
      } catch (error) {
        if (active) {
          setPageError(error instanceof Error ? error.message : "We could not load your payment data.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadData();
    return () => { active = false; };
  }, [reloadKey]);

  const periodSummaries = useMemo(
    () => buildPeriodSummaries(logs, payments, workplaces, penalties),
    [logs, payments, workplaces, penalties],
  );

  const filteredPeriods = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return periodSummaries.filter((item) => {
      const matchesWorkplace = selected === "all" || item.workplaceId === selected;
      const matchesStatus = statusFilter === "all" || item.status.toLowerCase() === statusFilter;
      const matchesSearch = !query ||
        item.workplace.toLowerCase().includes(query) ||
        item.payments.some((payment) =>
          [payment.reference_number, payment.payment_method, payment.notes]
            .some((value) => value?.toLowerCase().includes(query)),
        );
      return matchesWorkplace && matchesStatus && matchesSearch;
    });
  }, [periodSummaries, selected, statusFilter, searchTerm]);

  const periodsByWorkplace = useMemo(() => {
    const grouped = new Map<string, { workplaceId: string; workplace: string; currency: string; periods: PeriodSummary[] }>();
    for (const period of filteredPeriods) {
      const id = period.workplaceId ?? period.workplace;
      const current = grouped.get(id) ?? {
        workplaceId: id,
        workplace: period.workplace,
        currency: period.currency,
        periods: [],
      };
      current.periods.push(period);
      grouped.set(id, current);
    }
    return Array.from(grouped.values())
      .map((group) => ({
        ...group,
        periods: group.periods.sort((a, b) => b.end.localeCompare(a.end)),
        expected: group.periods.reduce((sum, period) => sum + period.expected, 0),
        received: group.periods.reduce((sum, period) => sum + period.received, 0),
        outstanding: group.periods.reduce((sum, period) => sum + period.balance, 0),
        unpaidCount: group.periods.filter((period) => period.balance > 0.005).length,
      }))
      .sort((a, b) => a.workplace.localeCompare(b.workplace));
  }, [filteredPeriods]);

  const nextDuePeriods = useMemo(() => {
    const byWorkplace = new Map<string, PeriodSummary>();
    for (const period of periodSummaries) {
      if (!period.workplaceId || period.balance <= 0.005 || period.dueDate > todayLocal()) continue;
      const current = byWorkplace.get(period.workplaceId);
      if (!current || period.start < current.start) byWorkplace.set(period.workplaceId, period);
    }
    return Array.from(byWorkplace.values()).sort((a, b) => a.workplace.localeCompare(b.workplace));
  }, [periodSummaries]);

  const totalsByCurrency = useMemo(() => {
    const totals = new Map<string, { earned: number; deductions: number; received: number; outstanding: number }>();
    const add = (currency: string, field: "earned" | "deductions" | "received" | "outstanding", value: number) => {
      const current = totals.get(currency) ?? { earned: 0, deductions: 0, received: 0, outstanding: 0 };
      current[field] += value;
      totals.set(currency, current);
    };

    for (const log of logs) {
      if (Number(log.classes ?? 0) <= 0) continue;
      const currency =
        workplaces.find((item) => item.id === log.workplace_id)?.currency ??
        workplaces.find((item) => !log.workplace_id && item.name === log.workplace)?.currency ??
        "USD";
      add(currency, "earned", Math.max(Number(log.income ?? 0), 0));
    }
    for (const penalty of penalties) {
      if (penalty.status !== "confirmed") continue;
      const currency = workplaces.find((item) => item.id === penalty.workplace_id)?.currency ?? "USD";
      add(currency, "deductions", Number(penalty.amount ?? 0));
    }
    for (const penalty of penalties) {
      if (penalty.status !== "confirmed") continue;
      const currency = workplaces.find((item) => item.id === penalty.workplace_id)?.currency ?? "USD";
      add(currency, "deductions", Number(penalty.amount ?? 0));
    }
    for (const payment of payments) add(payment.currency || "USD", "received", Number(payment.amount ?? 0));
    for (const period of periodSummaries) add(period.currency, "outstanding", period.balance);

    return Array.from(totals.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [logs, payments, workplaces, periodSummaries, penalties]);

  const earnedTotal = totalsByCurrency.map(([currency, totals]) => formatMoney(totals.earned, currency));
  const deductionsTotal = totalsByCurrency.map(([currency, totals]) => formatMoney(totals.deductions, currency));
  const deductionsTotal = totalsByCurrency.map(([currency, totals]) => formatMoney(totals.deductions, currency));
  const receivedTotal = totalsByCurrency.map(([currency, totals]) => formatMoney(totals.received, currency));
  const outstandingTotal = totalsByCurrency.map(([currency, totals]) => formatMoney(totals.outstanding, currency));

  function openRecordModal(period: PeriodSummary) {
    setRecordingPeriod(period);
    setAmount("");
    setSaveError("");
  }

  async function savePayment() {
    if (!recordingPeriod) return;
    const workplace = workplaces.find((item) => item.id === recordingPeriod.workplaceId);
    if (!workplace) {
      setSaveError("The workplace for this payment period could not be found.");
      return;
    }

    const numericAmount = Number(amount);
    if (!amount.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setSaveError("Enter an amount greater than zero.");
      return;
    }
    if (numericAmount > recordingPeriod.balance + 0.005) {
      setSaveError("The amount is higher than the remaining balance of " +
        formatMoney(recordingPeriod.balance, recordingPeriod.currency) + ".");
      return;
    }
    if (recordingPeriod.end > todayLocal()) {
      setSaveError("This workplace's expected payday has not arrived yet.");
      return;
    }

    setSaving(true);
    setSaveError("");

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      const signedInUser = sessionData.session?.user;
      if (sessionError || !signedInUser) throw new Error("You must be signed in to record a payment.");

      // Recheck the exact generated period immediately before saving.
      const [latestLogsResult, latestPaymentsResult, latestPenaltiesResult] = await Promise.all([
        supabase
          .from("daily_logs")
          .select("id, workplace_id, workplace, log_date, classes, income")
          .eq("user_id", signedInUser.id)
          .gte("log_date", recordingPeriod.start)
          .lte("log_date", recordingPeriod.end),
        supabase
          .from("payments")
          .select("id, amount, workplace_id, workplace_name, period_start, period_end")
          .eq("user_id", signedInUser.id)
          .eq("period_start", recordingPeriod.start)
          .eq("period_end", recordingPeriod.end),
        supabase.from("workplace_penalties")
          .select("amount")
          .eq("user_id", signedInUser.id)
          .eq("workplace_id", workplace.id)
          .eq("period_start", recordingPeriod.start)
          .eq("period_end", recordingPeriod.end)
          .eq("status", "confirmed"),
      ]);
      if (latestLogsResult.error) throw new Error(latestLogsResult.error.message);
      if (latestPaymentsResult.error) throw new Error(latestPaymentsResult.error.message);
      if (latestPenaltiesResult.error) throw new Error(latestPenaltiesResult.error.message);
      if (latestPenaltiesResult.error) throw new Error(latestPenaltiesResult.error.message);

      const latestLogs = (latestLogsResult.data ?? []) as DailyLog[];
      const latestPayments = (latestPaymentsResult.data ?? []) as Payment[];
      const latestExpected = latestLogs.reduce((total, log) =>
        sameWorkplace(log, workplace) && Number(log.classes ?? 0) > 0
          ? total + Math.max(Number(log.income ?? 0), 0)
          : total, 0);
      const latestReceived = latestPayments.reduce((total, payment) =>
        sameWorkplace(payment, workplace) ? total + Number(payment.amount ?? 0) : total, 0);
      const latestDeductions = (latestPenaltiesResult.data ?? []).reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
      const latestNetExpected = calculateNetExpected(latestExpected, latestDeductions);
      const latestRemaining = Math.max(latestNetExpected - latestReceived, 0);

      if (latestNetExpected <= 0) throw new Error("No net income remains in this pay period after confirmed penalties.");
      if (latestRemaining <= 0.005) throw new Error("This pay period has already been fully paid.");
      if (numericAmount > latestRemaining + 0.005) {
        throw new Error("The remaining balance changed to " +
          formatMoney(latestRemaining, workplace.currency) + ". Please refresh and try again.");
      }

      const { error } = await supabase.from("payments").insert({
        user_id: signedInUser.id,
        workplace_id: workplace.id,
        workplace_name: workplace.name,
        period_start: recordingPeriod.start,
        period_end: recordingPeriod.end,
        amount: numericAmount,
        currency: workplace.currency || "USD",
        payment_date: todayLocal(),
        payment_method: null,
        reference_number: null,
        notes: null,
      });

      if (error) throw new Error(error.message);

      setRecordingPeriod(null);
      setAmount("");
      setReloadKey((value) => value + 1);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "We could not save this payment.");
    } finally {
      setSaving(false);
    }
  }

  const csv = [
    ["Workplace", "Period start", "Period end", "Currency", "Gross earned", "Penalty deductions", "Net expected", "Received", "Balance", "Status", "Payment dates"].map(csvCell).join(","),
    ...filteredPeriods.map((item) =>
      [
        item.workplace,
        item.start,
        item.end,
        item.currency,
        item.grossExpected.toFixed(2),
        item.deductions.toFixed(2),
        item.expected.toFixed(2),
        item.received.toFixed(2),
        item.balance.toFixed(2),
        item.status,
        item.payments.map((payment) => payment.payment_date).join("; "),
      ].map(csvCell).join(","),
    ),
  ].join("\n");

  const kpiCards: Array<{ label: string; values: string[]; detail: string; Icon: typeof TrendingUp; warning: boolean }> = [
    { label: "Total earned from logs", values: earnedTotal, detail: "Uses saved Daily Logs income and historical class rates", Icon: TrendingUp, warning: false },
    { label: "Penalty deductions", values: deductionsTotal, detail: "Confirmed company penalties recorded for pay periods", Icon: ShieldAlert, warning: true },
    { label: "Penalty deductions", values: deductionsTotal, detail: "Confirmed company penalties recorded for pay periods", Icon: ShieldAlert, warning: true },
    { label: "Payments received", values: receivedTotal, detail: payments.length + " payment record" + (payments.length === 1 ? "" : "s") + " saved", Icon: CalendarCheck, warning: false },
    { label: "Outstanding pay", values: outstandingTotal, detail: "Includes generated periods with unpaid balances", Icon: AlertCircle, warning: true },
  ];

  if (loading) return <div className="p-6 text-sm text-muted">Loading payments...</div>;

  const workplacesMissingAnchor = workplaces.filter((item) =>
    item.schedule.toLowerCase() === "bi-weekly" && !item.pay_cycle_anchor_date,
  );

  return (
    <>
      <PageHeader
        eyebrow="Reconciliation"
        title="Payments"
        description="Pay periods are generated from each workplace's schedule. Record the amount received—EarnEd handles the dates."
        action={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <Button
              className="w-full sm:w-auto"
              variant="secondary"
              onClick={() => downloadText("earned-payments.csv", csv)}
              disabled={filteredPeriods.length === 0}
            >
              <Download size={16} /> <span className="hidden sm:inline">Export CSV</span>
            </Button>
            <Button className="w-full sm:w-auto" onClick={() => nextDuePeriods[0] && openRecordModal(nextDuePeriods[0])} disabled={nextDuePeriods.length === 0}>
              <Plus size={16} /> <span className="sm:hidden">Record payment</span><span className="hidden sm:inline">Record next payment</span>
            </Button>
          </div>
        }
      />

      {pageError && (
        <Card className="mb-5 border-red-200 p-4 dark:border-red-900">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 shrink-0 text-red-600" size={18} />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-red-700 dark:text-red-300">{pageError}</p>
              <Button className="mt-3" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
                <RefreshCw size={14} /> Try again
              </Button>
            </div>
          </div>
        </Card>
      )}

      {workplacesMissingAnchor.length > 0 && (
        <Card className="mb-5 border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/40">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 shrink-0 text-amber-600" size={18} />
            <div>
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">Complete your bi-weekly schedule setup</p>
              <p className="mt-1 text-sm text-amber-800/80 dark:text-amber-200/70">
                {workplacesMissingAnchor.map((item) => item.name).join(", ")} needs a one-time first-day-of-cycle date in Workplace Settings before EarnEd can generate accurate 14-day periods.
              </p>
            </div>
          </div>
        </Card>
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 sm:gap-4">
        {kpiCards.map(({ label, values, detail, Icon, warning }) => (
          <Card key={label} className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm text-muted">{label}</p>
                <div className="mt-2 space-y-1">
                  {values.length > 0 ? values.map((value, index) => <p key={label + index} className="break-all text-lg font-bold sm:text-xl">{value}</p>) : <p className="text-2xl font-bold">—</p>}
                </div>
              </div>
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${warning ? "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" : "bg-brand-soft text-brand-dark"}`}>
                <Icon size={19} />
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted sm:mt-3">{detail}</p>
          </Card>
        ))}
      </section>

      <Card className="mt-5 min-w-0 overflow-hidden">
        <div className="flex flex-col justify-between gap-4 border-b border-line p-4 sm:p-5 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-bold">Pay-period reconciliation</h2>
            <p className="text-xs text-muted">Periods are calculated from Daily Logs and each workplace's saved payment schedule.</p>
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
            <label className="relative block">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
              <Input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search workplace or reference" className="pl-9" />
            </label>
            <Select value={selected} onChange={(event) => setSelected(event.target.value)} className="w-full">
              <option value="all">All workplaces</option>
              {workplaces.map((item) => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
            </Select>
            <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="w-full">
              <option value="all">All statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid</option>
              <option value="upcoming">Upcoming</option>
            </Select>
          </div>
        </div>

        {filteredPeriods.length === 0 ? (
          <div className="p-8 text-center">
            <CalendarCheck className="mx-auto text-muted" size={28} />
            <h3 className="mt-3 font-semibold">{periodSummaries.length === 0 ? "No generated pay periods yet" : "No matching pay periods"}</h3>
            <p className="mx-auto mt-1 max-w-lg text-sm text-muted">
              {periodSummaries.length === 0
                ? "Add Daily Logs to let EarnEd calculate your expected pay automatically. Check that each workplace has a complete payment schedule."
                : "Try changing your search, workplace, or status filters."}
            </p>
          </div>
        ) : (
          <div className="min-w-0 space-y-4 p-3 sm:p-5">
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-xs text-muted">
                {periodsByWorkplace.length} workplace{periodsByWorkplace.length === 1 ? "" : "s"} · {filteredPeriods.length} pay period{filteredPeriods.length === 1 ? "" : "s"}
              </p>
              <div className="flex w-full gap-2 sm:w-auto">
                <Button variant="ghost" className="min-h-10 flex-1 px-3 text-xs sm:flex-none" onClick={() => setCollapsedWorkplaces(periodsByWorkplace.map((group) => group.workplaceId))}>Collapse all</Button>
                <Button variant="ghost" className="min-h-10 flex-1 px-3 text-xs sm:flex-none" onClick={() => setCollapsedWorkplaces([])}>Expand all</Button>
              </div>
            </div>
            {periodsByWorkplace.map((group) => {
              const isCollapsed = collapsedWorkplaces.includes(group.workplaceId);
              return (
                <section key={group.workplaceId} className="min-w-0 overflow-hidden rounded-2xl border border-line bg-surface">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => setCollapsedWorkplaces((previous) => isCollapsed
                      ? previous.filter((id) => id !== group.workplaceId)
                      : [...previous, group.workplaceId])}
                    className="flex w-full min-w-0 flex-col gap-3 bg-soft/60 p-4 text-left transition-colors hover:bg-soft sm:gap-4 sm:p-5"
                  >
                    <div className="flex w-full min-w-0 items-start justify-between gap-2 sm:gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark">
                          <CalendarCheck size={17} />
                        </span>
                        <div className="min-w-0">
                          <h3 className="break-words font-bold leading-snug">{group.workplace}</h3>
                          <p className="mt-0.5 text-xs text-muted">
                            {group.periods.length} pay period{group.periods.length === 1 ? "" : "s"} · {group.unpaidCount} with balance
                          </p>
                        </div>
                      </div>
                      <span className="flex shrink-0 items-center gap-1 text-[10px] font-semibold text-muted sm:gap-2 sm:text-xs">
                        <span className="sm:hidden">{isCollapsed ? "Show" : "Hide"}</span><span className="hidden sm:inline">{isCollapsed ? "Show periods" : "Hide periods"}</span>
                        {isCollapsed ? <ChevronRight size={17} /> : <ChevronDown size={17} />}
                      </span>
                    </div>
                    <div className="grid w-full min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4 sm:gap-3">
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-3 py-2.5 sm:block min-[390px]:py-2">
                        <p className="text-[10px] uppercase tracking-wide text-muted">Net expected</p>
                        <p className="break-all text-right text-sm font-semibold sm:text-left sm:mt-1">{formatMoney(group.expected, group.currency)}</p>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-3 py-3 sm:block sm:py-2">
                        <p className="text-[10px] uppercase tracking-wide text-muted">Deductions</p>
                        <p className="break-all text-right text-sm font-semibold sm:mt-1 sm:text-left">{formatMoney(group.periods.reduce((sum, period) => sum + period.deductions, 0), group.currency)}</p>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-3 py-3 sm:block sm:py-2">
                        <p className="text-[10px] uppercase tracking-wide text-muted">Received</p>
                        <p className="break-all text-right text-sm font-semibold sm:mt-1 sm:text-left">{formatMoney(group.received, group.currency)}</p>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-line/70 bg-surface px-3 py-3 sm:block sm:py-2">
                        <p className="text-[10px] uppercase tracking-wide text-muted">Outstanding</p>
                        <p className={`break-all text-right text-sm font-bold sm:text-left sm:mt-1 ${group.outstanding > 0.005 ? "text-amber-600" : "text-emerald-600"}`}>{formatMoney(group.outstanding, group.currency)}</p>
                      </div>
                    </div>
                  </button>
                  {!isCollapsed && (
                    <div className="divide-y divide-line">
                      {group.periods.filter((item) => item.status !== "Paid" || showSettledPeriods.includes(group.workplaceId)).map((item) => (
                        <div key={item.key} className="min-w-0 p-4 sm:p-5">
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="break-words text-sm font-semibold leading-snug sm:text-base">{displayDate(item.start)} – {displayDate(item.end)}</p>
                                <Badge status={item.status.toLowerCase()}>{item.status}</Badge>
                              </div>
                              <p className="mt-1 text-xs text-muted">Expected payday: {displayDate(item.dueDate)}</p>
                              <p className="mt-1 text-xs text-muted">Gross {formatMoney(item.grossExpected, item.currency)} · Deductions {formatMoney(item.deductions, item.currency)} · Net {formatMoney(item.expected, item.currency)}</p>
                              {item.unappliedDeductions > 0.005 && <p className="mt-1 text-xs font-semibold text-amber-600">Unapplied deduction: {formatMoney(item.unappliedDeductions, item.currency)} (penalties exceed recorded gross income)</p>}
                              <p className="mt-1 text-xs text-muted">Gross {formatMoney(item.grossExpected, item.currency)} · Deductions {formatMoney(item.deductions, item.currency)} · Net {formatMoney(item.expected, item.currency)}</p>
                              {item.unappliedDeductions > 0.005 && <p className="mt-1 text-xs font-semibold text-amber-600">Unapplied deduction: {formatMoney(item.unappliedDeductions, item.currency)} (penalties exceed recorded gross income)</p>}
                            </div>
                            <div className="grid grid-cols-1 gap-2 rounded-xl bg-soft/50 p-3 text-sm min-[390px]:grid-cols-2 xl:grid-cols-4 min-[390px]:gap-3 lg:min-w-[420px]">
                              <div className="flex items-center justify-between gap-3 min-[390px]:block"><p className="text-[10px] uppercase tracking-wide text-muted">Net expected</p><p className="font-semibold min-[390px]:mt-1">{formatMoney(item.expected, item.currency)}</p></div>
                              <div className="flex items-center justify-between gap-3 min-[390px]:block"><p className="text-[10px] uppercase tracking-wide text-muted">Penalty deductions</p><p className="font-semibold min-[390px]:mt-1">{formatMoney(item.deductions, item.currency)}</p></div>
                              <div className="flex items-center justify-between gap-3 min-[390px]:block"><p className="text-[10px] uppercase tracking-wide text-muted">Penalty deductions</p><p className="font-semibold min-[390px]:mt-1">{formatMoney(item.deductions, item.currency)}</p></div>
                              <div className="flex items-center justify-between gap-3 min-[390px]:block"><p className="text-[10px] uppercase tracking-wide text-muted">Received</p><p className="font-semibold min-[390px]:mt-1">{formatMoney(item.received, item.currency)}</p></div>
                              <div className="flex items-center justify-between gap-3 min-[390px]:block"><p className="text-[10px] uppercase tracking-wide text-muted">Balance</p><p className={`font-bold min-[390px]:mt-1 ${item.balance > 0.005 ? "text-amber-600" : "text-emerald-600"}`}>{formatMoney(item.balance, item.currency)}</p></div>
                            </div>
                          </div>
                          <div className="mt-4 flex flex-col items-stretch gap-3 min-[420px]:flex-row min-[420px]:items-center sm:justify-between">
                            <button
                              type="button"
                              className="min-h-11 w-full rounded-xl border border-line px-3 text-center text-sm font-semibold text-brand hover:bg-soft sm:min-h-10 sm:w-auto sm:border-0 sm:px-0 sm:text-left"
                              aria-expanded={expandedPeriods.includes(item.key)}
                              onClick={() => setExpandedPeriods((previous) => previous.includes(item.key) ? previous.filter((key) => key !== item.key) : [...previous, item.key])}
                            >
                              {expandedPeriods.includes(item.key) ? "Hide payment history" : `Payment history (${item.payments.length})`}
                            </button>
                            {item.balance > 0.005 && item.dueDate <= todayLocal() && item.expected > 0 ? (
                              <Button className="min-h-11 w-full px-4 text-sm sm:w-auto" onClick={() => openRecordModal(item)}>Record amount</Button>
                            ) : item.status === "Upcoming" ? (
                              <span className="text-xs text-muted">Not yet due</span>
                            ) : null}
                          </div>
                          {expandedPeriods.includes(item.key) && (
                            <div className="mt-3 rounded-xl border border-line bg-soft/40 p-3 sm:p-4">
                              {item.payments.length === 0 ? (
                                <p className="text-xs text-muted">No payment has been recorded for this period yet.</p>
                              ) : (
                                <div className="space-y-2">
                                  {item.payments.slice().sort((a, b) => b.payment_date.localeCompare(a.payment_date)).map((payment) => (
                                    <div key={payment.id} className="grid gap-2 rounded-lg border border-line bg-surface p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                                      <span><strong>Date:</strong> {displayDate(payment.payment_date)}</span>
                                      <span><strong>Amount:</strong> {formatMoney(Number(payment.amount), payment.currency)}</span>
                                      <span><strong>Method:</strong> {payment.payment_method || "—"}</span>
                                      <span><strong>Reference:</strong> {payment.reference_number || "—"}</span>
                                      {payment.notes && <span className="sm:col-span-2 lg:col-span-4"><strong>Notes:</strong> {payment.notes}</span>}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                      {group.periods.some((item) => item.status === "Paid") && (
                        <div className="border-t border-line bg-soft/30 p-3 sm:px-5">
                          <button
                            type="button"
                            aria-expanded={showSettledPeriods.includes(group.workplaceId)}
                            onClick={() => setShowSettledPeriods((previous) =>
                              previous.includes(group.workplaceId)
                                ? previous.filter((id) => id !== group.workplaceId)
                                : [...previous, group.workplaceId])}
                            className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm font-semibold text-muted transition hover:bg-soft hover:text-ink"
                          >
                            <span>{showSettledPeriods.includes(group.workplaceId) ? "Hide settled periods" : `View settled periods (${group.periods.filter((item) => item.status === "Paid").length})`}</span>
                            {showSettledPeriods.includes(group.workplaceId) ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="mt-5 border-brand/15 bg-brand-soft/40 p-5 dark:bg-brand/5">
        <div className="flex items-start gap-3">
          <CalendarCheck className="mt-0.5 shrink-0 text-brand" size={19} />
          <div>
            <h3 className="font-bold">Automatic payment periods</h3>
            <p className="mt-1 text-sm leading-6 text-muted">
              EarnEd groups Daily Logs using each workplace's saved schedule: weekly cut-off day, a configured 14-day cycle, semi-monthly (1–15 and 16–month-end), or calendar month. When you record a payment, the received date is set to today and the period dates are saved automatically. Partial payments continue to use the same generated period.
            </p>
          </div>
        </div>
      </Card>

      {recordingPeriod && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 p-2 sm:items-center sm:p-4"
          onMouseDown={(event) => !saving && event.target === event.currentTarget && setRecordingPeriod(null)}
        >
          <Card className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Record payment</h2>
                <p className="mt-1 text-sm text-muted">The period is generated from the workplace schedule.</p>
              </div>
              <button type="button" aria-label="Close payment form" onClick={() => !saving && setRecordingPeriod(null)} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-soft">×</button>
            </div>

            <div className="mt-4 rounded-xl border border-line bg-soft/60 p-3">
              <p className="font-semibold">{recordingPeriod.workplace}</p>
              <p className="mt-1 text-xs text-muted">{displayDate(recordingPeriod.start)} – {displayDate(recordingPeriod.end)}</p><p className="mt-1 text-xs text-muted">Expected payday: {displayDate(recordingPeriod.dueDate)}</p>
              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div><p className="text-xs text-muted">Expected</p><p className="mt-1 font-semibold">{formatMoney(recordingPeriod.expected, recordingPeriod.currency)}</p></div>
                <div><p className="text-xs text-muted">Already received</p><p className="mt-1 font-semibold">{formatMoney(recordingPeriod.received, recordingPeriod.currency)}</p></div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3">
                <span className="text-sm text-muted">Remaining balance</span>
                <strong className="text-lg text-amber-600">{formatMoney(recordingPeriod.balance, recordingPeriod.currency)}</strong>
              </div>
            </div>

            <label className="mt-4 block text-sm font-semibold">
              Amount received
              <Input
                autoFocus
                type="number"
                min="0.01"
                max={recordingPeriod.balance.toFixed(2)}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                placeholder="Enter amount"
                className="mt-2"
              />
              <span className="mt-1 block text-xs font-normal text-muted">Currency: {recordingPeriod.currency} · Date received is automatically set to today.</span>
            </label>

            {Number(amount) > recordingPeriod.balance + 0.005 && (
              <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                This amount is higher than the remaining balance.
              </p>
            )}
            {saveError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{saveError}</p>}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="ghost" onClick={() => setRecordingPeriod(null)} disabled={saving}>Cancel</Button>
              <Button onClick={savePayment} disabled={saving || !amount.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || Number(amount) > recordingPeriod.balance + 0.005}>
                {saving ? "Saving..." : "Save payment"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
