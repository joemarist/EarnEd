export type PenaltyCalculationType = "fixed" | "per_class" | "percentage" | "custom";

export type PenaltyCalculationInput = {
  calculationType: PenaltyCalculationType;
  ruleAmount: number;
  classesAffected?: number;
  affectedIncome?: number;
  customAmount?: number;
};

function roundCurrency(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePenaltyAmount(input: PenaltyCalculationInput): number {
  const ruleAmount = Math.max(Number(input.ruleAmount) || 0, 0);
  let amount = 0;

  if (input.calculationType === "fixed") amount = ruleAmount;
  if (input.calculationType === "per_class") {
    amount = ruleAmount * Math.max(Number(input.classesAffected) || 0, 0);
  }
  if (input.calculationType === "percentage") {
    amount = Math.max(Number(input.affectedIncome) || 0, 0) * Math.min(ruleAmount, 100) / 100;
  }
  if (input.calculationType === "custom") {
    amount = Math.max(Number(input.customAmount) || 0, 0);
  }

  return roundCurrency(amount);
}

export function calculateNetExpected(gross: number, confirmedDeductions: number) {
  return roundCurrency(Math.max((Number(gross) || 0) - (Number(confirmedDeductions) || 0), 0));
}

export function calculateUnappliedDeduction(gross: number, confirmedDeductions: number) {
  return roundCurrency(Math.max((Number(confirmedDeductions) || 0) - (Number(gross) || 0), 0));
}

export function applyPenaltyPeriodCap(requested: number, alreadyDeducted: number, maximum: number | null) {
  const safeRequested = roundCurrency(Math.max(Number(requested) || 0, 0));
  if (maximum == null) return { amount: safeRequested, unapplied: 0 };
  const remaining = Math.max(Number(maximum) - Math.max(Number(alreadyDeducted) || 0, 0), 0);
  const amount = roundCurrency(Math.min(safeRequested, remaining));
  return { amount, unapplied: roundCurrency(Math.max(safeRequested - amount, 0)) };
}
