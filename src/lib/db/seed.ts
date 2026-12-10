import crypto from "node:crypto";
import { sql } from "drizzle-orm";
import { db as defaultDb, type Database } from "./index";
import { accounts, exchangeRates } from "./schema";

/**
 * Seed starter accounts and reference FX rates if the database is empty.
 */
export async function ensureDefaultAccounts(database: Database = defaultDb) {
  const countRow = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(accounts);

  if (Number(countRow[0]?.count ?? 0) > 0) {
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
}
