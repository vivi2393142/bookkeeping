import { InvalidJournalEntryError, UnbalancedJournalEntryError } from "./errors";

export interface BalanceCheckEntry {
  baseAmountMinor: number;
}

/**
 * Enforce Invariant 1 (Double-Entry Conservation):
 * - Must have at least 2 journal legs
 * - Every `baseAmountMinor` must be a finite safe integer
 * - Algebraic sum of `baseAmountMinor` across all legs MUST equal 0
 */
export function validateTransactionBalance(
  entries: readonly BalanceCheckEntry[]
): true {
  if (entries.length < 2) {
    throw new InvalidJournalEntryError(
      `A double-entry transaction requires at least 2 legs, got ${entries.length}`
    );
  }

  let sum = 0;
  for (const entry of entries) {
    if (!Number.isSafeInteger(entry.baseAmountMinor)) {
      throw new InvalidJournalEntryError(
        `baseAmountMinor must be a safe integer, got ${entry.baseAmountMinor}`
      );
    }
    sum += entry.baseAmountMinor;
  }

  if (sum !== 0) {
    throw new UnbalancedJournalEntryError(sum);
  }

  return true;
}
