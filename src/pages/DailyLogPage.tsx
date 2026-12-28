import {
  CalendarDays,
  CalendarOff,
  ChevronLeft,
  ChevronRight,
  List,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Badge, Button, Card, Input, PageHeader, Select } from "../components/ui";
import { supabase } from "../lib/supabase";

type Workplace = {
  id: string;
  name: string;
  currency: string;
  rate: number;
  rate_effective: string;
  archived: boolean;
};

type DayNote = {
  id: string;
  user_id: string;
  note_date: string;
  day_type: "day_off" | "leave" | "holiday" | "personal" | "custom";
  label: string;
  note: string | null;
};

const dayNoteTypes = [
  { value: "day_off", label: "Day off" },
  { value: "leave", label: "Leave" },
  { value: "holiday", label: "Holiday" },
  { value: "personal", label: "Personal" },
  { value: "custom", label: "Other" },
] as const;

const dayNoteColors: Record<DayNote["day_type"], { cell: string; badge: string; panel: string; icon: string }> = {
  day_off: { cell: "bg-sky-50/70 dark:bg-sky-950/25", badge: "bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200", panel: "border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/30", icon: "text-sky-700 dark:text-sky-300" },
  leave: { cell: "bg-violet-50/70 dark:bg-violet-950/25", badge: "bg-violet-100 text-violet-800 dark:bg-violet-900/60 dark:text-violet-200", panel: "border-violet-200 bg-violet-50 dark:border-violet-900 dark:bg-violet-950/30", icon: "text-violet-700 dark:text-violet-300" },
  holiday: { cell: "bg-amber-50/70 dark:bg-amber-950/25", badge: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200", panel: "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30", icon: "text-amber-700 dark:text-amber-300" },
  personal: { cell: "bg-emerald-50/70 dark:bg-emerald-950/25", badge: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200", panel: "border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30", icon: "text-emerald-700 dark:text-emerald-300" },
  custom: { cell: "bg-rose-50/70 dark:bg-rose-950/25", badge: "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200", panel: "border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30", icon: "text-rose-700 dark:text-rose-300" },
};

const workplaceColors = [
  { dot: "bg-sky-500", chip: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-200" },
  { dot: "bg-violet-500", chip: "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/60 dark:text-violet-200" },
  { dot: "bg-amber-500", chip: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200" },
  { dot: "bg-rose-500", chip: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200" },
  { dot: "bg-cyan-500", chip: "border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-900 dark:bg-cyan-950/60 dark:text-cyan-200" },
  { dot: "bg-orange-500", chip: "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-200" },
  { dot: "bg-indigo-500", chip: "border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200" },
  { dot: "bg-emerald-500", chip: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200" },
];

function workplaceColor(name: string) {
  let hash = 0;
  for (let index = 0; index < name.length; index += 1) {
    hash = (hash * 31 + name.charCodeAt(index)) | 0;
  }
  return workplaceColors[Math.abs(hash) % workplaceColors.length];
}

function normalizeCountInput(value: string) {
  return value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
}

function formatCompactMoney(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(value);
  } catch {
    return formatMoney(value, currency);
  }
}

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

export function DailyLogPage() {
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [searchTerm, setSearchTerm] = useState("");
  const [workplaceFilter, setWorkplaceFilter] = useState("All workplaces");
  const [listPage, setListPage] = useState(1);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [currentMonth, setCurrentMonth] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  );
  const [logs, setLogs] = useState<any[]>([]);
  const [dayNotes, setDayNotes] = useState<DayNote[]>([]);
  const [workplaces, setWorkplaces] = useState<Workplace[]>([]);
  const [allWorkplaces, setAllWorkplaces] = useState<Workplace[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadPageData() {
      setLoading(true);
      setPageError("");
      try {
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (userError || !userData.user) {
          if (active) setPageError("Please sign in to view your daily logs and workplaces.");
          return;
        }

        const [workplaceResult, logResult, dayNoteResult] = await Promise.all([
          supabase
            .from("workplaces")
            .select("id, name, currency, rate, rate_effective, archived")
            .eq("user_id", userData.user.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("daily_logs")
            .select("*")
            .eq("user_id", userData.user.id)
            .order("log_date", { ascending: true }),
          supabase
            .from("daily_log_day_notes")
            .select("id,user_id,note_date,day_type,label,note")
            .eq("user_id", userData.user.id)
            .order("note_date", { ascending: true }),
        ]);

        if (workplaceResult.error) throw new Error(workplaceResult.error.message);
        if (logResult.error) throw new Error(logResult.error.message);
        if (dayNoteResult.error) throw new Error(dayNoteResult.error.message);
        if (active) {
          const savedWorkplaces = (workplaceResult.data ?? []) as Workplace[];
          setAllWorkplaces(savedWorkplaces);
          setWorkplaces(savedWorkplaces.filter((workplace) => !workplace.archived));
          setLogs(logResult.data ?? []);
          setDayNotes((dayNoteResult.data ?? []) as DayNote[]);
        }
      } catch (error) {
        if (active) {
          setPageError(error instanceof Error ? error.message : "We could not load your daily log data.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadPageData();
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const [adding, setAdding] = useState(false);
  const [viewingDayLogs, setViewingDayLogs] = useState<any[] | null>(null);
  const [viewingDayDate, setViewingDayDate] = useState<string | null>(null);
  const [editingDayNote, setEditingDayNote] = useState(false);
  const [dayNoteType, setDayNoteType] = useState<DayNote["day_type"]>("day_off");
  const [dayNoteLabel, setDayNoteLabel] = useState("Day off");
  const [dayNoteText, setDayNoteText] = useState("");
  const [dayNoteError, setDayNoteError] = useState("");
  const [savingDayNote, setSavingDayNote] = useState(false);
  const [editingWorkplace, setEditingWorkplace] = useState<string | null>(null);

  useEffect(() => {
    const dayDetailsOpen = Boolean(viewingDayLogs && viewingDayDate);
    if (!dayDetailsOpen && !adding) return;

    const previousOverflow = document.body.style.overflow;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`;

    function handleModalKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (adding) setAdding(false);
      else {
        setViewingDayLogs(null);
        setViewingDayDate(null);
        setEditingDayNote(false);
      }
    }

    document.addEventListener("keydown", handleModalKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.paddingRight = previousPaddingRight;
      document.removeEventListener("keydown", handleModalKeyDown);
    };
  }, [viewingDayLogs, viewingDayDate, adding]);
  const [editedClasses, setEditedClasses] = useState("0");
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const [selectedWorkplace, setSelectedWorkplace] = useState("");
  const [classCount, setClassCount] = useState("3");
  const [remark, setRemark] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const selectedWorkplaceInfo = workplaces.find(
    (item) => item.name === selectedWorkplace
  );
  const estimatedRate = Number(selectedWorkplaceInfo?.rate ?? 0);
  const estimatedIncome = Number(classCount || 0) * estimatedRate;
  const selectedCurrency = selectedWorkplaceInfo?.currency ?? "USD";
  const colorForWorkplace = (name: string) => {
    const workplaceIndex = allWorkplaces.findIndex((workplace) => workplace.name === name);
    return workplaceIndex >= 0
      ? workplaceColors[workplaceIndex % workplaceColors.length]
      : workplaceColor(name);
  };

  function currencyForWorkplace(name: string) {
    return allWorkplaces.find((workplace) => workplace.name === name)?.currency ?? "USD";
  }

  function formatIncomeSummary(records: any[]) {
    const totals = records.reduce((result: Record<string, number>, log: any) => {
      const currency = currencyForWorkplace(log.workplace);
      result[currency] = (result[currency] ?? 0) + Number(log.income ?? 0);
      return result;
    }, {});
    return Object.entries(totals)
      .map(([currency, total]) => formatMoney(total, currency))
      .join(" + ");
  }

  async function saveQuickAdd() {
    if (!selectedDate || !selectedWorkplace || classCount.trim() === "" || !Number.isInteger(Number(classCount)) || Number(classCount) < 0) {
      setSaveError("Please fill in all required fields.");
      return;
    }
  
    setSaving(true);
    setSaveError("");
  
    const workplaceInfo = workplaces.find(
      (item) => item.name === selectedWorkplace
    );
  
    if (!workplaceInfo) {
      setSaveError("Please select a valid workplace.");
      setSaving(false);
      return;
    }
  
    const rate = workplaceInfo.rate;
    const classCountValue = Number(classCount);
    const income = classCountValue * rate;
  
    const { data: userData, error: userError } = await supabase.auth.getUser();
  
    if (userError || !userData.user) {
      setSaveError("You must be logged in to save a daily log.");
      setSaving(false);
      return;
    }

    if (classCountValue === 0) {
      const { error } = await supabase
        .from("daily_logs")
        .delete()
        .eq("user_id", userData.user.id)
        .eq("log_date", selectedDate)
        .eq("workplace", selectedWorkplace);
    
      if (error) {
        setSaveError(error.message);
        setSaving(false);
        return;
      }
    
      setLogs((previous) =>
        previous.filter(
          (log) =>
            !(
              log.log_date === selectedDate &&
              log.workplace === selectedWorkplace
            )
        )
      );
    
      setAdding(false);
      setSaving(false);
      setRemark("");
      setClassCount("3");
      setSelectedWorkplace("");
      return;
    }
  
    const { data: savedLog, error: insertError } = await supabase
      .from("daily_logs")
      .insert({
        user_id: userData.user.id,
        log_date: selectedDate,
        workplace: selectedWorkplace,
        workplace_id: workplaceInfo.id,
        classes: classCountValue,
        rate_per_class: rate,
        income,
        notes: remark.trim() || null,
      })
      .select()
      .single();

    if (insertError) {
      setSaveError(insertError.message);
      setSaving(false);
      return;
    }

    setLogs((previous) => [...previous, savedLog]);
    setAdding(false);
    setSaving(false);
    setRemark("");
    setClassCount("3");
    setSelectedWorkplace("");
  }

  async function saveEditedClasses(group: any) {
    if (editedClasses.trim() === "" || !Number.isInteger(Number(editedClasses)) || Number(editedClasses) < 0) {
      return;
    }
  
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setSaveError("You must be logged in to edit daily logs.");
      return;
    }
    const originalLogs = group.logs;
    const editedClassesValue = Number(editedClasses);

    if (editedClassesValue === 0) {
      setSaving(true);
      setSaveError("");
    
      const ids = group.logs.map((log: any) => log.id);
    
      const { error } = await supabase
        .from("daily_logs")
        .delete()
        .eq("user_id", userData.user.id)
        .in("id", ids);
    
      if (error) {
        setSaveError(error.message);
        setSaving(false);
        return;
      }
    
      setLogs((previous) =>
        previous.filter((log) => !ids.includes(log.id))
      );
    
      setViewingDayLogs((previous) =>
        previous
          ? previous.filter((log) => !ids.includes(log.id))
          : previous
      );
    
      setEditingWorkplace(null);
      setSaving(false);
      return;
    }
  
    // Keep existing class counts where possible.
    // If the total is reduced, remove classes from later records first.
    const updatedCounts = originalLogs.map((log: any) => log.classes ?? 0);
  
    let remaining = editedClassesValue;
  
    for (let i = 0; i < updatedCounts.length; i++) {
      const kept = Math.min(updatedCounts[i], remaining);
      updatedCounts[i] = kept;
      remaining -= kept;
    }
  
    // If the new total is higher, add the extra classes to the first record.
    if (remaining > 0 && updatedCounts.length > 0) {
      updatedCounts[0] += remaining;
    }
  
    setSaving(true);
    setSaveError("");
  
    for (let i = 0; i < originalLogs.length; i++) {
      const log = originalLogs[i];
      const newClasses = updatedCounts[i];
      const newIncome = newClasses * (log.rate_per_class ?? 0);
  
      const { error } = await supabase
        .from("daily_logs")
        .update({
          classes: newClasses,
          income: newIncome,
        })
        .eq("id", log.id)
        .eq("user_id", userData.user.id);
  
      if (error) {
        setSaveError(error.message);
        setSaving(false);
        return;
      }
    }
  
    const updatedLogs = originalLogs.map((log: any, index: number) => ({
      ...log,
      classes: updatedCounts[index],
      income: updatedCounts[index] * (log.rate_per_class ?? 0),
    }));
  
    setLogs((previous) =>
      previous.map((log) => {
        const updated = updatedLogs.find((item: any) => item.id === log.id);
        return updated ?? log;
      })
    );
  
    setViewingDayLogs((previous) =>
      previous
        ? previous.map((log) => {
          const updated = updatedLogs.find((item: any) => item.id === log.id);
            return updated ?? log;
          })
        : previous
    );
  
    setEditingWorkplace(null);
    setSaving(false);
  }

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOffset = new Date(year, month, 1).getDay();

  const days = Array.from(
    { length: daysInMonth },
    (_, index) => index + 1
  );
  const logsByDate = useMemo(() => {
    return logs.reduce((groups, log) => {
      const date = log.log_date;
      if (!groups[date]) groups[date] = [];
      groups[date].push(log);
      return groups;
    }, {} as Record<string, any[]>);
  }, [logs]);

  const dayNotesByDate = useMemo(
    () => dayNotes.reduce((groups, note) => {
      groups[note.note_date] = note;
      return groups;
    }, {} as Record<string, DayNote>),
    [dayNotes],
  );

  function openDayDetails(dateKey: string) {
    const note = dayNotesByDate[dateKey];
    setViewingDayDate(dateKey);
    setViewingDayLogs(logsByDate[dateKey] ?? []);
    setEditingDayNote(false);
    setDayNoteType(note?.day_type ?? "day_off");
    setDayNoteLabel(note?.label ?? "Day off");
    setDayNoteText(note?.note ?? "");
    setDayNoteError("");
  }

  async function saveDayNote() {
    if (!viewingDayDate) return;
    if (!dayNoteLabel.trim()) {
      setDayNoteError("Please add a short label for this day.");
      return;
    }
    setSavingDayNote(true);
    setDayNoteError("");
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setDayNoteError("Please sign in again before saving this note.");
      setSavingDayNote(false);
      return;
    }
    const { data, error } = await supabase.from("daily_log_day_notes").upsert({
      user_id: userData.user.id,
      note_date: viewingDayDate,
      day_type: dayNoteType,
      label: dayNoteLabel.trim(),
      note: dayNoteText.trim() || null,
    }, { onConflict: "user_id,note_date" }).select("id,user_id,note_date,day_type,label,note").single();
    if (error) {
      setDayNoteError(error.message);
      setSavingDayNote(false);
      return;
    }
    setDayNotes(previous => [...previous.filter(item => item.note_date !== viewingDayDate), data as DayNote]);
    setEditingDayNote(false);
    setSavingDayNote(false);
  }

  async function deleteDayNote() {
    if (!viewingDayDate) return;
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setDayNoteError("Please sign in again before removing this note.");
      return;
    }
    const { error } = await supabase.from("daily_log_day_notes").delete()
      .eq("user_id", userData.user.id).eq("note_date", viewingDayDate);
    if (error) {
      setDayNoteError(error.message);
      return;
    }
    setDayNotes(previous => previous.filter(item => item.note_date !== viewingDayDate));
    setEditingDayNote(false);
  }

  const monthlyLogs = logs.filter((log) =>
    log.log_date.startsWith(
      `${year}-${String(month + 1).padStart(2, "0")}`
    )
  );
  
  const monthlyClasses = monthlyLogs.reduce(
    (sum: number, log: any) => sum + (log.classes ?? 0),
    0
  );
  
  const filteredListLogs = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    return monthlyLogs
      .filter((log) => {
        const matchesSearch =
          !term ||
          (log.workplace ?? "").toLowerCase().includes(term) ||
          (log.notes ?? "").toLowerCase().includes(term) ||
          log.log_date.includes(term);
        const matchesWorkplace =
          workplaceFilter === "All workplaces" ||
          log.workplace === workplaceFilter;
        return matchesSearch && matchesWorkplace;
      })
      .sort((a, b) => b.log_date.localeCompare(a.log_date));
  }, [monthlyLogs, searchTerm, workplaceFilter]);

  useEffect(() => {
    setListPage(1);
  }, [currentMonth]);

  const pageSize = 10;
  const totalListPages = Math.max(1, Math.ceil(filteredListLogs.length / pageSize));
  const safeListPage = Math.min(listPage, totalListPages);
  const paginatedListLogs = filteredListLogs.slice(
    (safeListPage - 1) * pageSize,
    safeListPage * pageSize
  );

  const groupedDayLogs = useMemo(() => {
    if (!viewingDayLogs) return [];
  
    const groups = viewingDayLogs.reduce(
      (result: Record<string, any>, log: any) => {
        const workplace = log.workplace || "Unknown workplace";
  
        if (!result[workplace]) {
          result[workplace] = {
            workplace,
            classes: 0,
            income: 0,
            logs: [],
          };
        }
  
        result[workplace].classes += log.classes ?? 0;
        result[workplace].income += log.income ?? 0;
        result[workplace].logs.push(log);
  
        return result;
      },
      {}
    );
  
    return Object.values(groups);
  }, [viewingDayLogs]);

  if (loading) {
    return (
      <div className="p-6 text-sm text-muted">
        Loading daily logs...
      </div>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Classes"
        title="Daily log"
        description="Track classes by workplace, with each entry preserving the rate used when it was saved."
        action={
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link to={`/app/penalties?date=${selectedDate}&workplace=${encodeURIComponent(selectedWorkplace)}`}>
              <Button variant="secondary" className="w-full sm:w-auto">
                <ShieldAlert size={16} /> Record penalty
              </Button>
            </Link>
            <Button
              disabled={workplaces.length === 0}
              onClick={() => {
                setSelectedDate(
                  `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`
                );
                setSelectedWorkplace(workplaces[0]?.name ?? "");
                setClassCount("3");
                setRemark("");
                setSaveError("");
                setAdding(true);
              }}
            >
              <Plus size={16} /> Quick add
            </Button>
          </div>
        }
      />
      {pageError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          <span>{pageError}</span>
          <Button variant="secondary" onClick={() => setReloadKey((value) => value + 1)} disabled={loading}>Try again</Button>
        </div>
      )}
      {workplaces.length === 0 && !pageError && (
        <Card className="mb-4 p-4 text-sm text-muted">
          Add an active workplace in Workplaces &amp; Rates before recording classes.
        </Card>
      )}
      <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          aria-label="Previous month"
          className="h-11 w-11 shrink-0 px-0"
          onClick={() =>
            setCurrentMonth(
              new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1)
            )
          }
        >
          <ChevronLeft size={21} />
        </Button>
          <h2 className="min-w-32 text-center font-bold">
            {currentMonth.toLocaleDateString("en-US", {
              month: "long",
              year: "numeric",
            })}
          </h2>
          <Button
            variant="secondary"
            aria-label="Next month"
            className="h-11 w-11 shrink-0 px-0"
            onClick={() =>
              setCurrentMonth(
                new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1)
              )
            }
          >
            <ChevronRight size={21} />
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              setCurrentMonth(
                new Date(new Date().getFullYear(), new Date().getMonth(), 1)
              )
            }
          >
            <RotateCcw size={15} /> Today
          </Button>
        </div>
        <div className="flex items-center rounded-xl border border-line bg-surface p-1">
          <button
            onClick={() => setView("calendar")}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${view === "calendar" ? "bg-brand-dark text-white dark:bg-brand dark:text-[#14200f]" : "text-muted"}`}
          >
            <CalendarDays size={15} /> Calendar
          </button>
          <button
            onClick={() => setView("list")}
            className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${view === "list" ? "bg-brand-dark text-white dark:bg-brand dark:text-[#14200f]" : "text-muted"}`}
          >
            <List size={15} /> List
          </button>
        </div>
      </div>

      {view === "calendar" ? (
        <Card className="overflow-hidden">
          {allWorkplaces.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-3 py-3 sm:px-4">
              <span className="text-[11px] font-bold uppercase tracking-wide text-muted">Workplaces</span>
              {allWorkplaces.map((workplace) => {
                const color = colorForWorkplace(workplace.name);
                return (
                  <span key={workplace.id} className="inline-flex min-w-0 items-center gap-2 text-xs text-muted">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${color.dot}`} />
                    <span className="max-w-36 truncate">{workplace.name}{workplace.archived ? " (archived)" : ""}</span>
                  </span>
                );
              })}
            </div>
          )}
          <div className="grid grid-cols-7 border-b border-line bg-soft text-center text-[9px] font-bold uppercase tracking-wider text-muted sm:text-xs">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} className="py-2 sm:py-3">{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: firstDayOffset }).map((_, index) => (
              <div key={`blank-start-${index}`} className="min-h-[76px] border-b border-r border-line bg-soft/30 sm:min-h-28 lg:min-h-32" />
            ))}
            {days.map((day) => {
              const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const dayLogs = logsByDate[dateKey] ?? [];
              const dayNote = dayNotesByDate[dateKey];
              const totalClasses = dayLogs.reduce((sum: number, log: any) => sum + (log.classes ?? 0), 0);
              const dayIncomeByCurrency = Object.entries(dayLogs.reduce((totals: Record<string, number>, log: any) => {
                const currency = currencyForWorkplace(log.workplace);
                totals[currency] = (totals[currency] ?? 0) + Number(log.income ?? 0);
                return totals;
              }, {} as Record<string, number>));
              const workplaceNames = [...new Set<string>(
                dayLogs
                  .map((log: any) => log.workplace)
                  .filter((name: unknown): name is string => typeof name === "string" && name.length > 0),
              )];
              const workplaceGroups = workplaceNames.map((name) => ({
                  name,
                  classes: dayLogs.filter((log: any) => log.workplace === name)
                    .reduce((sum: number, log: any) => sum + (log.classes ?? 0), 0),
                  color: colorForWorkplace(name),
                }));
              const today = new Date();
              const isToday = year === today.getFullYear() && month === today.getMonth() && day === today.getDate();
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={dateKey + (dayNote ? ", " + dayNote.label : "") + (dayLogs.length ? ", " + totalClasses + " classes, " + formatIncomeSummary(dayLogs) : ", no classes logged") + ". Open day details."}
                  onClick={() => openDayDetails(dateKey)}
                  className={"relative min-h-[92px] min-w-0 overflow-hidden border-b border-r border-line p-1 text-left transition hover:bg-brand-soft/40 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand sm:min-h-28 sm:p-2 lg:min-h-32 " + (dayNote ? dayNoteColors[dayNote.day_type].cell : "")}
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold sm:h-7 sm:w-7 sm:text-xs ${isToday ? "bg-brand-dark text-white dark:bg-brand dark:text-[#14200f]" : "text-ink"}`}>
                    {day}
                  </span>
                  {(dayLogs.length > 0 || dayNote) && (
                    <div className="mt-1 min-w-0 space-y-1">
                      {dayNote && (
                        <span className={`inline-flex max-w-full items-center gap-1 rounded px-1 py-0.5 text-[8px] font-bold leading-none ${dayNoteColors[dayNote.day_type].badge}`}>
                          <CalendarOff size={9} className="shrink-0" />
                          <span className="truncate">{dayNote.label}</span>
                        </span>
                      )}
                      {dayLogs.length > 0 && (
                        <>
                          <p className="text-[9px] font-bold leading-tight text-muted sm:text-[11px]">{totalClasses} {totalClasses === 1 ? "class" : "classes"}</p>
                          <div className="space-y-0.5 sm:hidden">
                            {dayIncomeByCurrency.slice(0, 2).map(([currency, total]) => (
                              <p key={currency} title={formatMoney(Number(total), currency)} className="truncate text-[9px] font-extrabold leading-tight tabular-nums text-emerald-700 dark:text-emerald-300">{formatCompactMoney(Number(total), currency)}</p>
                            ))}
                            {dayIncomeByCurrency.length > 2 && <p className="text-[8px] text-muted">+{dayIncomeByCurrency.length - 2} currencies</p>}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 sm:hidden">
                            {workplaceGroups.slice(0, 4).map((group) => (
                              <span key={group.name} title={group.name} className={`h-2 w-2 rounded-full ${group.color.dot}`} />
                            ))}
                            {workplaceGroups.length > 4 && <span className="text-[9px] text-muted">+{workplaceGroups.length - 4}</span>}
                          </div>
                          <div className="hidden min-w-0 space-y-1 sm:block">
                            {workplaceGroups.slice(0, 2).map((group) => (
                              <span key={group.name} className={`flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-1 text-[10px] leading-tight ${group.color.chip}`}>
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${group.color.dot}`} />
                                <span className="min-w-0 flex-1 truncate">{group.name}</span>
                                <span className="shrink-0 font-bold">{group.classes}</span>
                              </span>
                            ))}
                            {workplaceGroups.length > 2 && <p className="text-[9px] text-muted">+{workplaceGroups.length - 2} more</p>}
                          </div>
                          <p className="hidden truncate text-[10px] text-muted lg:block">{formatIncomeSummary(dayLogs)}</p>
                        </>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
            {Array.from({ length: (7 - ((firstDayOffset + daysInMonth) % 7)) % 7 }).map((_, index) => (
              <div key={`blank-end-${index}`} className="min-h-[76px] border-b border-r border-line bg-soft/30 sm:min-h-28 lg:min-h-32" />
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs text-muted">
          <span>
            Month total:{" "}
            <b className="text-ink">
              {monthlyClasses} {monthlyClasses === 1 ? "class" : "classes"} ·{" "}
              {formatIncomeSummary(monthlyLogs)}
            </b>
          </span>
            <span>Each entry keeps its saved rate</span>
          </div>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 text-muted" size={16} />
              <Input
                placeholder="Search remarks or workplaces"
                className="pl-9"
                value={searchTerm}
                onChange={(e) => { setSearchTerm(e.target.value); setListPage(1); }}
              />
            </div>
            <Select
              value={workplaceFilter}
              onChange={(e) => { setWorkplaceFilter(e.target.value); setListPage(1); }}
            >
              <option value="All workplaces">All workplaces</option>
              {workplaces.map((item) => (
                <option key={item.id} value={item.name}>
                  {item.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <p className="text-xs text-muted">
              <span className="font-semibold text-ink">{filteredListLogs.length}</span>{" "}
              {filteredListLogs.length === 1 ? "entry" : "entries"} found · newest first
            </p>
            <p className="text-xs text-muted">Showing up to {pageSize} per page</p>
          </div>
          <div className="space-y-2 p-3 sm:p-4">
            {paginatedListLogs.map((log) => {
              const currency = currencyForWorkplace(log.workplace);
              const date = new Date(`${log.log_date}T12:00:00`);
              const workplaceColor = colorForWorkplace(log.workplace);
              const noteExpanded = Boolean(expandedNotes[log.id]);
              return (
                <article
                  key={log.id}
                  className="grid grid-cols-[48px_minmax(0,1fr)] gap-3 rounded-xl border border-line bg-surface px-3 py-3 transition hover:border-brand/40 sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-4"
                >
                  <div className="flex h-12 flex-col items-center justify-center rounded-lg bg-soft text-center">
                    <span className="text-[9px] font-semibold uppercase text-muted">{date.toLocaleDateString("en-US", { month: "short" })}</span>
                    <span className="text-lg font-extrabold leading-tight text-ink">{date.getDate()}</span>
                    <span className="text-[9px] text-muted">{date.toLocaleDateString("en-US", { weekday: "short" })}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${workplaceColor.dot}`} />
                      <p className="min-w-0 truncate text-sm font-bold text-ink">{log.workplace}</p>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                      <span className="font-semibold text-ink">{log.classes} {log.classes === 1 ? "class" : "classes"}</span>
                      <span>{log.rate_per_class ? `${formatMoney(log.rate_per_class, currency)}/class` : "Rate not set"}</span>
                    </div>
                    {log.notes && (
                      <div className="mt-1">
                        <button
                          type="button"
                          aria-expanded={noteExpanded}
                          onClick={() => setExpandedNotes((previous) => ({ ...previous, [log.id]: !previous[log.id] }))}
                          className="text-[11px] font-semibold text-brand hover:underline"
                        >
                          {noteExpanded ? "Hide note" : "View note"}
                        </button>
                        {noteExpanded && (
                          <p className="mt-1 break-words rounded-lg bg-soft px-2.5 py-2 text-xs leading-5 text-muted">
                            {log.notes}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="col-span-2 flex items-center justify-between gap-3 border-t border-line pt-2 sm:col-span-1 sm:block sm:border-0 sm:pt-0 sm:text-right">
                    <span className="text-[11px] text-muted sm:hidden">Income</span>
                    <p className="text-sm font-extrabold tabular-nums text-ink">{formatMoney(log.income, currency)}</p>
                  </div>
                </article>
              );
            })}
            {filteredListLogs.length === 0 && (
              <div className="rounded-xl border border-dashed border-line px-4 py-10 text-center">
                <p className="text-sm font-semibold text-ink">No matching daily logs</p>
                <p className="mt-1 text-xs text-muted">Try another search term or workplace filter.</p>
              </div>
            )}
          </div>
          {filteredListLogs.length > 0 && (
            <div className="flex flex-col gap-3 border-t border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted">
                Page <span className="font-semibold text-ink">{safeListPage}</span> of{" "}
                <span className="font-semibold text-ink">{totalListPages}</span>
                {" · "}Showing {(safeListPage - 1) * pageSize + 1}–{Math.min(safeListPage * pageSize, filteredListLogs.length)} of {filteredListLogs.length}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  disabled={safeListPage === 1}
                  onClick={() => setListPage((page) => Math.max(1, page - 1))}
                >
                  <ChevronLeft size={15} /> Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={safeListPage === totalListPages}
                  onClick={() => setListPage((page) => Math.min(totalListPages, page + 1))}
                >
                  Next <ChevronRight size={15} />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {viewingDayLogs && viewingDayDate && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overscroll-contain bg-black/50 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) { setViewingDayLogs(null); setViewingDayDate(null); setEditingDayNote(false); } }}>
          <div role="dialog" aria-modal="true" aria-labelledby="day-details-title" tabIndex={-1} className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-5 shadow-xl dark:bg-surface sm:rounded-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div><p className="text-[11px] font-bold uppercase tracking-wider text-brand">Day details</p><h2 id="day-details-title" className="text-lg font-bold">{new Date(viewingDayDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</h2></div>
              <button
                type="button"
                onClick={() => { setViewingDayLogs(null); setViewingDayDate(null); }}
                className="rounded-lg px-3 py-1 text-sm text-muted hover:bg-soft"
              >
                Close
              </button>
            </div>

            <div className="mb-4 rounded-xl border border-line bg-soft/60 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-muted">Total earnings</p>
              <p className="mt-1 text-xl font-extrabold tabular-nums text-ink">{viewingDayLogs.length > 0 ? formatIncomeSummary(viewingDayLogs) : "0.00"}</p>
              <p className="mt-1 text-xs text-muted">{viewingDayLogs.length > 0 ? "Combined by currency from the teaching activity below." : "No earnings recorded for this date."}</p>
            </div>

            {dayNotesByDate[viewingDayDate] && !editingDayNote && (
              <div className={`mb-4 flex items-start gap-3 rounded-xl border p-3 ${dayNoteColors[dayNotesByDate[viewingDayDate].day_type].panel}`}>
                <CalendarOff size={18} className={`mt-0.5 shrink-0 ${dayNoteColors[dayNotesByDate[viewingDayDate].day_type].icon}`} />
                <div className="min-w-0 flex-1"><p className="text-sm font-bold text-ink">{dayNotesByDate[viewingDayDate].label}</p>{dayNotesByDate[viewingDayDate].note && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted">{dayNotesByDate[viewingDayDate].note}</p>}</div>
                <button type="button" onClick={() => setEditingDayNote(true)} className="text-xs font-semibold text-amber-900 underline dark:text-amber-100">Edit</button>
              </div>
            )}
            {editingDayNote && (
              <div className="mb-4 rounded-xl border border-line bg-soft/50 p-3">
                <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold">{dayNotesByDate[viewingDayDate] ? "Edit day note" : "Mark this day"}</h3><button type="button" onClick={() => setEditingDayNote(false)} className="text-xs font-semibold text-muted">Cancel</button></div>
                <label className="block text-xs font-semibold text-ink">Type
                  <Select className="mt-1.5 w-full" value={dayNoteType} onChange={event => { const next = event.target.value as DayNote["day_type"]; setDayNoteType(next); const preset = dayNoteTypes.find(item => item.value === next); if (preset && dayNoteTypes.some(item => item.label === dayNoteLabel)) setDayNoteLabel(preset.label); }}>{dayNoteTypes.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</Select>
                </label>
                <label className="mt-3 block text-xs font-semibold text-ink">Label
                  <Input className="mt-1.5" maxLength={60} value={dayNoteLabel} onChange={event => setDayNoteLabel(event.target.value)} placeholder="e.g. Family day, Sick leave" />
                </label>
                <label className="mt-3 block text-xs font-semibold text-ink">Note <span className="font-normal text-muted">(optional)</span>
                  <textarea className="mt-1.5 min-h-20 w-full resize-y rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus:border-brand focus:ring-3 focus:ring-brand/10" maxLength={500} value={dayNoteText} onChange={event => setDayNoteText(event.target.value)} placeholder="Add a little context about this day..." />
                </label>
                {dayNoteError && <p role="alert" className="mt-2 text-xs text-red-600">{dayNoteError}</p>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">{dayNotesByDate[viewingDayDate] ? <Button variant="danger" onClick={deleteDayNote}><Trash2 size={14} /> Remove note</Button> : <span />}<Button onClick={saveDayNote} disabled={savingDayNote}>{savingDayNote ? "Saving..." : "Save day note"}</Button></div>
              </div>
            )}
            {!editingDayNote && !dayNotesByDate[viewingDayDate] && (
              <button type="button" onClick={() => { setDayNoteType("day_off"); setDayNoteLabel("Day off"); setDayNoteText(""); setDayNoteError(""); setEditingDayNote(true); }} className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line px-3 py-3 text-sm font-semibold text-brand hover:bg-brand-soft/40"><StickyNote size={16} /> Mark day or add a note</button>
            )}
            <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold">Teaching activity</h3><span className="text-xs text-muted">{viewingDayLogs.length} entries</span></div>

            {viewingDayLogs.length > 0 ? (
            <div className="space-y-3">
            {groupedDayLogs.map((group: any) => (
              <div
              key={group.workplace}
              className="rounded-xl border border-line p-3"
            >
              <div className="flex items-center justify-between">
                <p className="font-semibold">{group.workplace}</p>
            
                {editingWorkplace !== group.workplace && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingWorkplace(group.workplace);
                      setEditedClasses(String(group.classes));
                    }}
                    className="rounded-lg border border-line px-3 py-1 text-xs font-medium hover:bg-soft"
                  >
                    Edit
                  </button>
                )}
              </div>
            
              {editingWorkplace === group.workplace ? (
                <div className="mt-3">
                  <label className="text-sm font-medium">
                    Total classes
                    <Input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      value={editedClasses}
                      onChange={(e) => setEditedClasses(normalizeCountInput(e.target.value))}
                      className="mt-1"
                    />
                  </label>
            
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingWorkplace(null)}
                      className="rounded-lg border border-line px-3 py-1.5 text-xs font-medium hover:bg-soft"
                    >
                      Cancel
                    </button>

                    <button
                      type="button"
                      onClick={() => saveEditedClasses(group)}
                      disabled={saving}
                      className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-[#14200f] hover:opacity-90 disabled:opacity-50"
                    >
                      {saving ? "Saving..." : "Save"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="mt-1 text-sm">
                    {group.classes} {group.classes === 1 ? "class" : "classes"}
                  </p>
            
                  <p className="font-semibold text-brand">
                    Income: {formatMoney(group.income, currencyForWorkplace(group.workplace))}
                  </p>
                </>
              )}
            
              {group.logs.some((log: any) => log.notes) && (
                <div className="mt-2 space-y-1">
                  {group.logs
                    .filter((log: any) => log.notes)
                    .map((log: any) => (
                      <p key={log.id} className="text-sm text-muted">
                        {log.notes}
                      </p>
                    ))}
                </div>
              )}
            </div>
              ))}
            </div>
            ) : (
              <div className="rounded-xl border border-dashed border-line px-4 py-6 text-center"><p className="text-sm font-semibold text-ink">No classes recorded</p><p className="mt-1 text-xs text-muted">You can still mark this as a day off, leave, or add a personal note.</p></div>
            )}

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setViewingDayLogs(null)}
                className="flex-1 rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-soft"
              >
                Close
              </button>

              <button
                type="button"
                disabled={workplaces.length === 0}
                onClick={() => {
                  setSelectedDate(viewingDayDate);
                  setSelectedWorkplace(workplaces[0]?.name ?? "");
                  setClassCount("3");
                  setRemark("");
                  setSaveError("");
                  setViewingDayLogs(null);
                  setViewingDayDate(null);
                  setAdding(true);
                }}
                className="flex-1 rounded-xl bg-brand px-4 py-2.5 text-sm font-semibold text-[#14200f] hover:opacity-90"
              >
                + Add Classes
              </button>
              {!editingDayNote && dayNotesByDate[viewingDayDate] && <Button variant="secondary" className="flex-1" onClick={() => setEditingDayNote(true)}><StickyNote size={15} /> Edit day note</Button>}
            </div>
          </div>
        </div>
      )}

      {adding && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
          onMouseDown={() => setAdding(false)}
        >
          <Card className="w-full max-w-lg rounded-b-none p-5 sm:rounded-2xl">
            <div onMouseDown={(event) => event.stopPropagation()}>
              <h2 className="text-xl font-bold">Add classes</h2>
              <p className="mt-1 text-sm text-muted">
                New entries use the workplace rate saved now. Each entry keeps its own rate for future reference.
              </p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold">
                  Date
                  <Input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="mt-2"
                  />
                </label>
                <label className="text-sm font-semibold">
                  Workplace
                  <Select
                    className="mt-2 w-full"
                    value={selectedWorkplace}
                    onChange={(e) => setSelectedWorkplace(e.target.value)}
                  >
                    <option value="">Select workplace</option>
                    {workplaces.map((item) => (
                      <option key={item.id} value={item.name}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="text-sm font-semibold">
                  Number of classes
                  <Input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={classCount}
                    onChange={(e) => setClassCount(normalizeCountInput(e.target.value))}
                    className="mt-2"
                  />
                </label>
                <label className="text-sm font-semibold">
                  Remark
                  <Input
                    placeholder="Optional note"
                    value={remark}
                    onChange={(e) => setRemark(e.target.value)}
                    className="mt-2"
                  />
                </label>
              </div>

              {saveError && (
                <div className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
                  {saveError}
                </div>
              )}
              <div className="mt-4 rounded-xl bg-brand-soft p-3 text-sm text-brand-dark dark:text-brand">
                <b>Estimated income: {formatMoney(estimatedIncome, selectedCurrency)}</b>
                <span className="float-right text-xs">
                  at {formatMoney(estimatedRate, selectedCurrency)}/class
                </span>
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setAdding(false)}>
                  Cancel
                </Button>
                <Button onClick={saveQuickAdd} disabled={saving || workplaces.length === 0}>
                  {saving ? "Saving..." : "Save classes"}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
