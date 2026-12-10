import type { AmortizationType } from "@/lib/db/schema";

export interface LoanScheduleInput {
  principalAmount: number;
  /** Annual interest rate in basis points (e.g. 215 = 2.15%). */
  annualInterestRateBps: number;
  totalPeriods: number;
  amortizationType: AmortizationType;
}

export interface LoanPeriodEntry {
  period: number;
  principalPaid: number;
  interestPaid: number;
  totalPayment: number;
  remainingPrincipal: number;
}

/**
 * Generate a deterministic integer-only loan amortization schedule.
 * For INSTALLMENT and EQUAL_PRINCIPAL, the final period absorbs rounding
 * remainders so SUM(principalPaid) === principalAmount.
 */
export function calculateLoanSchedule(
  input: LoanScheduleInput
): LoanPeriodEntry[] {
  const {
    principalAmount,
    annualInterestRateBps,
    totalPeriods,
    amortizationType,
  } = input;

  if (!Number.isSafeInteger(principalAmount) || principalAmount <= 0) {
    throw new Error("principalAmount must be a positive integer");
  }
  if (!Number.isSafeInteger(annualInterestRateBps) || annualInterestRateBps < 0) {
    throw new Error("annualInterestRateBps must be a non-negative integer");
  }
  if (!Number.isSafeInteger(totalPeriods) || totalPeriods <= 0) {
    throw new Error("totalPeriods must be a positive integer");
  }

  const monthlyRate = annualInterestRateBps / 10_000 / 12;
  const schedule: LoanPeriodEntry[] = [];
  let remaining = principalAmount;

  if (amortizationType === "REVOLVING") {
    for (let period = 1; period <= totalPeriods; period++) {
      const interestPaid = Math.round(remaining * monthlyRate);
      schedule.push({
        period,
        principalPaid: 0,
        interestPaid,
        totalPayment: interestPaid,
        remainingPrincipal: remaining,
      });
    }
    return schedule;
  }

  if (amortizationType === "EQUAL_PRINCIPAL") {
    const basePrincipal = Math.floor(principalAmount / totalPeriods);
    for (let period = 1; period <= totalPeriods; period++) {
      const interestPaid = Math.round(remaining * monthlyRate);
      const principalPaid =
        period === totalPeriods ? remaining : basePrincipal;
      remaining -= principalPaid;
      schedule.push({
        period,
        principalPaid,
        interestPaid,
        totalPayment: principalPaid + interestPaid,
        remainingPrincipal: remaining,
      });
    }
    return schedule;
  }

  // INSTALLMENT (Fixed PMT)
  const pmt =
    monthlyRate === 0
      ? Math.round(principalAmount / totalPeriods)
      : Math.round(
          (principalAmount *
            (monthlyRate * Math.pow(1 + monthlyRate, totalPeriods))) /
            (Math.pow(1 + monthlyRate, totalPeriods) - 1)
        );

  for (let period = 1; period <= totalPeriods; period++) {
    const interestPaid = Math.round(remaining * monthlyRate);
    if (period === totalPeriods) {
      const principalPaid = remaining;
      remaining = 0;
      schedule.push({
        period,
        principalPaid,
        interestPaid,
        totalPayment: principalPaid + interestPaid,
        remainingPrincipal: 0,
      });
    } else {
      const principalPaid = Math.min(remaining, Math.max(0, pmt - interestPaid));
      remaining -= principalPaid;
      schedule.push({
        period,
        principalPaid,
        interestPaid,
        totalPayment: principalPaid + interestPaid,
        remainingPrincipal: remaining,
      });
    }
  }

  return schedule;
}
