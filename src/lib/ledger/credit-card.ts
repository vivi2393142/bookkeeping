export interface StatementCycleResult {
  statementDate: Date;
  paymentDueDate: Date;
  statementMonthKey: string; // YYYY-MM
}

function getDaysInMonthUTC(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

function clampDayUTC(year: number, month0: number, targetDay: number): Date {
  const maxDay = getDaysInMonthUTC(year, month0);
  return new Date(Date.UTC(year, month0, Math.min(targetDay, maxDay)));
}

/**
 * Calculate the credit card statement closing date and payment due date
 * for a given transaction date, with month-end clamping (e.g., 31 -> Feb 28/29).
 *
 * Uses UTC calendar date components to guarantee timezone-independent behavior.
 */
export function calculateCreditCardDates(
  transactionDate: Date,
  closingDay: number,
  dueDay: number
): StatementCycleResult {
  if (closingDay < 1 || closingDay > 31) {
    throw new Error(`Invalid closingDay: ${closingDay}`);
  }
  if (dueDay < 1 || dueDay > 31) {
    throw new Error(`Invalid dueDay: ${dueDay}`);
  }

  const year = transactionDate.getUTCFullYear();
  const month = transactionDate.getUTCMonth();
  const day = transactionDate.getUTCDate();

  const currentClosingDate = clampDayUTC(year, month, closingDay);
  const currentClosingDay = currentClosingDate.getUTCDate();

  let statementYear = year;
  let statementMonth = month;

  if (day > currentClosingDay) {
    statementMonth += 1;
    if (statementMonth > 11) {
      statementMonth = 0;
      statementYear += 1;
    }
  }

  const statementDate = clampDayUTC(statementYear, statementMonth, closingDay);

  let dueYear = statementYear;
  let dueMonth = statementMonth;
  if (dueDay <= closingDay) {
    dueMonth += 1;
    if (dueMonth > 11) {
      dueMonth = 0;
      dueYear += 1;
    }
  }

  const paymentDueDate = clampDayUTC(dueYear, dueMonth, dueDay);
  const statementMonthKey = `${statementYear}-${String(statementMonth + 1).padStart(2, "0")}`;

  return { statementDate, paymentDueDate, statementMonthKey };
}

export interface InstallmentSplitResult {
  periodAmount: number;
  firstPeriodAmount: number;
  totalPeriods: number;
  totalAmount: number;
}

/**
 * Split an installment total into integer period amounts.
 * Any division remainder is absorbed into the first period.
 */
export function splitInstallmentAmounts(
  totalAmount: number,
  totalPeriods: number
): InstallmentSplitResult {
  if (!Number.isSafeInteger(totalAmount) || totalAmount <= 0) {
    throw new Error(`totalAmount must be a positive integer, got ${totalAmount}`);
  }
  if (!Number.isSafeInteger(totalPeriods) || totalPeriods < 2) {
    throw new Error(`totalPeriods must be an integer >= 2, got ${totalPeriods}`);
  }

  const periodAmount = Math.floor(totalAmount / totalPeriods);
  const remainder = totalAmount - periodAmount * totalPeriods;
  const firstPeriodAmount = periodAmount + remainder;

  return {
    periodAmount,
    firstPeriodAmount,
    totalPeriods,
    totalAmount,
  };
}
