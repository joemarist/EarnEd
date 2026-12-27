import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateNetExpected,
  calculatePenaltyAmount,
  calculateUnappliedDeduction,
} from "./penalties.ts";

test("fixed penalty uses the configured amount", () => {
  assert.equal(calculatePenaltyAmount({ calculationType: "fixed", ruleAmount: 75 }), 75);
});

test("per-class penalty multiplies by affected classes", () => {
  assert.equal(calculatePenaltyAmount({ calculationType: "per_class", ruleAmount: 12.5, classesAffected: 3 }), 37.5);
});

test("percentage penalty uses affected session income", () => {
  assert.equal(calculatePenaltyAmount({ calculationType: "percentage", ruleAmount: 10, affectedIncome: 450 }), 45);
});

test("custom penalty uses the entered amount", () => {
  assert.equal(calculatePenaltyAmount({ calculationType: "custom", ruleAmount: 0, customAmount: 123.456 }), 123.46);
});

test("net expected cannot fall below zero", () => {
  assert.equal(calculateNetExpected(100, 130), 0);
});

test("deductions beyond gross are visible as unapplied", () => {
  assert.equal(calculateUnappliedDeduction(100, 130), 30);
});

test("negative inputs do not create negative deductions", () => {
  assert.equal(calculatePenaltyAmount({ calculationType: "per_class", ruleAmount: -2, classesAffected: 4 }), 0);
});
