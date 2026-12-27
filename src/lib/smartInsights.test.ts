import assert from "node:assert/strict";
import test from "node:test";
import { buildSmartInsights } from "./smartInsights.ts";

const workplaces = [
  { id: "work-php", name: "PHP School", currency: "PHP" },
  { id: "work-usd", name: "USD School", currency: "USD" },
];

function log(
  id: string,
  workplace_id: string,
  log_date: string,
  income: number,
  classes = 1,
) {
  const workplace = workplaces.find((item) => item.id === workplace_id)!;
  return {
    id,
    workplace_id,
    workplace: workplace.name,
    log_date,
    classes,
    income,
  };
}

test("compares month-to-date income with the same elapsed days last month", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [
      log("current-1", "work-php", "2026-06-03", 60),
      log("current-2", "work-php", "2026-06-10", 60),
      log("previous-1", "work-php", "2026-05-03", 50),
      log("previous-2", "work-php", "2026-05-10", 50),
    ],
    workplaces,
    goals: [],
    outstandingByWorkplace: [],
  });

  const trend = insights.find((item) => item.type === "income_trend");
  assert.ok(trend);
  assert.match(trend.description, /increased by 20\.0%/);
});

test("keeps income comparisons separate for each currency", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [
      log("php-current", "work-php", "2026-06-05", 120),
      log("php-previous", "work-php", "2026-05-05", 100),
      log("usd-current", "work-usd", "2026-06-05", 80),
      log("usd-previous", "work-usd", "2026-05-05", 100),
    ],
    workplaces,
    goals: [],
    outstandingByWorkplace: [],
  });

  const trends = insights.filter((item) => item.type === "income_trend");
  assert.equal(trends.length, 2);
  assert.ok(trends.some((item) => item.id === "income-trend-PHP"));
  assert.ok(trends.some((item) => item.id === "income-trend-USD"));
});

test("calculates goal progress only from matching-currency workplace logs", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [
      log("php-earned", "work-php", "2026-06-10", 300),
      log("usd-earned", "work-usd", "2026-06-10", 900),
    ],
    workplaces,
    goals: [{
      id: "goal-1",
      title: "Monthly savings",
      target_amount: 1000,
      currency: "PHP",
      start_date: "2026-06-01",
      end_date: "2026-06-30",
    }],
    outstandingByWorkplace: [],
  });

  const goal = insights.find((item) => item.type === "goal");
  assert.ok(goal);
  assert.match(goal.description, /700/);
  assert.match(goal.evidence, /300/);
});

test("describes unmatched payment balances without claiming a payment is late", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [],
    workplaces,
    goals: [],
    outstandingByWorkplace: [{
      id: "work-php",
      name: "PHP School",
      currency: "PHP",
      outstanding: 500,
    }],
  });

  const payment = insights.find((item) => item.type === "payment");
  assert.ok(payment);
  assert.match(payment.description, /does not mean a payment is late/);
});

test("shows a month-end pace estimate only with enough recorded teaching days", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [
      log("day-1", "work-php", "2026-06-01", 100),
      log("day-2", "work-php", "2026-06-03", 100),
      log("day-3", "work-php", "2026-06-05", 100),
      log("day-4", "work-php", "2026-06-07", 100),
    ],
    workplaces,
    goals: [],
    outstandingByWorkplace: [],
  });

  assert.ok(insights.some((item) => item.type === "projection"));
});

test("does not show a percentage comparison during the first six days of a month", () => {
  const insights = buildSmartInsights({
    today: "2026-06-05",
    logs: [
      log("current", "work-php", "2026-06-03", 200),
      log("previous", "work-php", "2026-05-03", 100),
    ],
    workplaces,
    goals: [],
    outstandingByWorkplace: [],
  });

  assert.ok(!insights.some((item) => item.type === "income_trend"));
});

test("goal progress uses all same-currency workplaces even when dashboard insights are filtered", () => {
  const allWorkplaces = [
    ...workplaces,
    { id: "work-php-2", name: "Second PHP School", currency: "PHP" },
  ];
  const selectedLog = log("selected", "work-php", "2026-06-10", 100);
  const otherLog = {
    id: "other",
    workplace_id: "work-php-2",
    workplace: "Second PHP School",
    log_date: "2026-06-11",
    classes: 1,
    income: 400,
  };
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [selectedLog],
    workplaces: [workplaces[0]],
    goals: [{
      id: "goal-all-workplaces",
      title: "PHP target",
      target_amount: 1000,
      currency: "PHP",
      start_date: "2026-06-01",
      end_date: "2026-06-30",
    }],
    goalLogs: [selectedLog, otherLog],
    goalWorkplaces: allWorkplaces,
    outstandingByWorkplace: [],
  });

  const goal = insights.find((item) => item.type === "goal");
  assert.ok(goal);
  assert.match(goal.description, /500/);
  assert.match(goal.evidence, /500/);
});

test("shows a dashboard insight for confirmed penalties recorded this month", () => {
  const insights = buildSmartInsights({
    today: "2026-06-14",
    logs: [],
    workplaces,
    goals: [],
    outstandingByWorkplace: [],
    penalties: [{
      id: "penalty-1",
      workplace_id: "work-php",
      penalty_date: "2026-06-10",
      amount: 75,
      currency: "PHP",
      status: "confirmed",
    }, {
      id: "penalty-2",
      workplace_id: "work-php",
      penalty_date: "2026-06-11",
      amount: 20,
      currency: "PHP",
      status: "disputed",
    }],
  });

  const insight = insights.find((item) => item.type === "penalty");
  assert.ok(insight);
  assert.match(insight.evidence, /75/);
  assert.equal(insight.actionHref, "/app/penalties");
});
