import {
  FileSpreadsheet,
  FileText,
  GraduationCap,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button, Card, Input, PageHeader, Select } from "../components/ui";
import { supabase } from "../lib/supabase";
import { downloadText } from "../lib/utils";

type Workplace = {
  id: string;
  name: string;
  currency: string;
  archived: boolean;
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
  amount: number;
  currency: string;
  payment_date: string;
};

type PenaltyReport = {
  workplace_id: string;
  penalty_date: string;
  amount: number;
  currency: string;
  status: "confirmed" | "disputed" | "reversed";
};

type ReportRow = {
  month: string;
  workplace: string;
  currency: string;
  classes: number;
  earned: number;
  deductions: number;
  received: number;
};

function formatMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).format(value);
  } catch {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(value);
  }
}

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthKey(value: string) {
  return value.slice(0, 7);
}

function monthLabel(value: string) {
  const [year, month] = value.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: "short",
    year: "numeric",
  });
}

function addDays(value: string, amount: number) {
  const date = new Date(`${value}T00:00:00`);
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}

function periodKey(value: string, range: string) {
  if (range === "daily") return value;
  const date = new Date(`${value}T00:00:00`);
  if (range === "weekly") {
    const day = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - day);
    return dateKey(date);
  }
  if (range === "yearly") return value.slice(0, 4);
  return monthKey(value);
}

function periodLabel(value: string, range: string) {
  if (range === "daily") return new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  if (range === "weekly") return `Week of ${new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  if (range === "yearly") return value;
  return monthLabel(value);
}

function csvCell(value: string | number) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export function ReportsPage() {
  const today = dateKey(new Date());
  const [workplaces, setWorkplaces] = useState<Workplace[]>([]);
  const [logs, setLogs] = useState<DailyLog[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [penalties, setPenalties] = useState<PenaltyReport[]>([]);
  const [range, setRange] = useState("daily");
  const [workplaceFilter, setWorkplaceFilter] = useState("all");
  const [customStart, setCustomStart] = useState(() => dateKey(new Date(new Date().getFullYear(), new Date().getMonth() - 5, 1)));
  const [customEnd, setCustomEnd] = useState(today);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [dailyPage, setDailyPage] = useState(1);
  const dailyPageSize = 8;

  useEffect(() => {
    let active = true;

    async function loadReportData() {
      setLoading(true);
      setPageError("");

      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) {
          throw new Error("Please sign in to view your reports.");
        }

        const [workplaceResult, logResult, paymentResult, penaltyResult] = await Promise.all([
          supabase
            .from("workplaces")
            .select("id, name, currency, archived")
            .eq("user_id", userData.user.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("daily_logs")
            .select("id, workplace_id, workplace, log_date, classes, rate_per_class, income")
            .eq("user_id", userData.user.id)
            .order("log_date", { ascending: true }),
          supabase
            .from("payments")
            .select("id, workplace_id, workplace_name, amount, currency, payment_date")
            .eq("user_id", userData.user.id)
            .order("payment_date", { ascending: true }),
          supabase
            .from("workplace_penalties")
            .select("workplace_id, penalty_date, amount, currency, status")
            .eq("user_id", userData.user.id),
        ]);

        if (workplaceResult.error) throw new Error(workplaceResult.error.message);
        if (logResult.error) throw new Error(logResult.error.message);
        if (paymentResult.error) throw new Error(paymentResult.error.message);
        if (penaltyResult.error) throw new Error(penaltyResult.error.message);

        if (active) {
          setWorkplaces((workplaceResult.data ?? []) as Workplace[]);
          setLogs((logResult.data ?? []) as DailyLog[]);
          setPayments((paymentResult.data ?? []) as Payment[]);
          setPenalties((penaltyResult.data ?? []) as PenaltyReport[]);
        }
      } catch (error) {
        if (active) {
          setPageError(error instanceof Error ? error.message : "We could not load your report data.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadReportData();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const selectedRange = useMemo(() => {
    if (range === "custom") return { start: customStart, end: customEnd };
    if (range === "daily") return { start: addDays(today, -29), end: today };
    if (range === "weekly") return { start: addDays(today, -83), end: today };
    if (range === "yearly") return { start: `${new Date().getFullYear() - 4}-01-01`, end: today };
    return { start: dateKey(new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1)), end: today };
  }, [range, customStart, customEnd, today]);

  const workplaceById = useMemo(
    () => new Map(workplaces.map((workplace) => [workplace.id, workplace])),
    [workplaces],
  );

  function getLogWorkplace(log: DailyLog) {
    return log.workplace_id
      ? workplaceById.get(log.workplace_id)
      : workplaces.find((workplace) => workplace.name === log.workplace);
  }

  function matchesWorkplace(workplaceId: string | null, workplaceName: string) {
    if (workplaceFilter === "all") return true;
    const selectedWorkplace = workplaceById.get(workplaceFilter);
    if (!selectedWorkplace) return false;
    return workplaceId
      ? workplaceId === selectedWorkplace.id
      : workplaceName === selectedWorkplace.name;
  }

  const filteredLogs = useMemo(() => logs.filter((log) =>
    log.log_date >= selectedRange.start &&
    log.log_date <= selectedRange.end &&
    matchesWorkplace(log.workplace_id, log.workplace)
  ), [logs, selectedRange, workplaceFilter, workplaceById]);

  const filteredPayments = useMemo(() => payments.filter((payment) =>
    payment.payment_date >= selectedRange.start &&
    payment.payment_date <= selectedRange.end &&
    matchesWorkplace(payment.workplace_id, payment.workplace_name)
  ), [payments, selectedRange, workplaceFilter, workplaceById]);

  const filteredPenalties = useMemo(() => penalties.filter((penalty) =>
    penalty.status === "confirmed" &&
    penalty.penalty_date >= selectedRange.start &&
    penalty.penalty_date <= selectedRange.end &&
    (workplaceFilter === "all" || penalty.workplace_id === workplaceFilter)
  ), [penalties, selectedRange, workplaceFilter]);
  useEffect(() => {
    setDailyPage(1);
  }, [range, workplaceFilter, customStart, customEnd]);

  const dailyIncomeRows = useMemo(() => {
    const rows = new Map<string, { date: string; workplace: string; currency: string; classes: number; earned: number }>();
    for (const log of filteredLogs) {
      const workplace = getLogWorkplace(log);
      const name = workplace?.name ?? log.workplace ?? "Unknown workplace";
      const currency = workplace?.currency ?? "USD";
      const key = log.log_date + "|" + name + "|" + currency;
      const row = rows.get(key) ?? { date: log.log_date, workplace: name, currency, classes: 0, earned: 0 };
      row.classes += Number(log.classes ?? 0);
      row.earned += Number(log.income ?? 0);
      rows.set(key, row);
    }
    return Array.from(rows.values()).sort((a, b) => b.date.localeCompare(a.date) || a.workplace.localeCompare(b.workplace));
  }, [filteredLogs, workplaceById, workplaces]);

  const dailyPageCount = Math.max(1, Math.ceil(dailyIncomeRows.length / dailyPageSize));
  const safeDailyPage = Math.min(dailyPage, dailyPageCount);
  const paginatedDailyIncomeRows = dailyIncomeRows.slice((safeDailyPage - 1) * dailyPageSize, safeDailyPage * dailyPageSize);
  const dailyRowsStart = dailyIncomeRows.length === 0 ? 0 : (safeDailyPage - 1) * dailyPageSize + 1;
  const dailyRowsEnd = Math.min(safeDailyPage * dailyPageSize, dailyIncomeRows.length);

  const months = useMemo(() => {
    if (!selectedRange.start || !selectedRange.end || selectedRange.end < selectedRange.start) return [];
    const result: string[] = [];
    if (range === "daily") {
      for (let cursor = selectedRange.start; cursor <= selectedRange.end && result.length < 60; cursor = addDays(cursor, 1)) result.push(cursor);
    } else if (range === "weekly") {
      let cursor = periodKey(selectedRange.start, "weekly");
      while (cursor <= selectedRange.end && result.length < 60) { result.push(cursor); cursor = addDays(cursor, 7); }
    } else if (range === "yearly") {
      for (let year = Number(selectedRange.start.slice(0, 4)); year <= Number(selectedRange.end.slice(0, 4)) && result.length < 30; year += 1) result.push(String(year));
    } else {
      const [startYear, startMonth] = selectedRange.start.split("-").map(Number);
      const [endYear, endMonth] = selectedRange.end.split("-").map(Number);
      const cursor = new Date(startYear, startMonth - 1, 1);
      const last = new Date(endYear, endMonth - 1, 1);
      while (cursor <= last && result.length < 120) { result.push(monthKey(dateKey(cursor))); cursor.setMonth(cursor.getMonth() + 1); }
    }
    return result;
  }, [selectedRange, range]);

  const reportByCurrency = useMemo(() => {
    const currencies = new Map<string, {
      earned: number;
      deductions: number;
      received: number;
      classes: number;
      monthly: Array<{ month: string; earned: number; deductions: number; received: number }>;
    }>();

    const ensureCurrency = (currency: string) => {
      if (!currencies.has(currency)) {
        currencies.set(currency, {
          earned: 0,
          deductions: 0,
          received: 0,
          classes: 0,
          monthly: months.map((month) => ({ month, earned: 0, deductions: 0, received: 0 })),
        });
      }
      return currencies.get(currency)!;
    };

    for (const log of filteredLogs) {
      const currency = getLogWorkplace(log)?.currency ?? "USD";
      const summary = ensureCurrency(currency);
      const income = Number(log.income ?? 0);
      summary.earned += income;
      summary.classes += Number(log.classes ?? 0);
      const month = summary.monthly.find((item) => item.month === periodKey(log.log_date, range));
      if (month) month.earned += income;
    }

    for (const penalty of filteredPenalties) {
      const summary = ensureCurrency(penalty.currency || workplaceById.get(penalty.workplace_id)?.currency || "USD");
      const amount = Number(penalty.amount ?? 0);
      summary.deductions += amount;
      const month = summary.monthly.find((item) => item.month === periodKey(penalty.penalty_date, range));
      if (month) month.deductions += amount;
    }

    for (const payment of filteredPayments) {
      const currency = payment.currency || workplaceById.get(payment.workplace_id ?? "")?.currency || "USD";
      const summary = ensureCurrency(currency);
      const amount = Number(payment.amount ?? 0);
      summary.received += amount;
      const month = summary.monthly.find((item) => item.month === periodKey(payment.payment_date, range));
      if (month) month.received += amount;
    }

    return Array.from(currencies.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, summary]) => ({
        currency,
        ...summary,
        netExpected: Math.max(summary.earned - summary.deductions, 0),
        averagePerClass: summary.classes > 0 ? summary.earned / summary.classes : 0,
        averageMonthly: months.length > 0 ? summary.earned / months.length : 0,
        highestMonth: summary.monthly.reduce(
          (best, item) => item.earned > best.earned ? item : best,
          { month: "", earned: 0, deductions: 0, received: 0 },
        ),
      }));
  }, [filteredLogs, filteredPayments, filteredPenalties, months, workplaceById, workplaces, range]);

  const workplaceRows = useMemo(() => {
    const rows = new Map<string, {
      workplace: string;
      currency: string;
      classes: number;
      earned: number;
    }>();

    for (const log of filteredLogs) {
      const workplace = getLogWorkplace(log);
      const name = workplace?.name ?? log.workplace ?? "Unknown workplace";
      const currency = workplace?.currency ?? "USD";
      const key = `${workplace?.id ?? name}|${currency}`;
      const row = rows.get(key) ?? { workplace: name, currency, classes: 0, earned: 0 };
      row.classes += Number(log.classes ?? 0);
      row.earned += Number(log.income ?? 0);
      rows.set(key, row);
    }

    const totalsByCurrency = new Map<string, number>();
    for (const row of rows.values()) {
      totalsByCurrency.set(row.currency, (totalsByCurrency.get(row.currency) ?? 0) + row.earned);
    }

    return Array.from(rows.values())
      .map((row) => ({
        ...row,
        averageRate: row.classes > 0 ? row.earned / row.classes : 0,
        share: (totalsByCurrency.get(row.currency) ?? 0) > 0
          ? (row.earned / (totalsByCurrency.get(row.currency) ?? 1)) * 100
          : 0,
      }))
      .sort((a, b) => b.earned - a.earned);
  }, [filteredLogs, workplaceById, workplaces]);

  const workplaceIncomeGroups = useMemo(() => {
    const groups = new Map<string, Array<{ workplace: string; earned: number }>>();
    for (const row of workplaceRows) {
      const rows = groups.get(row.currency) ?? [];
      rows.push({ workplace: row.workplace, earned: row.earned });
      groups.set(row.currency, rows);
    }
    return Array.from(groups.entries())
      .map(([currency, data]) => ({
        currency,
        data: data.sort((a, b) => b.earned - a.earned),
      }))
      .sort((a, b) => a.currency.localeCompare(b.currency));
  }, [workplaceRows]);

  const csvRows = useMemo(() => {
    const rows = new Map<string, ReportRow>();
    const ensureRow = (month: string, workplace: string, currency: string) => {
      const key = `${month}|${workplace}|${currency}`;
      if (!rows.has(key)) {
        rows.set(key, { month, workplace, currency, classes: 0, earned: 0, deductions: 0, received: 0 });
      }
      return rows.get(key)!;
    };

    for (const log of filteredLogs) {
      const workplace = getLogWorkplace(log);
      const row = ensureRow(monthKey(log.log_date), workplace?.name ?? log.workplace ?? "Unknown workplace", workplace?.currency ?? "USD");
      row.classes += Number(log.classes ?? 0);
      row.earned += Number(log.income ?? 0);
    }
    for (const penalty of filteredPenalties) {
      const workplace = workplaceById.get(penalty.workplace_id);
      const row = ensureRow(monthKey(penalty.penalty_date), workplace?.name ?? "Unknown workplace", penalty.currency || workplace?.currency || "USD");
      row.deductions += Number(penalty.amount ?? 0);
    }
    for (const payment of filteredPayments) {
      const workplace = workplaceById.get(payment.workplace_id ?? "");
      const row = ensureRow(monthKey(payment.payment_date), workplace?.name ?? payment.workplace_name, payment.currency || workplace?.currency || "USD");
      row.received += Number(payment.amount ?? 0);
    }
    return Array.from(rows.values()).sort((a, b) =>
      a.month.localeCompare(b.month) || a.workplace.localeCompare(b.workplace)
    );
  }, [filteredLogs, filteredPayments, filteredPenalties, workplaceById, workplaces]);

  function exportCsv() {
    const content = [
      ["Month", "Workplace", "Currency", "Classes", "Gross earned", "Penalty deductions", "Net expected", "Payments received"].map(csvCell).join(","),
      ...csvRows.map((row) => [
        row.month,
        row.workplace,
        row.currency,
        row.classes,
        row.earned.toFixed(2),
        row.deductions.toFixed(2),
        Math.max(row.earned - row.deductions, 0).toFixed(2),
        row.received.toFixed(2),
      ].map(csvCell).join(",")),
    ].join("\n");
    downloadText("earned-income-report.csv", content);
  }

  const invalidCustomRange = range === "custom" &&
    (!customStart || !customEnd || customEnd < customStart);

  if (loading) {
    return <div className="p-6 text-sm text-muted">Loading your reports...</div>;
  }

  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Earnings reports"
        description="Explore gross class income, confirmed penalty deductions, net expected earnings, and payments received."
        action={
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="secondary" onClick={exportCsv} disabled={csvRows.length === 0 || invalidCustomRange}>
              <FileSpreadsheet size={16} /> CSV
            </Button>
            <Button onClick={() => window.print()}>
              <FileText size={16} /> PDF
            </Button>
          </div>
        }
      />

      {pageError && (
        <Card className="mb-5 border-red-200 p-4 dark:border-red-900">
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">{pageError}</p>
          <Button className="mt-3" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
            <RefreshCw size={14} /> Try again
          </Button>
        </Card>
      )}

      <Card className="mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-semibold">
            Date range
            <Select value={range} onChange={(event) => setRange(event.target.value)} className="mt-2 w-full">
              <option value="daily">Daily · last 30 days</option>
              <option value="weekly">Weekly · last 12 weeks</option>
              <option value="monthly">Monthly · last 12 months</option>
              <option value="yearly">Yearly · last 5 years</option>
              <option value="custom">Custom range</option>
            </Select>
          </label>
          <label className="text-sm font-semibold">
            Workplace
            <Select value={workplaceFilter} onChange={(event) => setWorkplaceFilter(event.target.value)} className="mt-2 w-full">
              <option value="all">All workplaces</option>
              {workplaces.map((workplace) => (
                <option key={workplace.id} value={workplace.id}>
                  {workplace.name}{workplace.archived ? " (archived)" : ""}
                </option>
              ))}
            </Select>
          </label>
          {range === "custom" && (
            <>
              <label className="text-sm font-semibold">
                Start date
                <Input type="date" value={customStart} max={customEnd || undefined} onChange={(event) => setCustomStart(event.target.value)} className="mt-2" />
              </label>
              <label className="text-sm font-semibold">
                End date
                <Input type="date" value={customEnd} min={customStart || undefined} onChange={(event) => setCustomEnd(event.target.value)} className="mt-2" />
              </label>
            </>
          )}
        </div>
        {invalidCustomRange && (
          <p role="alert" className="mt-3 text-sm text-red-600">Choose a valid date range. The end date must be on or after the start date.</p>
        )}
        {!invalidCustomRange && (
          <p className="mt-3 text-xs text-muted">
            Showing {selectedRange.start} to {selectedRange.end}. Payments are counted by the date you recorded receiving them.
          </p>
        )}
      </Card>

      {filteredLogs.length === 0 && filteredPayments.length === 0 && filteredPenalties.length === 0 ? (
        <Card className="p-8 text-center">
          <TrendingUp className="mx-auto text-muted" size={30} />
          <h2 className="mt-3 font-bold">No report data for this period</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Add class entries in Daily Logs or record received payments in Payments. You can also widen the date range or choose another workplace.
          </p>
        </Card>
      ) : (
        <>
          <section className="mb-5 grid gap-4 sm:grid-cols-2">
            {reportByCurrency.map((summary) => (
              <Card key={summary.currency} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm text-muted">Total earned · {summary.currency}</p>
                    <p className="mt-2 text-2xl font-bold">{formatMoney(summary.earned, summary.currency)}</p>
                  </div>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand-dark">
                    <TrendingUp size={19} />
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
                  <div>
                    <p className="text-xs text-muted">Penalty deductions</p>
                    <p className="mt-1 font-bold">{formatMoney(summary.deductions, summary.currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Net expected</p>
                    <p className="mt-1 font-bold">{formatMoney(summary.netExpected, summary.currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Payments received</p>
                    <p className="mt-1 font-bold">{formatMoney(summary.received, summary.currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Average per class</p>
                    <p className="mt-1 font-bold">{formatMoney(summary.averagePerClass, summary.currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Average per selected period</p>
                    <p className="mt-1 font-bold">{formatMoney(summary.averageMonthly, summary.currency)}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted">Classes taught</p>
                    <p className="mt-1 font-bold">{summary.classes.toLocaleString()}</p>
                  </div>
                </div>
                <div className="mt-3 rounded-xl bg-soft p-3">
                  <p className="text-xs text-muted">Highest earning period</p>
                  <p className="mt-1 font-semibold">
                    {summary.highestMonth.month
                      ? `${periodLabel(summary.highestMonth.month, range)} · ${formatMoney(summary.highestMonth.earned, summary.currency)}`
                      : "No class income recorded"}
                  </p>
                </div>
              </Card>
            ))}
          </section>

          {reportByCurrency.map((summary) => (
            <div key={summary.currency} className="contents">
            <Card className="mb-5 p-5">
              <div>
                <h2 className="font-bold">{range === "daily" ? "Daily" : range === "weekly" ? "Weekly" : range === "yearly" ? "Yearly" : "Monthly"} income · {summary.currency}</h2>
                <p className="text-xs text-muted">{range === "daily" || range === "weekly" ? "Earned income from Daily Logs in each selected period" : "Daily Log income compared with payments received in each selected period"}</p>
              </div>
              <div className="mt-5 h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.monthly} barGap={4}>
                    <CartesianGrid vertical={false} stroke="var(--line)" />
                    <XAxis
                      dataKey="month"
                      interval={range === "daily" ? 4 : 0}
                      tickFormatter={(value) => periodLabel(String(value), range)}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      tickFormatter={(value) => Number(value).toLocaleString()}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--surface)",
                        border: "1px solid var(--line)",
                        borderRadius: "12px",
                        color: "var(--ink)",
                      }}
                      labelStyle={{ color: "var(--ink)" }}
                      itemStyle={{ color: "var(--ink)" }}
                      labelFormatter={(value) => periodLabel(String(value), range)}
                      formatter={(value) => formatMoney(Number(value), summary.currency)}
                    />
                    <Legend wrapperStyle={{ color: "var(--muted)" }} />
                    <Bar dataKey="earned" name="Earned" fill="#76BE3F" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="deductions" name="Penalty deductions" fill="#D97757" radius={[5, 5, 0, 0]} maxBarSize={28} />
                    {range !== "daily" && range !== "weekly" && <Bar dataKey="received" name="Received" fill="#2F7D6D" radius={[5, 5, 0, 0]} maxBarSize={28} />}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            {range === "daily" && (
              <Card className="mb-5 overflow-hidden">
                <div className="border-b border-line p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-bold">Daily income breakdown · {summary.currency}</h2>
                      <p className="mt-1 text-xs text-muted">Browse your saved class entries in smaller, easy-to-read pages</p>
                    </div>
                    <span className="self-start rounded-full bg-soft px-3 py-1.5 text-xs font-medium text-muted sm:self-auto">
                      {dailyIncomeRows.filter((row) => row.currency === summary.currency).length} entries
                    </span>
                  </div>
                </div>
                {dailyIncomeRows.filter((row) => row.currency === summary.currency).length === 0 ? (
                  <div className="p-6 text-center">
                    <p className="text-sm font-semibold">No daily entries yet</p>
                    <p className="mt-1 text-xs text-muted">Class income for this currency will appear here when you add Daily Logs.</p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 border-b border-line bg-soft/40 p-4 sm:grid-cols-3">
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Showing entries</p>
                        <p className="mt-1 text-lg font-bold tabular-nums">{dailyRowsStart}–{dailyRowsEnd}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Page total</p>
                        <p className="mt-1 text-lg font-bold tabular-nums">{formatMoney(paginatedDailyIncomeRows.filter((row) => row.currency === summary.currency).reduce((total, row) => total + row.earned, 0), summary.currency)}</p>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <p className="text-[11px] font-medium uppercase tracking-wide text-muted">Current page</p>
                        <p className="mt-1 text-lg font-bold tabular-nums">{safeDailyPage} <span className="text-sm font-medium text-muted">of {dailyPageCount}</span></p>
                      </div>
                    </div>
                    <div className="hidden overflow-x-auto sm:block">
                      <table className="w-full min-w-[560px] text-left text-sm">
                        <thead className="bg-soft/60 text-[11px] uppercase tracking-wide text-muted">
                          <tr>
                            <th className="px-5 py-3 font-semibold">Date</th>
                            <th className="px-4 py-3 font-semibold">Workplace</th>
                            <th className="px-4 py-3 text-center font-semibold">Classes</th>
                            <th className="px-5 py-3 text-right font-semibold">Earned</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {paginatedDailyIncomeRows.filter((row) => row.currency === summary.currency).map((row) => (
                            <tr key={row.date + row.workplace} className="transition-colors hover:bg-soft/40">
                              <td className="whitespace-nowrap px-5 py-3.5 font-medium">{new Date(row.date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</td>
                              <td className="px-4 py-3.5">{row.workplace}</td>
                              <td className="px-4 py-3.5 text-center tabular-nums">{row.classes.toLocaleString()}</td>
                              <td className="whitespace-nowrap px-5 py-3.5 text-right font-bold tabular-nums">{formatMoney(row.earned, row.currency)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="space-y-3 p-3 sm:hidden">
                      {paginatedDailyIncomeRows.filter((row) => row.currency === summary.currency).map((row) => (
                        <div key={row.date + row.workplace} className="rounded-xl border border-line bg-surface p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-muted">{new Date(row.date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</p>
                              <p className="mt-1 truncate text-sm font-semibold">{row.workplace}</p>
                            </div>
                            <p className="shrink-0 text-sm font-bold tabular-nums">{formatMoney(row.earned, row.currency)}</p>
                          </div>
                          <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-xs text-muted">
                            <span>Classes taught</span>
                            <span className="font-semibold tabular-nums text-ink">{row.classes.toLocaleString()}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-xs text-muted">Showing <span className="font-semibold text-ink">{dailyRowsStart}–{dailyRowsEnd}</span> of {dailyIncomeRows.length} entries</p>
                      <div className="flex items-center gap-2">
                        <Button className="min-h-9 px-3 text-xs" variant="secondary" disabled={safeDailyPage <= 1} onClick={() => setDailyPage((page) => Math.max(1, page - 1))}>Previous</Button>
                        <span className="min-w-[76px] text-center text-xs font-medium tabular-nums text-muted">{safeDailyPage} / {dailyPageCount}</span>
                        <Button className="min-h-9 px-3 text-xs" variant="secondary" disabled={safeDailyPage >= dailyPageCount} onClick={() => setDailyPage((page) => Math.min(dailyPageCount, page + 1))}>Next</Button>
                      </div>
                    </div>
                  </>
                )}
              </Card>
            )}
            </div>
          ))}

          {workplaceIncomeGroups.map((group) => (
            <Card key={group.currency} className="mb-5 p-5">
              <div>
                <h2 className="font-bold">Income by workplace · {group.currency}</h2>
                <p className="text-xs text-muted">Share of recorded class income by workplace for the selected filters</p>
              </div>
              <div className="mt-4 grid min-w-0 gap-6 lg:grid-cols-[minmax(280px,0.9fr)_minmax(0,1.1fr)] lg:items-center">
                <div className="h-72 min-w-0 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={group.data}
                        dataKey="earned"
                        nameKey="workplace"
                        cx="50%"
                        cy="50%"
                        innerRadius="58%"
                        outerRadius="78%"
                        paddingAngle={3}
                        stroke="var(--surface)"
                        strokeWidth={3}
                      >
                        {group.data.map((entry, index) => (
                          <Cell key={entry.workplace} fill={["#76BE3F", "#2F7D6D", "#4F83CC", "#D69E36", "#9B72CF", "#D97777"][index % 6]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: "var(--surface)", border: "1px solid var(--line)", borderRadius: "12px", color: "var(--ink)" }}
                        labelStyle={{ color: "var(--ink)" }}
                        formatter={(value) => formatMoney(Number(value), group.currency)}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="min-w-0 space-y-3 rounded-xl bg-soft/50 p-4">
                  {group.data.map((entry, index) => {
                    const total = group.data.reduce((sum, item) => sum + item.earned, 0);
                    const share = total > 0 ? (entry.earned / total) * 100 : 0;
                    return (
                      <div key={entry.workplace} className="flex min-w-0 items-center gap-3 border-b border-line/70 pb-3 last:border-0 last:pb-0">
                        <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: ["#76BE3F", "#2F7D6D", "#4F83CC", "#D69E36", "#9B72CF", "#D97777"][index % 6] }} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold">{entry.workplace}</p>
                          <p className="text-xs text-muted">{share.toFixed(1)}% of this currency's income</p>
                        </div>
                        <p className="shrink-0 text-sm font-bold">{formatMoney(entry.earned, group.currency)}</p>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
          ))}

          <Card className="mb-5 overflow-hidden">
            <div className="border-b border-line p-5">
              <h2 className="font-bold">Per-workplace performance</h2>
              <p className="text-xs text-muted">Class totals and earnings use the historical rate saved with each Daily Log. Share is calculated only against workplaces using the same currency.</p>
            </div>
            {workplaceRows.length === 0 ? (
              <p className="p-6 text-sm text-muted">No class income was recorded for the selected filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead className="bg-soft text-xs uppercase text-muted">
                    <tr>
                      <th className="px-5 py-3">Workplace</th>
                      <th className="px-4 py-3">Classes</th>
                      <th className="px-4 py-3">Avg. rate</th>
                      <th className="px-4 py-3">Earned</th>
                      <th className="px-4 py-3">Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {workplaceRows.map((row) => (
                      <tr key={row.workplace + row.currency}>
                        <td className="px-5 py-4">
                          <p className="font-semibold">{row.workplace}</p>
                          <p className="text-xs text-muted">{row.currency}</p>
                        </td>
                        <td className="px-4 py-4">{row.classes.toLocaleString()}</td>
                        <td className="px-4 py-4">{formatMoney(row.averageRate, row.currency)}</td>
                        <td className="px-4 py-4 font-bold">{formatMoney(row.earned, row.currency)}</td>
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-20 overflow-hidden rounded-full bg-soft">
                              <div className="h-full rounded-full bg-brand" style={{ width: `${row.share}%` }} />
                            </div>
                            <span className="text-xs text-muted">{row.share.toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-line p-5">
              <h2 className="font-bold">Report notes</h2>
              <p className="mt-1 text-xs text-muted">How to interpret the numbers in this report</p>
            </div>
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div className="flex gap-3">
                <GraduationCap size={19} className="mt-0.5 shrink-0 text-brand" />
                <div>
                  <p className="text-sm font-semibold">Earned income</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">Based on saved Daily Logs and their historical class rates. Editing a workplace's current rate does not rewrite older entries.</p>
                </div>
              </div>
              <div className="flex gap-3">
                <Wallet size={19} className="mt-0.5 shrink-0 text-brand" />
                <div>
                  <p className="text-sm font-semibold">Payments received</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">Based on payment records and the actual payment date. A payment may relate to classes from an earlier pay period, so monthly received totals may differ from monthly earned totals.</p>
                </div>
              </div>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
