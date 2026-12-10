export const FX_RATE_SCALE = 1_000_000;

/**
 * Number of decimal places in standard display for each currency.
 * TWD is stored in integer yuan (0 minor decimals per Money Manager convention).
 * JPY & KRW also have 0 minor decimals; USD/GBP/EUR/HKD/CNY/AUD/PHP/THB have 2.
 */
const ZERO_DECIMAL_CURRENCIES = new Set(["TWD", "JPY", "KRW"]);

export function getCurrencyDecimals(currency: string): 0 | 2 {
  return ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase()) ? 0 : 2;
}

export function getCurrencyScale(currency: string): 1 | 100 {
  return getCurrencyDecimals(currency) === 0 ? 1 : 100;
}

/**
 * Convert a human-readable numeric string (e.g. "1,490" or "26.50") to integer minor units
 * without floating-point division/multiplication drift.
 */
export function parseDecimalToMinor(raw: string, currency: string): number {
  const normalized = raw.replace(/,/g, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    throw new Error(`Invalid monetary string: "${raw}"`);
  }

  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  const decimals = getCurrencyDecimals(currency);

  if (decimals === 0) {
    // Round to nearest integer yuan/yen/won
    const whole = Number(wholePart);
    const firstFrac = fracPart.length > 0 ? Number(fracPart[0]) : 0;
    const rounded = firstFrac >= 5 ? whole + 1 : whole;
    return negative ? -rounded : rounded;
  }

  const paddedFrac = (fracPart + "000").slice(0, 3);
  const cents = Number(paddedFrac.slice(0, 2));
  const thirdDigit = Number(paddedFrac[2]);
  let minor = Number(wholePart) * 100 + cents + (thirdDigit >= 5 ? 1 : 0);
  if (negative) {
    minor = -minor;
  }
  return minor;
}

/**
 * Derive scaled FX rate (base TWD per 1 major unit of foreign currency, scaled by 1_000_000)
 * from user-entered TWD integer amount and foreign minor amount.
 */
export function computeFxRateScaled(
  baseTwdAmount: number,
  foreignMinorAmount: number,
  foreignCurrency: string
): number {
  if (foreignCurrency.toUpperCase() === "TWD") {
    return FX_RATE_SCALE;
  }
  if (foreignMinorAmount === 0) {
    throw new Error("Foreign amount cannot be 0 when computing FX rate");
  }
  const scale = getCurrencyScale(foreignCurrency);
  // rate = (|TWD| / (|foreignMinor| / scale)) * FX_RATE_SCALE
  const absTwd = Math.abs(baseTwdAmount);
  const absForeign = Math.abs(foreignMinorAmount);
  return Math.round((absTwd * scale * FX_RATE_SCALE) / absForeign);
}

/**
 * Convert foreign minor amount to integer TWD yuan using a scaled FX rate.
 */
export function convertMinorToBaseTwd(
  foreignMinorAmount: number,
  rateScaled: number,
  foreignCurrency: string
): number {
  if (foreignCurrency.toUpperCase() === "TWD") {
    return foreignMinorAmount;
  }
  const scale = getCurrencyScale(foreignCurrency);
  const sign = foreignMinorAmount < 0 ? -1 : 1;
  const absMinor = Math.abs(foreignMinorAmount);
  const absTwd = Math.round((absMinor * rateScaled) / (scale * FX_RATE_SCALE));
  return sign * absTwd;
}
