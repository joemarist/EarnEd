export type InsightDailyLog = {
  id: string;
  workplace_id: string | null;
  workplace: string;
  log_date: string;
  classes: number;
  income: number;
};

export type InsightWorkplace = {
  id: string;
  name: string;
  currency: string;
};

export type InsightGoal = {
  id: string;
  title: string;
  target_amount: number;
  currency: string;
  start_date: string;
  end_date: string;
};

export type InsightPenalty = {
  id: string;
  workplace_id: string;
  penalty_date: string;
  amount: number;
  currency: string;
  status: "confirmed" | "disputed" | "reversed";
};

export type WorkplaceOutstanding = {
  id: string;
  name: string;
  currency: string;
  outstanding: number;
};

export type SmartInsight = {
  id: string;
  type: "income_trend" | "projection" | "workplace" | "goal" | "payment" | "activity" | "penalty";
  title: string;
  description: string;
  evidence: string;
  actionLabel: string;
  actionHref: string;
  tone: "positive" | "neutral" | "caution";
};

type BuildSmartInsightsInput = {
  today: string;
  logs: InsightDailyLog[];
  workplaces: InsightWorkplace[];
  goals: InsightGoal[];
  goalLogs?: InsightDailyLog[];
  goalWorkplaces?: InsightWorkplace[];
  outstandingByWorkplace: WorkplaceOutstanding[];
  penalties?: InsightPenalty[];
  limit?: number;
};

function dateParts(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return { year, month, day };
}

function dateKey(year: number, month: number, day: number) {
  return [year, String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

function addDays(value: string, amount: number) {
  const { year, month, day } = dateParts(value);
  const date = new Date(Date.UTC(year, month - 1, day + amount));
  return dateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function daysBetweenInclusive(start: string, end: string) {
  const startParts = dateParts(start);
  const endParts = dateParts(end);
  const startDate = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const endDate = Date.UTC(endParts.year, endParts.month - 1, endParts.day);
  return Math.max(0, Math.floor((endDate - startDate) / 86_400_000) + 1);
}

function monthRange(today: string) {
  const { year, month, day } = dateParts(today);
  const currentStart = dateKey(year, month, 1);
  const currentEnd = today;
  const previousMonthDate = new Date(Date.UTC(year, month - 2, 1));
  const previousYear = previousMonthDate.getUTCFullYear();
  const previousMonth = previousMonthDate.getUTCMonth() + 1;
  const previousMonthLastDay = new Date(Date.UTC(previousYear, previousMonth, 0)).getUTCDate();
  const previousEnd = dateKey(previousYear, previousMonth, Math.min(day, previousMonthLastDay));
  return {
    currentStart,
    currentEnd,
    previousStart: dateKey(previousYear, previousMonth, 1),
    previousEnd,
    elapsedDays: daysBetweenInclusive(currentStart, currentEnd),
    daysInCurrentMonth: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function getWorkplace(log: InsightDailyLog, workplaces: InsightWorkplace[]) {
  return log.workplace_id
    ? workplaces.find((workplace) => workplace.id === log.workplace_id)
    : workplaces.find((workplace) => workplace.name === log.workplace);
}

function sumIncome(logs: InsightDailyLog[], start: string, end: string) {
  return logs.reduce((total, log) => {
    if (log.log_date < start || log.log_date > end) return total;
    return total + Math.max(Number(log.income ?? 0), 0);
  }, 0);
}

function percentChange(current: number, previous: number) {
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

export function buildSmartInsights({
  today,
  logs,
  workplaces,
  goals,
  goalLogs,
  goalWorkplaces,
  outstandingByWorkplace,
  penalties = [],
  limit = 5,
}: BuildSmartInsightsInput): SmartInsight[] {
  const insights: SmartInsight[] = [];
  const ranges = monthRange(today);
  const currencySet = new Set<string>();

  for (const log of logs) {
    const workplace = getWorkplace(log, workplaces);
    if (workplace) currencySet.add(workplace.currency || "USD");
  }

  for (const currency of currencySet) {
    const currencyLogs = logs.filter((log) => getWorkplace(log, workplaces)?.currency === currency);
    const currentEarned = sumIncome(currencyLogs, ranges.currentStart, ranges.currentEnd);
    const previousEarned = sumIncome(currencyLogs, ranges.previousStart, ranges.previousEnd);
    const change = percentChange(currentEarned, previousEarned);

    // Comparisons are withheld during the first six days of a month to avoid
    // drawing conclusions from very small samples.
    if (ranges.elapsedDays >= 7 && change !== null && Math.abs(change) >= 10) {
      const direction = change > 0 ? "increased" : "decreased";
      insights.push({
        id: `income-trend-${currency}`,
        type: "income_trend",
        title: change > 0 ? "Your income is trending up" : "Your recorded income has slowed",
        description: `Your recorded earnings ${direction} by ${Math.abs(change).toFixed(1)}% compared with the same number of days last month.`,
        evidence: `${money(currentEarned, currency)} this month vs. ${money(previousEarned, currency)} in the comparable period`,
        actionLabel: "View reports",
        actionHref: "/app/reports",
        tone: change > 0 ? "positive" : "caution",
      });
    }

    const currencyWorkplaceTotals = new Map<string, { workplace: InsightWorkplace; amount: number }>();
    for (const log of currencyLogs) {
      if (log.log_date < ranges.currentStart || log.log_date > ranges.currentEnd || Number(log.classes ?? 0) <= 0) continue;
      const workplace = getWorkplace(log, workplaces);
      if (!workplace) continue;
      const current = currencyWorkplaceTotals.get(workplace.id) ?? { workplace, amount: 0 };
      current.amount += Math.max(Number(log.income ?? 0), 0);
      currencyWorkplaceTotals.set(workplace.id, current);
    }
    const topWorkplaces = Array.from(currencyWorkplaceTotals.values()).sort((a, b) => b.amount - a.amount);
    if (topWorkplaces.length >= 2 && topWorkplaces[0].amount > 0) {
      const top = topWorkplaces[0];
      const total = topWorkplaces.reduce((sum, item) => sum + item.amount, 0);
      const share = total > 0 ? (top.amount / total) * 100 : 0;
      insights.push({
        id: `top-workplace-${currency}`,
        type: "workplace",
        title: `${top.workplace.name} is your top earner`,
        description: `It contributed ${share.toFixed(0)}% of your recorded earnings across workplaces this month.`,
        evidence: `${money(top.amount, currency)} recorded so far this month`,
        actionLabel: "Review workplaces",
        actionHref: "/app/workplaces",
        tone: "neutral",
      });
    }

    const loggedDays = new Set(
      currencyLogs
        .filter((log) => log.log_date >= ranges.currentStart && log.log_date <= ranges.currentEnd && Number(log.classes ?? 0) > 0)
        .map((log) => log.log_date),
    ).size;
    if (ranges.elapsedDays >= 7 && loggedDays >= 4 && currentEarned > 0) {
      const estimate = (currentEarned / ranges.elapsedDays) * ranges.daysInCurrentMonth;
      insights.push({
        id: `income-projection-${currency}`,
        type: "projection",
        title: "Your month-end income estimate",
        description: `If your average recorded earnings per calendar day continue, you could finish the month near ${money(estimate, currency)}. This is a simple pace estimate, not a guaranteed payment.`,
        evidence: `${money(currentEarned, currency)} earned over ${ranges.elapsedDays} calendar days`,
        actionLabel: "View income reports",
        actionHref: "/app/reports",
        tone: "neutral",
      });
    }
  }

  const goalSourceLogs = goalLogs ?? logs;
  const goalSourceWorkplaces = goalWorkplaces ?? workplaces;
  const activeGoals = goals
    .filter((goal) => goal.start_date <= today && goal.end_date >= today && Number(goal.target_amount) > 0)
    .map((goal) => {
      const earned = goalSourceLogs.reduce((total, log) => {
        if (log.log_date < goal.start_date || log.log_date > today) return total;
        const workplace = getWorkplace(log, goalSourceWorkplaces);
        if (!workplace || workplace.currency !== goal.currency) return total;
        return total + Math.max(Number(log.income ?? 0), 0);
      }, 0);
      const remaining = Math.max(Number(goal.target_amount) - earned, 0);
      const daysRemaining = daysBetweenInclusive(today, goal.end_date);
      return { goal, earned, remaining, daysRemaining, neededPerDay: daysRemaining > 0 ? remaining / daysRemaining : remaining };
    })
    .filter((item) => item.remaining > 0)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  const nextGoal = activeGoals[0];
  if (nextGoal) {
    insights.push({
      id: `goal-${nextGoal.goal.id}`,
      type: "goal",
      title: `Keep moving toward “${nextGoal.goal.title}”`,
      description: `${money(nextGoal.remaining, nextGoal.goal.currency)} remains. Aim for about ${money(nextGoal.neededPerDay, nextGoal.goal.currency)} per calendar day through ${nextGoal.goal.end_date} to reach the target.`,
      evidence: `${money(nextGoal.earned, nextGoal.goal.currency)} of ${money(Number(nextGoal.goal.target_amount), nextGoal.goal.currency)} recorded`,
      actionLabel: "View goals",
      actionHref: "/app/goals",
      tone: "neutral",
    });
  }

  const largestOutstandingByCurrency = new Map<string, WorkplaceOutstanding>();
  for (const item of outstandingByWorkplace) {
    if (item.outstanding <= 0.005) continue;
    const current = largestOutstandingByCurrency.get(item.currency);
    if (!current || item.outstanding > current.outstanding) {
      largestOutstandingByCurrency.set(item.currency, item);
    }
  }
  for (const item of largestOutstandingByCurrency.values()) {
    insights.push({
      id: `payment-balance-${item.id}`,
      type: "payment",
      title: "Some recorded income is not matched to payments",
      description: `${item.name} has recorded class income that is not yet matched to saved payment records. This balance alone does not mean a payment is late.`,
      evidence: `${money(item.outstanding, item.currency)} not yet matched`,
      actionLabel: "Review payments",
      actionHref: "/app/payments",
      tone: "caution",
    });
  }

  const recentStart = addDays(today, -6);
  const previousStart = addDays(today, -13);
  const previousEnd = addDays(today, -7);
  const recentClasses = logs
    .filter((log) => log.log_date >= recentStart && log.log_date <= today)
    .reduce((sum, log) => sum + Math.max(Number(log.classes ?? 0), 0), 0);
  const previousClasses = logs
    .filter((log) => log.log_date >= previousStart && log.log_date <= previousEnd)
    .reduce((sum, log) => sum + Math.max(Number(log.classes ?? 0), 0), 0);
  const previousTeachingDays = new Set(
    logs.filter((log) => log.log_date >= previousStart && log.log_date <= previousEnd && Number(log.classes ?? 0) > 0).map((log) => log.log_date),
  ).size;
  if (previousTeachingDays >= 3 && previousClasses > 0) {
    const activityChange = ((recentClasses - previousClasses) / previousClasses) * 100;
    if (Math.abs(activityChange) >= 25) {
      insights.push({
        id: "teaching-activity-weekly",
        type: "activity",
        title: activityChange >= 0 ? "Your teaching activity picked up" : "Your teaching activity slowed",
        description: `You recorded ${recentClasses} classes in the last 7 days, compared with ${previousClasses} in the 7 days before that.`,
        evidence: `${activityChange > 0 ? "+" : ""}${activityChange.toFixed(0)}% change in recorded classes`,
        actionLabel: "View daily logs",
        actionHref: "/app/daily-log",
        tone: activityChange >= 0 ? "positive" : "caution",
      });
    }
  }

  const confirmedPenaltyTotals = new Map<string, number>();
  for (const penalty of penalties) {
    if (penalty.status !== "confirmed" || penalty.penalty_date.slice(0, 7) !== today.slice(0, 7)) continue;
    confirmedPenaltyTotals.set(
      penalty.currency || "USD",
      (confirmedPenaltyTotals.get(penalty.currency || "USD") ?? 0) + Math.max(Number(penalty.amount ?? 0), 0),
    );
  }
  for (const [currency, amount] of confirmedPenaltyTotals) {
    insights.push({
      id: `penalty-deductions-${currency}`,
      type: "penalty",
      title: "Company penalties reduced your net expected pay",
      description: "Confirmed penalties are included in payment reconciliation. Your original Daily Log income remains unchanged.",
      evidence: `${money(amount, currency)} in confirmed penalties recorded this month`,
      actionLabel: "Review penalties",
      actionHref: "/app/penalties",
      tone: "caution",
    });
  }

  const toneRank = { caution: 0, neutral: 1, positive: 2 };
  return insights
    .sort((a, b) => toneRank[a.tone] - toneRank[b.tone])
    .slice(0, Math.max(1, limit));
}
