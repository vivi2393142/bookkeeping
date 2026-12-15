import crypto from "node:crypto";
import { inArray } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db as defaultDb, type Database } from "@/lib/db";
import {
  accounts,
  arRecords,
  counterparties,
  journalEntries,
  transactions,
  type AccountSubtype,
  type AccountType,
} from "@/lib/db/schema";
import { validateTransactionBalance } from "@/lib/ledger/balance";
import {
  computeFxRateScaled,
  FX_RATE_SCALE,
  parseDecimalToMinor,
} from "@/lib/ledger/money";

export interface RawMmRow {
  excelDate: number;
  postedAt: string;
  asset: string;
  category: string;
  subCategory: string;
  content: string;
  ntdRaw: string;
  txType: string;
  tagsRaw: string;
  memo: string;
  amountRaw: string;
  currency: string;
  asset2: string;
}

export interface ParsedAccountDef {
  name: string;
  type: AccountType;
  subtype: AccountSubtype | null;
  currency: string;
  includeInTotal: boolean;
  parentName?: string;
}

export interface ImportPreviewSummary {
  totalRows: number;
  pairedTransfers: number;
  unpairedTransfers: number;
  expenses: number;
  incomes: number;
  balanceAdjustments: number;
  openArCount: number;
  settledArCount: number;
  accountsDetected: ParsedAccountDef[];
  currencies: string[];
  dateRange: { min: string; max: string } | null;
}

function excelSerialToIso(serial: number): string {
  // Excel epoch: 1899-12-30 UTC
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString();
}

function guessAccountDef(name: string, currency: string): ParsedAccountDef {
  const lower = name.toLowerCase();
  let resolvedCurrency = currency;
  if (lower.includes("gbp") || name === "英鎊") resolvedCurrency = "GBP";
  else if (lower.includes("jpy") || name.includes("日幣")) resolvedCurrency = "JPY";
  else if (lower.includes("hkd") || name === "港幣") resolvedCurrency = "HKD";
  else if (name === "人民幣") resolvedCurrency = "CNY";

  if (
    name === "現金" ||
    ["英鎊", "泰銖", "美金", "peso", "hkd", "日幣", "韓元", "歐元", "澳幣", "🏠"].includes(
      lower
    )
  ) {
    return { name, type: "ASSET", subtype: "CASH", currency: resolvedCurrency, includeInTotal: true };
  }
  if (name === "AP") {
    return { name, type: "LIABILITY", subtype: "LOAN", currency: resolvedCurrency, includeInTotal: true };
  }
  if (name.includes("AR") || name.includes("收款")) {
    return { name, type: "ASSET", subtype: "RECEIVABLE", currency: resolvedCurrency, includeInTotal: true };
  }
  if (
    name.includes("信用卡") ||
    name.includes("玫瑰卡") ||
    name.includes("吉鶴卡") ||
    name.includes("附卡") ||
    ["@gogo", "flygo"].includes(lower)
  ) {
    return { name, type: "LIABILITY", subtype: "CREDIT_CARD", currency: resolvedCurrency, includeInTotal: true };
  }
  if (
    name.includes("留學貸") ||
    name.includes("貸款") ||
    name === "媽媽預備金" ||
    name.includes("待繳學費")
  ) {
    return { name, type: "LIABILITY", subtype: "LOAN", currency: resolvedCurrency, includeInTotal: true };
  }
  if (
    name.includes("證券") ||
    name.includes("基富通") ||
    name.includes("大戶投") ||
    name.includes("投資")
  ) {
    return { name, type: "ASSET", subtype: "INVESTMENT", currency: resolvedCurrency, includeInTotal: true };
  }
  if (
    name.includes("LINE Pay") ||
    name.includes("街口") ||
    name.includes("街立存") ||
    name.includes("悠遊卡")
  ) {
    return { name, type: "ASSET", subtype: "E_WALLET", currency: resolvedCurrency, includeInTotal: true };
  }
  if (name.includes("定存")) {
    return { name, type: "ASSET", subtype: "TIME_DEPOSIT", currency: resolvedCurrency, includeInTotal: true };
  }
  if (
    name.includes("押金") ||
    name.includes("農會") ||
    name.includes("郵局") ||
    name.includes("公積金") ||
    name.includes("旅遊基金") ||
    name.includes("法荷") ||
    name === "港幣" ||
    name === "人民幣"
  ) {
    return { name, type: "ASSET", subtype: "OTHER", currency: resolvedCurrency, includeInTotal: true };
  }
  return { name, type: "ASSET", subtype: "BANK", currency: resolvedCurrency, includeInTotal: true };
}

function normalizeCell(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

/**
 * Parse a Money Manager 12-column .xlsx buffer into normalized rows.
 */
export function parseMoneyManagerWorkbook(buffer: Buffer | Uint8Array): RawMmRow[] {
  const wb = XLSX.read(buffer, { type: "buffer" });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("Workbook contains no sheets");
  }
  const sheet = wb.Sheets[firstSheetName]!;
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
  });

  if (matrix.length < 2) {
    return [];
  }

  const rows: RawMmRow[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const r = matrix[i];
    if (!r || r.length === 0) continue;

    const excelDateNum = Number(r[0]);
    if (!Number.isFinite(excelDateNum) || excelDateNum <= 0) continue;

    const txType = normalizeCell(r[6]);
    if (!txType) continue;

    rows.push({
      excelDate: excelDateNum,
      postedAt: excelSerialToIso(excelDateNum),
      asset: normalizeCell(r[1]),
      category: normalizeCell(r[2]),
      subCategory: normalizeCell(r[3]),
      content: normalizeCell(r[4]),
      ntdRaw: normalizeCell(r[5]),
      txType,
      tagsRaw: normalizeCell(r[7]),
      memo: normalizeCell(r[8]),
      amountRaw: normalizeCell(r[9]),
      currency: normalizeCell(r[10]) || "TWD",
      asset2: normalizeCell(r[11]),
    });
  }

  return rows;
}

function normalizeCurrencyCode(code: string): string {
  const upper = code.trim().toUpperCase();
  return upper === "NTD" || upper === "" ? "TWD" : upper;
}

function pairTransfers(rows: RawMmRow[]) {
  const outBucket = new Map<string, RawMmRow[]>();
  const inRows: RawMmRow[] = [];
  const otherRows: RawMmRow[] = [];

  for (const row of rows) {
    if (row.txType === "轉帳到") {
      // Note: in Money Manager xlsx, col[1] is source, col[2] is destination!
      const key = `${row.excelDate}|${row.ntdRaw}|${row.asset}|${row.category}`;
      const list = outBucket.get(key) ?? [];
      list.push(row);
      outBucket.set(key, list);
    } else if (row.txType === "轉帳入") {
      inRows.push(row);
    } else {
      otherRows.push(row);
    }
  }

  const paired: Array<{ outRow: RawMmRow; inRow: RawMmRow }> = [];
  const unpairedIn: RawMmRow[] = [];

  for (const inRow of inRows) {
    // For "轉帳入", col[1] is destination, col[2] is source!
    const matchKey = `${inRow.excelDate}|${inRow.ntdRaw}|${inRow.category}|${inRow.asset}`;
    const candidates = outBucket.get(matchKey);
    if (candidates && candidates.length > 0) {
      const outRow = candidates.shift()!;
      paired.push({ outRow, inRow });
    } else {
      unpairedIn.push(inRow);
    }
  }

  const unpairedOut: RawMmRow[] = [];
  for (const list of outBucket.values()) {
    for (const item of list) {
      unpairedOut.push(item);
    }
  }

  return { paired, unpairedOut, unpairedIn, otherRows };
}

/**
 * Generate a preview summary without writing to the database.
 */
export function previewMoneyManagerImport(
  buffer: Buffer | Uint8Array
): ImportPreviewSummary {
  const rows = parseMoneyManagerWorkbook(buffer);
  const { paired, unpairedOut, unpairedIn, otherRows } = pairTransfers(rows);

  const assetMap = new Map<string, ParsedAccountDef>();
  const currencies = new Set<string>();

  let expenses = 0;
  let incomes = 0;
  let balanceAdjustments = 0;
  let openArCount = 0;
  let settledArCount = 0;

  const ensureAsset = (name: string, currency: string) => {
    if (!name) return;
    if (!assetMap.has(name)) {
      assetMap.set(name, guessAccountDef(name, normalizeCurrencyCode(currency)));
    }
  };

  for (const r of rows) {
    currencies.add(normalizeCurrencyCode(r.currency));
    ensureAsset(r.asset, r.currency);
    if (r.txType === "轉帳到" || r.txType === "轉帳入") {
      ensureAsset(r.category, r.currency);
    }
  }

  for (const { outRow } of paired) {
    const isAr =
      outRow.asset.includes("AR") ||
      outRow.category.includes("AR") ||
      outRow.asset.includes("收款") ||
      outRow.category.includes("收款");
    if (isAr) {
      if (outRow.content.toLowerCase().startsWith("x")) openArCount++;
      else if (outRow.content.toLowerCase().startsWith("v")) settledArCount++;
    }
  }

  for (const r of otherRows) {
    if (r.txType === "支出") expenses++;
    else if (r.txType === "收入") incomes++;
    else if (r.txType === "結餘上升" || r.txType === "結餘下跌") balanceAdjustments++;
  }

  const dates = rows.map((r) => r.postedAt).sort();

  return {
    totalRows: rows.length,
    pairedTransfers: paired.length,
    unpairedTransfers: unpairedOut.length + unpairedIn.length,
    expenses,
    incomes,
    balanceAdjustments,
    openArCount,
    settledArCount,
    accountsDetected: Array.from(assetMap.values()),
    currencies: Array.from(currencies).sort(),
    dateRange:
      dates.length > 0
        ? { min: dates[0]!.slice(0, 10), max: dates[dates.length - 1]!.slice(0, 10) }
        : null,
  };
}

export interface ExecuteImportResult {
  accountsCreated: number;
  transactionsCreated: number;
  skippedCount: number;
  journalEntriesCreated: number;
  arRecordsCreated: number;
  pairedTransfersCount: number;
}

function buildTxFingerprint(
  postedAt: string,
  description: string,
  legs: Array<{ accountId: string; baseAmountMinor: number }>
): string {
  const legSig = legs
    .map((l) => `${l.accountId}:${l.baseAmountMinor}`)
    .sort()
    .join(",");
  return `${postedAt.slice(0, 16)}|${description.trim()}|${legSig}`;
}

/**
 * Execute a full or incremental (patch) Money Manager .xlsx import inside an atomic DB transaction.
 * Preserves every row as a balanced double-entry transaction.
 */
export async function executeMoneyManagerImport(
  buffer: Buffer | Uint8Array,
  database: Database = defaultDb,
  accountOverrides?: Record<string, Partial<ParsedAccountDef>>,
  options?: { incremental?: boolean }
): Promise<ExecuteImportResult> {
  const rows = parseMoneyManagerWorkbook(buffer);
  const { paired, unpairedOut, unpairedIn, otherRows } = pairTransfers(rows);

  const existingAccounts = await database.select().from(accounts);
  const existingById = new Map(existingAccounts.map((a) => [a.id, a]));
  const accountIdByKey = new Map<string, string>();
  const accountsToInsert: Array<typeof accounts.$inferInsert> = [];

  for (const acc of existingAccounts) {
    if (acc.type === "ASSET" || acc.type === "LIABILITY") {
      accountIdByKey.set(`ASSET_OR_LIAB:${acc.name}`, acc.id);
    } else if (acc.type === "EQUITY") {
      accountIdByKey.set(`EQUITY:${acc.name}`, acc.id);
    } else if (acc.type === "EXPENSE" || acc.type === "INCOME") {
      if (acc.parentId) {
        const parentName = existingById.get(acc.parentId)?.name ?? "";
        accountIdByKey.set(`${acc.type}:${parentName}:${acc.name}`, acc.id);
      } else {
        accountIdByKey.set(`${acc.type}:${acc.name}`, acc.id);
        accountIdByKey.set(`${acc.type}:${acc.name}:`, acc.id);
      }
    }
  }

  const getOrCreateAccount = (
    key: string,
    def: ParsedAccountDef
  ): string => {
    const existing = accountIdByKey.get(key);
    if (existing) return existing;

    const id = crypto.randomUUID();
    accountIdByKey.set(key, id);

    let parentId: string | null = null;
    if (def.parentName) {
      parentId = getOrCreateAccount(`${def.type}:${def.parentName}:`, {
        name: def.parentName,
        type: def.type,
        subtype: null,
        currency: "TWD",
        includeInTotal: true,
      });
    }

    accountsToInsert.push({
      id,
      parentId,
      name: def.name,
      type: def.type,
      subtype: def.subtype,
      currency: def.currency,
      includeInTotal: def.includeInTotal,
    });
    return id;
  };

  // Equity account for balance adjustments (結餘上升 / 結餘下跌)
  const equityAdjAccountId = getOrCreateAccount("EQUITY:開帳與結餘調整", {
    name: "開帳與結餘調整",
    type: "EQUITY",
    subtype: null,
    currency: "TWD",
    includeInTotal: true,
  });

  // Default historical counterparty for x-marked AR items (reuse if already exists)
  const existingCounterparty = await database
    .select({ id: counterparties.id })
    .from(counterparties)
    .where(inArray(counterparties.name, ["歷史未結代墊", "歷史未結代墊 (待整理)"]))
    .limit(1);
  const defaultCounterpartyId =
    existingCounterparty[0]?.id ?? crypto.randomUUID();
  let needsDefaultCounterparty = false;

  const txRows: Array<typeof transactions.$inferInsert> = [];
  const entryRows: Array<typeof journalEntries.$inferInsert> = [];
  const arRows: Array<typeof arRecords.$inferInsert> = [];
  let skippedCount = 0;

  const existingFingerprintCounts = new Map<string, number>();
  if (options?.incremental) {
    const [existingTxs, existingEntries] = await Promise.all([
      database
        .select({
          id: transactions.id,
          postedAt: transactions.postedAt,
          description: transactions.description,
        })
        .from(transactions),
      database
        .select({
          transactionId: journalEntries.transactionId,
          accountId: journalEntries.accountId,
          baseAmountMinor: journalEntries.baseAmountMinor,
        })
        .from(journalEntries),
    ]);
    const entriesByTx = new Map<
      string,
      Array<{ accountId: string; baseAmountMinor: number }>
    >();
    for (const e of existingEntries) {
      const list = entriesByTx.get(e.transactionId) ?? [];
      list.push({ accountId: e.accountId, baseAmountMinor: e.baseAmountMinor });
      entriesByTx.set(e.transactionId, list);
    }
    for (const tx of existingTxs) {
      const legs = entriesByTx.get(tx.id) ?? [];
      const fp = buildTxFingerprint(tx.postedAt, tx.description, legs);
      existingFingerprintCounts.set(fp, (existingFingerprintCounts.get(fp) ?? 0) + 1);
    }
  }

  const buildAmounts = (row: RawMmRow) => {
    const currency = normalizeCurrencyCode(row.currency);
    const baseTwd = parseDecimalToMinor(row.ntdRaw || row.amountRaw || "0", "TWD");
    const origMinor = parseDecimalToMinor(row.amountRaw || row.ntdRaw || "0", currency);
    const rateScaled =
      currency === "TWD" || origMinor === 0
        ? FX_RATE_SCALE
        : computeFxRateScaled(baseTwd, origMinor, currency);
    return { currency, baseTwd, origMinor, rateScaled };
  };

  const addTx = (
    postedAt: string,
    description: string,
    memo: string | null,
    legs: Array<{
      accountId: string;
      amount: number;
      currency: string;
      rateScaled: number;
      baseAmountMinor: number;
      isOpenAr?: boolean;
      isSettledAr?: boolean;
    }>
  ) => {
    validateTransactionBalance(legs);
    const normalizedDesc = description || "(無摘要)";
    if (options?.incremental) {
      const fp = buildTxFingerprint(postedAt, normalizedDesc, legs);
      const count = existingFingerprintCounts.get(fp) ?? 0;
      if (count > 0) {
        existingFingerprintCounts.set(fp, count - 1);
        skippedCount++;
        return;
      }
    }
    const txId = crypto.randomUUID();
    txRows.push({
      id: txId,
      postedAt,
      description: normalizedDesc,
      memo,
      tags: "[]",
      status: "POSTED",
      source: "IMPORT_XLSX",
    });

    for (const leg of legs) {
      const entryId = crypto.randomUUID();
      entryRows.push({
        id: entryId,
        transactionId: txId,
        accountId: leg.accountId,
        amount: leg.amount,
        currency: leg.currency,
        exchangeRateScaled: leg.rateScaled,
        baseAmountMinor: leg.baseAmountMinor,
      });

      if (leg.isOpenAr && leg.baseAmountMinor > 0) {
        needsDefaultCounterparty = true;
        arRows.push({
          id: crypto.randomUUID(),
          journalEntryId: entryId,
          counterpartyId: defaultCounterpartyId,
          originalAmount: leg.baseAmountMinor,
          status: "OPEN",
        });
      }
    }
  };

  const resolveAssetAccount = (name: string, currency: string): string => {
    const cleanName = name.trim() || "未指定帳戶";
    const baseDef = guessAccountDef(cleanName, currency);
    const override = accountOverrides?.[cleanName];
    const merged: ParsedAccountDef = { ...baseDef, ...override };
    return getOrCreateAccount(`ASSET_OR_LIAB:${cleanName}`, merged);
  };

  // 1. Paired transfers
  for (const { outRow } of paired) {
    const { currency, baseTwd, origMinor, rateScaled } = buildAmounts(outRow);
    if (baseTwd === 0 && origMinor === 0) continue;

    const fromAccId = resolveAssetAccount(outRow.asset, currency);
    const toAccId = resolveAssetAccount(outRow.category, currency);
    const isToAr =
      outRow.category.includes("AR") || outRow.category.includes("收款");
    const isOpenAr =
      isToAr && outRow.content.toLowerCase().startsWith("x");

    addTx(outRow.postedAt, outRow.content || `轉帳至 ${outRow.category}`, outRow.memo || null, [
      {
        accountId: toAccId,
        amount: origMinor,
        currency,
        rateScaled,
        baseAmountMinor: baseTwd,
        isOpenAr,
      },
      {
        accountId: fromAccId,
        amount: -origMinor,
        currency,
        rateScaled,
        baseAmountMinor: -baseTwd,
      },
    ]);
  }

  // 2. Unpaired transfers (if any)
  for (const row of [...unpairedOut, ...unpairedIn]) {
    const { currency, baseTwd, origMinor, rateScaled } = buildAmounts(row);
    if (baseTwd === 0 && origMinor === 0) continue;
    const isOut = row.txType === "轉帳到";
    const fromName = isOut ? row.asset : row.category;
    const toName = isOut ? row.category : row.asset;
    const fromAccId = resolveAssetAccount(fromName, currency);
    const toAccId = resolveAssetAccount(toName, currency);

    addTx(row.postedAt, row.content || `轉帳 ${fromName} -> ${toName}`, row.memo || null, [
      { accountId: toAccId, amount: origMinor, currency, rateScaled, baseAmountMinor: baseTwd },
      { accountId: fromAccId, amount: -origMinor, currency, rateScaled, baseAmountMinor: -baseTwd },
    ]);
  }

  // 3. Expenses, Incomes, Balance Adjustments
  for (const row of otherRows) {
    const { currency, baseTwd, origMinor, rateScaled } = buildAmounts(row);
    if (baseTwd === 0 && origMinor === 0) continue;

    const assetAccId = resolveAssetAccount(row.asset, currency);

    if (row.txType === "支出") {
      const hasDistinctSub =
        Boolean(row.subCategory) && row.subCategory !== row.category;
      const catName =
        (hasDistinctSub ? row.subCategory : row.category) || "未分類支出";
      const parentName = hasDistinctSub && row.category ? row.category : undefined;
      const expAccId = getOrCreateAccount(
        `EXPENSE:${row.category}:${hasDistinctSub ? row.subCategory : ""}`,
        {
          name: catName,
          type: "EXPENSE",
          subtype: null,
          currency: "TWD",
          includeInTotal: true,
          ...(parentName ? { parentName } : {}),
        }
      );

      addTx(row.postedAt, row.content || catName, row.memo || null, [
        { accountId: expAccId, amount: baseTwd, currency: "TWD", rateScaled: FX_RATE_SCALE, baseAmountMinor: baseTwd },
        { accountId: assetAccId, amount: -origMinor, currency, rateScaled, baseAmountMinor: -baseTwd },
      ]);
    } else if (row.txType === "收入") {
      const hasDistinctSub =
        Boolean(row.subCategory) && row.subCategory !== row.category;
      const catName =
        (hasDistinctSub ? row.subCategory : row.category) || "未分類收入";
      const parentName = hasDistinctSub && row.category ? row.category : undefined;
      const incAccId = getOrCreateAccount(
        `INCOME:${row.category}:${hasDistinctSub ? row.subCategory : ""}`,
        {
          name: catName,
          type: "INCOME",
          subtype: null,
          currency: "TWD",
          includeInTotal: true,
          ...(parentName ? { parentName } : {}),
        }
      );

      addTx(row.postedAt, row.content || catName, row.memo || null, [
        { accountId: assetAccId, amount: origMinor, currency, rateScaled, baseAmountMinor: baseTwd },
        { accountId: incAccId, amount: -baseTwd, currency: "TWD", rateScaled: FX_RATE_SCALE, baseAmountMinor: -baseTwd },
      ]);
    } else if (row.txType === "結餘上升") {
      addTx(row.postedAt, row.content || "結餘上升調整", row.memo || null, [
        { accountId: assetAccId, amount: origMinor, currency, rateScaled, baseAmountMinor: baseTwd },
        { accountId: equityAdjAccountId, amount: -baseTwd, currency: "TWD", rateScaled: FX_RATE_SCALE, baseAmountMinor: -baseTwd },
      ]);
    } else if (row.txType === "結餘下跌") {
      addTx(row.postedAt, row.content || "結餘下跌調整", row.memo || null, [
        { accountId: equityAdjAccountId, amount: baseTwd, currency: "TWD", rateScaled: FX_RATE_SCALE, baseAmountMinor: baseTwd },
        { accountId: assetAccId, amount: -origMinor, currency, rateScaled, baseAmountMinor: -baseTwd },
      ]);
    }
  }

  // Batch insert inside a single atomic transaction
  await database.transaction(async (tx) => {
    for (let i = 0; i < accountsToInsert.length; i += 100) {
      await tx.insert(accounts).values(accountsToInsert.slice(i, i + 100));
    }
    if (needsDefaultCounterparty) {
      await tx
        .insert(counterparties)
        .values({ id: defaultCounterpartyId, name: "歷史未結代墊" })
        .onConflictDoNothing();
    }
    for (let i = 0; i < txRows.length; i += 200) {
      await tx.insert(transactions).values(txRows.slice(i, i + 200));
    }
    for (let i = 0; i < entryRows.length; i += 200) {
      await tx.insert(journalEntries).values(entryRows.slice(i, i + 200));
    }
    for (let i = 0; i < arRows.length; i += 200) {
      await tx.insert(arRecords).values(arRows.slice(i, i + 200));
    }
  });

  return {
    accountsCreated: accountsToInsert.length,
    transactionsCreated: txRows.length,
    skippedCount,
    journalEntriesCreated: entryRows.length,
    arRecordsCreated: arRows.length,
    pairedTransfersCount: paired.length,
  };
}
