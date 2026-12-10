import { describe, expect, it } from "vitest";
import { validateTransactionBalance } from "../balance";
import {
  InvalidJournalEntryError,
  UnbalancedJournalEntryError,
} from "../errors";
import {
  computeFxRateScaled,
  convertMinorToBaseTwd,
  parseDecimalToMinor,
} from "../money";

describe("validateTransactionBalance", () => {
  it("accepts balanced 2-leg and 3-leg entries", () => {
    expect(
      validateTransactionBalance([
        { baseAmountMinor: 1200 },
        { baseAmountMinor: -1200 },
      ])
    ).toBe(true);

    expect(
      validateTransactionBalance([
        { baseAmountMinor: 400 },
        { baseAmountMinor: 800 },
        { baseAmountMinor: -1200 },
      ])
    ).toBe(true);
  });

  it("rejects fewer than 2 legs or non-integer amounts", () => {
    expect(() => validateTransactionBalance([])).toThrow(
      InvalidJournalEntryError
    );
    expect(() =>
      validateTransactionBalance([{ baseAmountMinor: 0 }])
    ).toThrow(InvalidJournalEntryError);
    expect(() =>
      validateTransactionBalance([
        { baseAmountMinor: 10.5 },
        { baseAmountMinor: -10.5 },
      ])
    ).toThrow(InvalidJournalEntryError);
  });

  it("rejects unbalanced entries with UnbalancedJournalEntryError", () => {
    expect(() =>
      validateTransactionBalance([
        { baseAmountMinor: 1000 },
        { baseAmountMinor: -900 },
      ])
    ).toThrow(UnbalancedJournalEntryError);
  });
});

describe("money helpers", () => {
  it("parses TWD and foreign currencies to integer minor units", () => {
    expect(parseDecimalToMinor("1,490", "TWD")).toBe(1490);
    expect(parseDecimalToMinor("15.093", "TWD")).toBe(15);
    expect(parseDecimalToMinor("3.87", "HKD")).toBe(387);
    expect(parseDecimalToMinor("2,500", "JPY")).toBe(2500);
  });

  it("computes and applies scaled FX rates cleanly", () => {
    // 550 TWD for 2500 JPY => 0.22 TWD/JPY => 220_000 scaled
    const rate = computeFxRateScaled(550, 2500, "JPY");
    expect(rate).toBe(220_000);
    expect(convertMinorToBaseTwd(2500, rate, "JPY")).toBe(550);

    // 100 USD (10_000 cents) = 3,250 TWD => 32.5 TWD/USD => 32_500_000 scaled
    const usdRate = computeFxRateScaled(3250, 10000, "USD");
    expect(usdRate).toBe(32_500_000);
    expect(convertMinorToBaseTwd(-10000, usdRate, "USD")).toBe(-3250);
  });
});
