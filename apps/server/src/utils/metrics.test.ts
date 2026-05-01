import { expect, test, describe } from "bun:test";
import { fuzzyMatchString, normalizeMedString, calculateSetF1, detectHallucinations } from "./metrics";

describe("Metrics & Evaluator Tests", () => {
  test("1. fuzzyMatchString - Exact match", () => {
    expect(fuzzyMatchString("Type 2 Diabetes", "Type 2 Diabetes")).toBe(1);
  });

  test("2. fuzzyMatchString - Normalized overlap match", () => {
    expect(fuzzyMatchString("Type II Diabetes", "Type 2 Diabetes")).toBeGreaterThan(0.4);
  });

  test("3. normalizeMedString - BID to twice daily", () => {
    expect(normalizeMedString("Lisinopril 10mg BID")).toBe("lisinopril 10 milligram twice daily");
  });

  test("4. normalizeMedString - PO to by mouth", () => {
    expect(normalizeMedString("Metformin PO")).toBe("metformin by mouth");
  });

  test("5. calculateSetF1 - Perfect match", () => {
    const res = calculateSetF1(["A", "B"], ["A", "B"], (g, p) => g === p);
    expect(res.f1).toBe(1);
  });

  test("6. calculateSetF1 - Partial match", () => {
    const res = calculateSetF1(["A", "B"], ["A", "C"], (g, p) => g === p);
    expect(res.precision).toBe(0.5);
    expect(res.recall).toBe(0.5);
    expect(res.f1).toBe(0.5);
  });

  test("7. detectHallucinations - True negative (grounded)", () => {
    const transcript = "The patient has a history of hypertension and takes lisinopril.";
    const count = detectHallucinations(transcript, { diags: ["hypertension"], meds: ["lisinopril"] });
    expect(count).toBe(0);
  });

  test("8. detectHallucinations - True positive (hallucinated)", () => {
    const transcript = "The patient has a history of hypertension.";
    // "diabetes" is not in the transcript
    const count = detectHallucinations(transcript, { diags: ["hypertension", "diabetes"] });
    expect(count).toBe(1);
  });
});
