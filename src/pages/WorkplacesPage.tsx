
import {
  Archive,
  CalendarClock,
  ChevronRight,
  Coins,
  Pencil,
  Plus,
  RotateCcw,
  CircleHelp,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, Input, PageHeader, Select } from "../components/ui";
import { money } from "../lib/utils";
import { supabase } from "../lib/supabase";

type Workplace = {
  id: string;
  user_id: string;
  name: string;
  short_name: string;
  color: string;
  currency: string;
  rate: number;
  rate_effective: string;
  schedule: string;
  payday: string;
  cutoff_rule: string;
  archived: boolean;
  cutoff_day_of_week: number | null;
  pay_cycle_anchor_date: string | null;
  payday_type: "day_of_week" | "day_of_month" | "days_after_cutoff" | "no_fixed_date";
  payday_day_of_week: number | null;
  payday_day_of_month: number | null;
  payday_offset_days: number | null;
  payment_notes: string | null;
  penalty_max_per_period: number | null;
};

type PenaltyRuleForm = {
  id?: string;
  name: string;
  calculation_type: "fixed" | "per_class" | "percentage";
  amount: number;
};

type WorkplaceFormValues = {
  name: string;
  currency: string;
  rate: number;
  rate_effective: string;
  schedule: string;
  payday: string;
  cutoff_rule: string;
  cutoff_day_of_week: number | null;
  pay_cycle_anchor_date: string | null;
  payday_type: "day_of_week" | "day_of_month" | "days_after_cutoff" | "no_fixed_date";
  payday_day_of_week: number | null;
  payday_day_of_month: number | null;
  payday_offset_days: number | null;
  payment_notes: string | null;
  penalty_rules: PenaltyRuleForm[];
  penalty_max_per_period: number | null;
};

function getLocalDateString() {
  const now = new Date();
  return now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
}

const today = getLocalDateString();

function formatRate(rate: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(rate);
}

export function WorkplacesPage() {
  const [items, setItems] = useState<Workplace[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [editing, setEditing] = useState<Workplace | "new" | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [savingArchive, setSavingArchive] = useState<string | null>(null);

  // Load the signed-in user's workplaces from Supabase.
  async function loadWorkplaces() {
    setLoading(true);
    setPageError("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        setItems([]);
        setPageError("Please sign in to view your workplaces.");
        return;
      }

      const { data, error } = await supabase
        .from("workplaces")
        .select("*")
        .eq("user_id", userData.user.id)
        .order("created_at", { ascending: true });
      if (error) {
        setPageError(error.message);
        return;
      }
      setItems((data ?? []) as Workplace[]);
    } catch {
      setPageError("We could not connect to the database. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadWorkplaces();
  }, []);

  // Add a new workplace or update an existing one.
  async function saveWorkplace(
    values: WorkplaceFormValues,
    existingItem?: Workplace,
  ): Promise<string | null> {
    setPageError("");

    const { data: userData, error: userError } =
      await supabase.auth.getUser();

    if (userError || !userData.user) {
      return "You must be logged in to save a workplace.";
    }

    const words = values.name.trim().split(/\s+/);
    const shortName =
      words.length > 1
        ? words.map((word) => word[0]).join("").slice(0, 2).toUpperCase()
        : values.name.trim().slice(0, 2).toUpperCase();

    const workplaceData = {
      name: values.name.trim(),
      short_name: shortName,
      color: existingItem?.color ?? "#5B8DEF",
      currency: values.currency,
      rate: values.rate,
      rate_effective: values.rate_effective,
      schedule: values.schedule,
      payday: values.payday,
      cutoff_rule: values.cutoff_rule,
      cutoff_day_of_week: values.cutoff_day_of_week,
      pay_cycle_anchor_date: values.pay_cycle_anchor_date,
      payday_type: values.payday_type,
      payday_day_of_week: values.payday_day_of_week,
      payday_day_of_month: values.payday_day_of_month,
      payday_offset_days: values.payday_offset_days,
      payment_notes: values.payment_notes,
      penalty_max_per_period: values.penalty_max_per_period,
    };

    let savedWorkplace: Workplace;
    if (existingItem) {
      const { data, error } = await supabase
        .from("workplaces")
        .update(workplaceData)
        .eq("id", existingItem.id)
        .eq("user_id", userData.user.id)
        .select()
        .single();

      if (error) return error.message;
      savedWorkplace = data as Workplace;
      setItems((previous) =>
        previous.map((item) => (item.id === existingItem.id ? savedWorkplace : item)),
      );
    } else {
      const { data, error } = await supabase
        .from("workplaces")
        .insert({
          ...workplaceData,
          user_id: userData.user.id,
        })
        .select()
        .single();

      if (error) return error.message;
      savedWorkplace = data as Workplace;
      setItems((previous) => [...previous, savedWorkplace]);
    }

    let savedRuleIds: string[] = [];
    if (values.penalty_rules.length > 0) {
      const rulesToSave = values.penalty_rules.map((rule) => ({
        ...(rule.id ? { id: rule.id } : {}),
        user_id: userData.user.id,
        workplace_id: savedWorkplace.id,
        name: rule.name.trim(),
        calculation_type: rule.calculation_type,
        amount: rule.amount,
        is_active: true,
      }));
      const { data: savedRules, error: rulesError } = await supabase
        .from("workplace_penalty_rules")
        .upsert(rulesToSave, { onConflict: "id" })
        .select("id");
      if (rulesError) return rulesError.message;
      savedRuleIds = (savedRules ?? []).map((rule) => rule.id);
    }

    let deactivateQuery = supabase
      .from("workplace_penalty_rules")
      .update({ is_active: false })
      .eq("user_id", userData.user.id)
      .eq("workplace_id", savedWorkplace.id);
    if (savedRuleIds.length > 0) {
      deactivateQuery = deactivateQuery.not("id", "in", "(" + savedRuleIds.join(",") + ")");
    }
    const { error: deactivateError } = await deactivateQuery;
    if (deactivateError) return deactivateError.message;

    return null;
  }

  // Archive or restore a workplace in the database.
  async function toggleArchive(item: Workplace) {
    setPageError("");
    setSavingArchive(item.id);
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setPageError("You must be logged in to change a workplace.");
      setSavingArchive(null);
      return;
    }
    const { data, error } = await supabase
      .from("workplaces")
      .update({ archived: !item.archived })
      .eq("id", item.id)
      .eq("user_id", userData.user.id)
      .select()
      .single();
    if (error) {
      setPageError(error.message);
      setSavingArchive(null);
      return;
    }
    setItems((previous) =>
      previous.map((workplace) => workplace.id === item.id ? data : workplace),
    );
    setSavingArchive(null);
  }

  const visible = items.filter((item) =>
    showArchived ? item.archived : !item.archived,
  );

  return (
    <>
      <PageHeader
        eyebrow="Setup"
        title="Workplaces & rates"
        description="Each school keeps its own rate history, currency, cutoff, and payday."
        action={
          <Button onClick={() => setEditing("new")}>
            <Plus size={16} /> Add workplace
          </Button>
        }
      />

      {pageError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          <span>{pageError}</span>
          <Button variant="secondary" className="min-h-8 px-3 text-xs" onClick={loadWorkplaces} disabled={loading}>
            Try again
          </Button>
        </div>
      )}

      <div className="mb-5 flex items-center justify-between">
        <p className="text-sm text-muted">
          {visible.length} {showArchived ? "archived" : "active"} workplaces
        </p>

        <button
          className="text-sm font-semibold text-brand-dark dark:text-brand"
          onClick={() => setShowArchived(!showArchived)}
        >
          {showArchived ? "Show active" : "View archived"}
        </button>
      </div>

      {loading ? (
        <Card className="p-6 text-sm text-muted">
          Loading workplaces...
        </Card>
      ) : visible.length === 0 ? (
        <Card className="p-8 text-center">
          <h2 className="font-bold">No workplaces found</h2>
          <p className="mt-1 text-sm text-muted">
            {showArchived
              ? "You don't have any archived workplaces."
              : "Add your first workplace to get started."}
          </p>
          {!showArchived && (
            <Button className="mt-4" onClick={() => setEditing("new")}>
              <Plus size={16} /> Add workplace
            </Button>
          )}
        </Card>
      ) : (
        <section className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {visible.map((item) => (
            <Card key={item.id} className="p-5">
              <div className="flex items-start gap-3">
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                  style={{ background: item.color }}
                >
                  {item.short_name}
                </span>

                <div className="min-w-0 flex-1">
                  <h2 className="truncate font-bold">{item.name}</h2>
                  <p className="text-xs text-muted">
                    {item.currency} · {item.schedule}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-soft p-3">
                  <Coins size={16} className="text-brand" />
                  <p className="mt-3 text-xs text-muted">Current rate</p>
                  <p className="mt-1 font-bold">
                    {formatRate(Number(item.rate), item.currency)}
                    <span className="text-xs font-normal text-muted">
                      {" "}/ class
                    </span>
                  </p>
                </div>

                <div className="rounded-xl bg-soft p-3">
                  <CalendarClock size={16} className="text-brand" />
                  <p className="mt-3 text-xs text-muted">Payday</p>
                  <p className="mt-1 text-sm font-bold">{item.payday}</p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
                <div>
                  <p className="text-xs text-muted">Rate effective from</p>
                  <p className="text-sm font-semibold">
                    {item.rate_effective}
                  </p>
                </div>

                <Button
                  variant="ghost"
                  className="h-9 px-2"
                  onClick={() => setEditing(item)}
                >
                  <Pencil size={15} /> Edit
                </Button>
              </div>

              <button
                disabled={savingArchive === item.id}
                onClick={() => toggleArchive(item)}
                className="mt-3 flex w-full items-center justify-between rounded-lg px-2 py-2 text-xs font-semibold text-muted hover:bg-soft disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  {item.archived ? (
                    <>
                      <RotateCcw size={14} /> Restore workplace
                    </>
                  ) : (
                    <>
                      <Archive size={14} /> Archive workplace
                    </>
                  )}
                </span>

                {savingArchive === item.id ? (
                  <span>Saving...</span>
                ) : (
                  <ChevronRight size={14} />
                )}
              </button>
            </Card>
          ))}
        </section>
      )}


      {editing && (
        <WorkplaceModal
          item={editing === "new" ? undefined : editing}
          close={() => setEditing(null)}
          save={saveWorkplace}
        />
      )}
    </>
  );
}

const weekdays = [
  { label: "Monday", value: 1 },
  { label: "Tuesday", value: 2 },
  { label: "Wednesday", value: 3 },
  { label: "Thursday", value: 4 },
  { label: "Friday", value: 5 },
  { label: "Saturday", value: 6 },
  { label: "Sunday", value: 7 },
];

type PaydayType =
  | "day_of_week"
  | "day_of_month"
  | "days_after_cutoff"
  | "no_fixed_date"
  | "legacy";

function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);

  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        aria-label="More information"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
        className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full text-muted hover:bg-soft hover:text-brand"
      >
        <CircleHelp size={15} />
      </button>
      <span
        role="tooltip"
        className={`absolute left-0 top-7 z-[90] w-64 rounded-xl border border-line bg-surface p-3 text-xs font-normal leading-relaxed text-ink shadow-xl ${open ? "block" : "hidden"} group-hover:block group-focus-within:block`}
      >
        {text}
      </span>
    </span>
  );
}

function WorkplaceModal({
  item,
  close,
  save,
}: {
  item?: Workplace;
  close: () => void;
  save: (
    values: WorkplaceFormValues,
    existingItem?: Workplace,
  ) => Promise<string | null>;
}) {
  const [name, setName] = useState(item?.name ?? "");
  const [currency, setCurrency] = useState(item?.currency ?? "PHP");
  const [rate, setRate] = useState(String(item?.rate ?? 13));
  const [rateEffective, setRateEffective] = useState(
    item?.rate_effective ?? today,
  );
  const [schedule, setSchedule] = useState(item?.schedule ?? "Weekly");
  const [cutoffDay, setCutoffDay] = useState(
    String(item?.cutoff_day_of_week ?? 7),
  );
  const [cutoffRule, setCutoffRule] = useState(
    item?.cutoff_rule ?? "End of month",
  );
  const [payCycleAnchorDate, setPayCycleAnchorDate] = useState(
    item?.pay_cycle_anchor_date ?? "",
  );
  const hasLegacyPayday =
    Boolean(item?.payday) &&
    item?.payday !== "No fixed payday" &&
    item?.payday_type === "no_fixed_date" &&
    item?.payday_day_of_week == null &&
    item?.payday_day_of_month == null &&
    item?.payday_offset_days == null;

  const [paydayType, setPaydayType] = useState<PaydayType>(
    hasLegacyPayday ? "legacy" : item?.payday_type ?? "no_fixed_date",
  );
  const [paydayWeekday, setPaydayWeekday] = useState(
    String(item?.payday_day_of_week ?? 5),
  );
  const [paydayMonthDay, setPaydayMonthDay] = useState(
    String(item?.payday_day_of_month ?? 15),
  );
  const [paydayOffset, setPaydayOffset] = useState(
    String(item?.payday_offset_days ?? 7),
  );
  const [paymentNotes, setPaymentNotes] = useState(item?.payment_notes ?? "");
  const [penaltyMaxPerPeriod, setPenaltyMaxPerPeriod] = useState(item?.penalty_max_per_period ? String(item.penalty_max_per_period) : "");
  const [penaltyRules, setPenaltyRules] = useState<PenaltyRuleForm[]>([]);
  const [loadingPenaltyRules, setLoadingPenaltyRules] = useState(Boolean(item));
  const [penaltyRulesLoadFailed, setPenaltyRulesLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadPenaltyRules() {
      if (!item) {
        setLoadingPenaltyRules(false);
        return;
      }
      const { data, error: rulesError } = await supabase
        .from("workplace_penalty_rules")
        .select("id, name, calculation_type, amount")
        .eq("workplace_id", item.id)
        .eq("is_active", true)
        .order("created_at", { ascending: true });
      if (!active) return;
      if (rulesError) {
        setPenaltyRulesLoadFailed(true);
        setError("Could not load this workplace's penalty rules: " + rulesError.message);
      } else {
        setPenaltyRules((data ?? []).map((rule) => ({
          id: rule.id,
          name: rule.name,
          calculation_type: rule.calculation_type,
          amount: Number(rule.amount),
        })));
      }
      setLoadingPenaltyRules(false);
    }
    loadPenaltyRules();
    return () => { active = false; };
  }, [item?.id]);

  const isWeeklySchedule = schedule === "Weekly" || schedule === "Bi-weekly";
  const selectedCutoffDay = weekdays.find(
    (day) => day.value === Number(cutoffDay),
  )?.label ?? "Sunday";

  function getPaydayDescription() {
    if (paydayType === "legacy") {
      return item?.payday ?? "Existing payday arrangement";
    }
    if (paydayType === "day_of_week") {
      const day = weekdays.find(
        (option) => option.value === Number(paydayWeekday),
      )?.label ?? "Friday";
      return day + " after cutoff";
    }
    if (paydayType === "day_of_month") {
      return "Day " + paydayMonthDay + " of each month";
    }
    if (paydayType === "days_after_cutoff") {
      return paydayOffset + " days after cutoff";
    }
    return "No fixed payday";
  }

  function getCutoffDescription() {
    if (isWeeklySchedule) {
      return (schedule === "Weekly" ? "Every " : "Every other ") + selectedCutoffDay;
    }
    return cutoffRule;
  }

  async function handleSave() {
    if (!name.trim()) {
      setError("Please enter a workplace name.");
      return;
    }

    if (!rate.trim() || !Number.isFinite(Number(rate)) || Number(rate) < 0) {
      setError("Please enter a valid rate of zero or more.");
      return;
    }

    if (!rateEffective) {
      setError("Please select when this rate becomes effective.");
      return;
    }

    if (penaltyMaxPerPeriod.trim() && (!Number.isFinite(Number(penaltyMaxPerPeriod)) || Number(penaltyMaxPerPeriod) <= 0)) {
      setError("The maximum deduction per pay period must be greater than zero, or left blank for no cap.");
      return;
    }

    if (penaltyRules.some((rule) =>
      !rule.name.trim() ||
      !Number.isFinite(Number(rule.amount)) ||
      Number(rule.amount) <= 0 ||
      (rule.calculation_type === "percentage" && Number(rule.amount) > 100)
    )) {
      setError("Each penalty rule needs a name and a valid amount. Percentage rules must be 100% or less.");
      return;
    }

    if (schedule === "Bi-weekly" && !payCycleAnchorDate) {
      setError("Please set the first day of a known 14-day pay cycle for this workplace.");
      return;
    }

    if (
      paydayType === "day_of_month" &&
      (!Number.isInteger(Number(paydayMonthDay)) ||
        Number(paydayMonthDay) < 1 ||
        Number(paydayMonthDay) > 31)
    ) {
      setError("Please choose a payday between the 1st and 31st.");
      return;
    }

    if (
      paydayType === "days_after_cutoff" &&
      (!Number.isInteger(Number(paydayOffset)) ||
        Number(paydayOffset) < 0 ||
        Number(paydayOffset) > 60)
    ) {
      setError("Please enter between 0 and 60 days after cut-off.");
      return;
    }

    setSaving(true);
    setError("");

    const result = await save(
      {
        name,
        currency,
        rate: Number(rate),
        rate_effective: rateEffective,
        schedule,
        payday: getPaydayDescription(),
        cutoff_rule: getCutoffDescription(),
        cutoff_day_of_week: isWeeklySchedule ? Number(cutoffDay) : null,
        pay_cycle_anchor_date: schedule === "Bi-weekly" ? payCycleAnchorDate : null,
        payday_type: paydayType === "legacy" ? "no_fixed_date" : paydayType,
        payday_day_of_week:
          paydayType === "day_of_week" ? Number(paydayWeekday) : null,
        payday_day_of_month:
          paydayType === "day_of_month" ? Number(paydayMonthDay) : null,
        payday_offset_days:
          paydayType === "days_after_cutoff" ? Number(paydayOffset) : null,
        payment_notes: paymentNotes.trim() || null,
        penalty_rules: penaltyRules,
        penalty_max_per_period: penaltyMaxPerPeriod.trim() ? Number(penaltyMaxPerPeriod) : null,
      },
      item,
    );

    setSaving(false);

    if (result) {
      setError(result);
      return;
    }

    close();
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onMouseDown={close}
    >
      <Card className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 sm:rounded-2xl">
        <div onMouseDown={(event) => event.stopPropagation()}>
          <h2 className="text-xl font-bold">
            {item ? "Edit workplace" : "Add a workplace"}
          </h2>

          <p className="mt-1 text-sm text-muted">
            Set this workplace's rate and payment arrangements. These settings belong only to your account.
          </p>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="text-sm font-semibold sm:col-span-2">
              Workplace name
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Bright English"
                className="mt-2"
              />
            </label>

            <label className="text-sm font-semibold">
              Currency
              <Select
                className="mt-2 w-full"
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                <option value="USD">USD</option>
                <option value="PHP">PHP</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="CAD">CAD</option>
                <option value="AUD">AUD</option>
                <option value="SGD">SGD</option>
                <option value="JPY">JPY</option>
                <option value="INR">INR</option>
              </Select>
            </label>

            <label className="text-sm font-semibold">
              Rate per class
              <Input
                type="number"
                min="0"
                step="0.01"
                value={rate}
                onChange={(event) => setRate(event.target.value)}
                className="mt-2"
              />
            </label>

            <label className="text-sm font-semibold">
              Effective from
              <Input
                type="date"
                value={rateEffective}
                onChange={(event) => setRateEffective(event.target.value)}
                className="mt-2"
              />
            </label>

            <div>
              <div className="flex items-center text-sm font-semibold">
                Pay schedule
                <HelpTip text="How often this workplace calculates and sends your payment. Choose the schedule stated by your school or tutoring platform." />
              </div>
              <Select
                className="mt-2 w-full"
                value={schedule}
                onChange={(event) => setSchedule(event.target.value)}
              >
                <option value="Weekly">Weekly</option>
                <option value="Bi-weekly">Bi-weekly (every two weeks)</option>
                <option value="Semi-monthly">Semi-monthly (twice a month)</option>
                <option value="Monthly">Monthly</option>
              </Select>
            </div>

            {isWeeklySchedule ? (
              <div>
                <div className="flex items-center text-sm font-semibold">
                  Cut-off day
                  <HelpTip text="The last day included in a payment period. For example, if your weekly cut-off is Sunday, classes from Monday through Sunday belong to that period." />
                </div>
                <Select
                  className="mt-2 w-full"
                  value={cutoffDay}
                  onChange={(event) => setCutoffDay(event.target.value)}
                >
                  {weekdays.map((day) => (
                    <option key={day.value} value={day.value}>
                      {day.label}
                    </option>
                  ))}
                </Select>
              </div>
            ) : (
              <div>
                <div className="flex items-center text-sm font-semibold">
                  Cut-off arrangement
                  <HelpTip text="For semi-monthly or monthly schedules, choose the date pattern your workplace uses to close each payment period." />
                </div>
                <Select
                  className="mt-2 w-full"
                  value={cutoffRule}
                  onChange={(event) => setCutoffRule(event.target.value)}
                >
                  <option value="1st and 15th">1st and 15th</option>
                  <option value="15th and last day">15th and last day</option>
                  <option value="End of month">End of month</option>
                </Select>
              </div>
            )}

            {schedule === "Bi-weekly" && (
              <label className="text-sm font-semibold sm:col-span-2">
                First day of a known 14-day pay period
                <HelpTip text="Choose the first day of a real pay cycle from your workplace's schedule. EarnEd uses this one-time date to keep every 14-day period aligned correctly." />
                <Input
                  type="date"
                  value={payCycleAnchorDate}
                  onChange={(event) => setPayCycleAnchorDate(event.target.value)}
                  className="mt-2"
                />
                <span className="mt-1 block text-xs font-normal text-muted">
                  Set this once. You won't need to enter pay-period dates when recording payments.
                </span>
              </label>
            )}

            <div className="sm:col-span-2">
              <div className="flex items-center text-sm font-semibold">
                Payday arrangement
                <HelpTip text="Choose how the workplace determines the day it sends your payment. This is separate from the cut-off day." />
              </div>
              <Select
                className="mt-2 w-full"
                value={paydayType}
                onChange={(event) =>
                  setPaydayType(event.target.value as PaydayType)
                }
              >
                {hasLegacyPayday && (
                  <option value="legacy">Keep existing: {item?.payday}</option>
                )}
                <option value="day_of_week">A specific weekday</option>
                <option value="day_of_month">A date of each month</option>
                <option value="days_after_cutoff">A number of days after cut-off</option>
                <option value="no_fixed_date">No fixed payday</option>
              </Select>
            </div>

            {paydayType === "day_of_week" && (
              <div className="sm:col-span-2">
                <label className="text-sm font-semibold">
                  Payday weekday
                  <Select
                    className="mt-2 w-full"
                    value={paydayWeekday}
                    onChange={(event) => setPaydayWeekday(event.target.value)}
                  >
                    {weekdays.map((day) => (
                      <option key={day.value} value={day.value}>
                        {day.label}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
            )}

            {paydayType === "day_of_month" && (
              <div className="sm:col-span-2">
                <label className="text-sm font-semibold">
                  Payday date (1–31)
                  <Input
                    type="number"
                    min="1"
                    max="31"
                    value={paydayMonthDay}
                    onChange={(event) => setPaydayMonthDay(event.target.value)}
                    className="mt-2"
                  />
                </label>
              </div>
            )}

            {paydayType === "days_after_cutoff" && (
              <div className="sm:col-span-2">
                <label className="text-sm font-semibold">
                  Days after cut-off
                  <Input
                    type="number"
                    min="0"
                    max="60"
                    value={paydayOffset}
                    onChange={(event) => setPaydayOffset(event.target.value)}
                    className="mt-2"
                  />
                </label>
              </div>
            )}

            <details className="sm:col-span-2 rounded-xl border border-line p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold">
                Advanced options · Penalty rules
                <span className="mt-1 block text-xs font-normal text-muted">Set company penalty amounts once so EarnEd can calculate them when you record a penalty.</span>
              </summary>
              <div className="mt-4 space-y-3">
                {loadingPenaltyRules ? (
                  <p className="text-xs text-muted">Loading saved penalty rules...</p>
                ) : penaltyRules.length === 0 ? (
                  <p className="rounded-lg bg-soft p-3 text-xs text-muted">No rules configured. You can still record one-time custom penalties from the Penalties page.</p>
                ) : null}
                {penaltyRules.map((rule, index) => (
                  <div key={rule.id ?? `new-${index}`} className="grid gap-2 rounded-xl bg-soft/70 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(130px,0.8fr)_minmax(100px,0.6fr)_auto]">
                    <Input value={rule.name} onChange={(event) => setPenaltyRules((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} placeholder="e.g. Late cancellation" aria-label="Penalty rule name" />
                    <Select value={rule.calculation_type} onChange={(event) => setPenaltyRules((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, calculation_type: event.target.value as PenaltyRuleForm["calculation_type"] } : item))} className="w-full">
                      <option value="fixed">Fixed amount</option>
                      <option value="per_class">Per affected class</option>
                      <option value="percentage">% of session income</option>
                    </Select>
                    <Input type="number" min="0.01" step="0.01" max={rule.calculation_type === "percentage" ? "100" : undefined} value={String(rule.amount)} onChange={(event) => setPenaltyRules((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, amount: Number(event.target.value) } : item))} aria-label="Penalty rule amount" />
                    <Button type="button" variant="ghost" className="min-h-10 px-3 text-xs" onClick={() => setPenaltyRules((previous) => previous.filter((_, itemIndex) => itemIndex !== index))}>Remove</Button>
                  </div>
                ))}
                <Button type="button" variant="secondary" className="min-h-10 w-full sm:w-auto" onClick={() => setPenaltyRules((previous) => [...previous, { name: "", calculation_type: "fixed", amount: 1 }])}>
                  <Plus size={15} /> Add penalty rule
                </Button>
                <p className="text-xs leading-relaxed text-muted">Fixed amount applies once. Per affected class uses the matching Daily Log or the class count you enter. Percentage uses the affected portion of a matching Daily Log, or the workplace rate estimate when no log exists. Saved penalties keep their original rule and amount even if you edit these settings later.</p>

                <label className="block text-sm font-semibold">
                  Maximum total penalty deductions per pay period (optional)
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={penaltyMaxPerPeriod}
                    onChange={(event) => setPenaltyMaxPerPeriod(event.target.value)}
                    placeholder="No maximum"
                    className="mt-2"
                  />
                  <span className="mt-1 block text-xs font-normal text-muted">EarnEd will cap the total confirmed penalties for each pay period at this amount. Any excess is shown as unapplied and is not carried into another period.</span>
                </label>
              </div>
            </details>

            <label className="text-sm font-semibold sm:col-span-2">
              Payment notes (optional)
              <textarea
                value={paymentNotes}
                onChange={(event) => setPaymentNotes(event.target.value)}
                placeholder="e.g. Payment may be delayed on public holidays."
                rows={3}
                className="mt-2 w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-3 focus:ring-brand/10"
              />
            </label>
          </div>

          <div className="mt-4 rounded-xl bg-soft p-3 text-sm">
            <p className="font-semibold">Payment summary</p>
            <p className="mt-1 text-muted">
              {schedule} · {getCutoffDescription()} cut-off · {getPaydayDescription()}
            </p>
          </div>

          {error && (
            <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={close} disabled={saving}>
              Cancel
            </Button>

            <Button onClick={handleSave} disabled={saving || loadingPenaltyRules || penaltyRulesLoadFailed}>
              {saving ? "Saving..." : "Save workplace"}
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
