import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db as defaultDb, type Database } from "./index";
import { accounts, exchangeRates, ingestRules } from "./schema";

export async function ensureDefaultIngestRules(database: Database = defaultDb) {
  const countRow = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(ingestRules);

  if (Number(countRow[0]?.count ?? 0) > 0) {
    return;
  }

  await database.insert(ingestRules).values([
    {
      id: crypto.randomUUID(),
      name: "銀行通用消費通知（含商家＋金額）",
      sourcePattern: "*",
      regexPattern: "在\\s*(.+?)\\s*消費(?:新台幣|NT\\$?|TWD)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*元?",
      merchantGroup: 1,
      amountGroup: 2,
      accountGroup: null,
      priority: 10,
      isEnabled: true,
    },
    {
      id: crypto.randomUUID(),
      name: "LINE Pay 付款通知",
      sourcePattern: "line_pay,line,*",
      regexPattern: "付款\\s*(?:NT\\$?|新台幣)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*元?\\s*於\\s*(.+)",
      amountGroup: 1,
      merchantGroup: 2,
      accountGroup: null,
      priority: 20,
      isEnabled: true,
    },
    {
      id: crypto.randomUUID(),
      name: "Apple Pay / 錢包（商家＋金額）",
      sourcePattern: "apple_pay,apple_wallet,wallet,*",
      regexPattern: "^(.+?)\\s+(?:NT\\$?|新台幣|TWD)\\s*([\\d,]+(?:\\.\\d+)?)\\s*元?$",
      merchantGroup: 1,
      amountGroup: 2,
      accountGroup: null,
      priority: 30,
      isEnabled: true,
    },
  ]);
}

let defaultAccountsSeeded = false;

/**
 * Seed starter accounts and reference FX rates if the database is empty.
 */
export async function ensureDefaultAccounts(database: Database = defaultDb) {
  if (database === defaultDb && defaultAccountsSeeded) {
    return;
  }

  const countRow = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(accounts);

  if (Number(countRow[0]?.count ?? 0) > 0) {
    if (database === defaultDb) defaultAccountsSeeded = true;
    return;
  }

  const starterAccounts: Array<typeof accounts.$inferInsert> = [
    { id: crypto.randomUUID(), name: "現金", type: "ASSET", subtype: "CASH", currency: "TWD", includeInTotal: true, sortOrder: 1 },
    { id: crypto.randomUUID(), name: "台新Richart", type: "ASSET", subtype: "BANK", currency: "TWD", includeInTotal: true, sortOrder: 2 },
    { id: crypto.randomUUID(), name: "AR", type: "ASSET", subtype: "RECEIVABLE", currency: "TWD", includeInTotal: true, sortOrder: 3 },
    { id: crypto.randomUUID(), name: "台新@GoGo", type: "LIABILITY", subtype: "CREDIT_CARD", currency: "TWD", includeInTotal: true, sortOrder: 4 },
    { id: crypto.randomUUID(), name: "食", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 10 },
    { id: crypto.randomUUID(), name: "行", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 11 },
    { id: crypto.randomUUID(), name: "樂", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 12 },
    { id: crypto.randomUUID(), name: "生活用品", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 13 },
    { id: crypto.randomUUID(), name: "社交", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 14 },
    { id: crypto.randomUUID(), name: "醫療", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 15 },
    { id: crypto.randomUUID(), name: "住", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 16 },
    { id: crypto.randomUUID(), name: "其他", type: "EXPENSE", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 17 },
    { id: crypto.randomUUID(), name: "薪水", type: "INCOME", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 20 },
    { id: crypto.randomUUID(), name: "其他收入", type: "INCOME", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 21 },
    { id: crypto.randomUUID(), name: "開帳與結餘調整", type: "EQUITY", subtype: null, currency: "TWD", includeInTotal: true, sortOrder: 30 },
  ];

  await database.insert(accounts).values(starterAccounts);

  await database
    .insert(exchangeRates)
    .values([
      { currency: "USD", rateScaled: 32_500_000, source: "MANUAL" },
      { currency: "JPY", rateScaled: 215_000, source: "MANUAL" },
      { currency: "GBP", rateScaled: 41_200_000, source: "MANUAL" },
      { currency: "EUR", rateScaled: 34_500_000, source: "MANUAL" },
      { currency: "HKD", rateScaled: 4_180_000, source: "MANUAL" },
    ])
    .onConflictDoNothing();

  await ensureDefaultIngestRules(database);
}
