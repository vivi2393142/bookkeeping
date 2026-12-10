import { describe, expect, it } from "vitest";
import {
  calculateCreditCardDates,
  splitInstallmentAmounts,
} from "../credit-card";
import { calculateLoanSchedule } from "../loan";

describe("calculateCreditCardDates", () => {
  it("clamps closingDay=31 to Feb 29 on leap year 2024", () => {
    const res = calculateCreditCardDates(
      new Date(Date.UTC(2024, 1, 29)),
      31,
      15
    );
    expect(res.statementDate.toISOString().slice(0, 10)).toBe("2024-02-29");
    expect(res.paymentDueDate.toISOString().slice(0, 10)).toBe("2024-03-15");
    expect(res.statementMonthKey).toBe("2024-02");
  });

  it("clamps closingDay=31 to Feb 28 on non-leap year 2025", () => {
    const res = calculateCreditCardDates(
      new Date(Date.UTC(2025, 1, 10)),
      31,
      15
    );
    expect(res.statementDate.toISOString().slice(0, 10)).toBe("2025-02-28");
    expect(res.paymentDueDate.toISOString().slice(0, 10)).toBe("2025-03-15");
  });

  it("rolls transactions after closingDay into next statement cycle", () => {
    const res = calculateCreditCardDates(
      new Date(Date.UTC(2025, 2, 20)),
      15,
      5
    );
    expect(res.statementDate.toISOString().slice(0, 10)).toBe("2025-04-15");
    expect(res.paymentDueDate.toISOString().slice(0, 10)).toBe("2025-05-05");
  });
});

describe("splitInstallmentAmounts", () => {
  it("absorbs remainder into firstPeriodAmount", () => {
    const split = splitInstallmentAmounts(10_000, 3);
    expect(split.periodAmount).toBe(3333);
    expect(split.firstPeriodAmount).toBe(3334);
    expect(split.firstPeriodAmount + split.periodAmount * 2).toBe(10_000);
  });
});

describe("calculateLoanSchedule", () => {
  it("balances INSTALLMENT principal across all periods with zero remainder", () => {
    const schedule = calculateLoanSchedule({
      principalAmount: 1_000_000,
      annualInterestRateBps: 215,
      totalPeriods: 12,
      amortizationType: "INSTALLMENT",
    });

    expect(schedule).toHaveLength(12);
    const totalPrincipal = schedule.reduce((s, p) => s + p.principalPaid, 0);
    expect(totalPrincipal).toBe(1_000_000);
    expect(schedule[11]?.remainingPrincipal).toBe(0);
  });

  it("balances EQUAL_PRINCIPAL across all periods", () => {
    const schedule = calculateLoanSchedule({
      principalAmount: 100_000,
      annualInterestRateBps: 240,
      totalPeriods: 3,
      amortizationType: "EQUAL_PRINCIPAL",
    });

    expect(schedule[0]?.principalPaid).toBe(33_333);
    expect(schedule[2]?.principalPaid).toBe(33_334);
    expect(schedule[2]?.remainingPrincipal).toBe(0);
  });

  it("computes interest-only for REVOLVING loans", () => {
    const schedule = calculateLoanSchedule({
      principalAmount: 120_000,
      annualInterestRateBps: 1200, // 12% => 1% monthly
      totalPeriods: 3,
      amortizationType: "REVOLVING",
    });

    expect(schedule[0]?.principalPaid).toBe(0);
    expect(schedule[0]?.interestPaid).toBe(1200);
    expect(schedule[2]?.remainingPrincipal).toBe(120_000);
  });
});
