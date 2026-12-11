import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { processIngestRequest } from "@/lib/ingest/service";
import {
  convertExpenseToAr,
  getOpenArByCounterparty,
  settleArRecords,
} from "../ar-service";
import { calculateCreditCardDates } from "../credit-card";
import { computeFxRateScaled } from "../money";
import { getNetWorthSummary, recordTransaction } from "../service";

describe("Daily Real-Life Bookkeeping Scenarios (E2E)", () => {
  let dbPath: string;
  let client: ReturnType<typeof createClient>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    dbPath = path.join(
      os.tmpdir(),
      `daily-scenarios-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    client = createClient({ url: `file:${dbPath}` });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });

    await db.insert(schema.accounts).values([
      { id: "acc-cash", name: "現金", type: "ASSET", subtype: "CASH", currency: "TWD", includeInTotal: true, sortOrder: 1 },
      { id: "acc-bank", name: "台新Richart", type: "ASSET", subtype: "BANK", currency: "TWD", includeInTotal: true, sortOrder: 2 },
      { id: "acc-jpy", name: "日幣", type: "ASSET", subtype: "CASH", currency: "JPY", includeInTotal: true, sortOrder: 3 },
      { id: "acc-stock", name: "定期定額證券", type: "ASSET", subtype: "INVESTMENT", currency: "TWD", includeInTotal: true, sortOrder: 4 },
      { id: "acc-reserve", name: "不動用贊助專戶", type: "ASSET", subtype: "BANK", currency: "TWD", includeInTotal: true, sortOrder: 5 },
      { id: "acc-ar", name: "AR", type: "ASSET", subtype: "RECEIVABLE", currency: "TWD", includeInTotal: true, sortOrder: 6 },
      { id: "acc-card", name: "台新@GoGo", type: "LIABILITY", subtype: "CREDIT_CARD", currency: "TWD", includeInTotal: true, sortOrder: 7 },
      { id: "acc-loan", name: "學貸", type: "LIABILITY", subtype: "LOAN", currency: "TWD", includeInTotal: true, sortOrder: 8 },
      { id: "exp-food", name: "食", type: "EXPENSE", currency: "TWD", includeInTotal: true, sortOrder: 10 },
      { id: "exp-gas", name: "行", type: "EXPENSE", currency: "TWD", includeInTotal: true, sortOrder: 11 },
      { id: "exp-interest", name: "利息費用", type: "EXPENSE", currency: "TWD", includeInTotal: true, sortOrder: 12 },
      { id: "inc-salary", name: "薪水", type: "INCOME", currency: "TWD", includeInTotal: true, sortOrder: 20 },
      { id: "inc-sponsor", name: "其他收入", type: "INCOME", currency: "TWD", includeInTotal: true, sortOrder: 21 },
      { id: "acc-equity", name: "開帳與結餘調整", type: "EQUITY", currency: "TWD", includeInTotal: true, sortOrder: 30 },
    ]);

    await db.insert(schema.merchantRules).values([
      {
        id: "mr-breakfast",
        matchPattern: "早安美芝城",
        matchType: "EXACT",
        debitAccountId: "exp-food",
        priority: 10,
      },
      {
        id: "mr-gas",
        matchPattern: "台灣中油",
        matchType: "EXACT",
        debitAccountId: "exp-gas",
        priority: 10,
      },
    ]);
  });

  afterEach(() => {
    client.close();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  async function assertLedgerBalanced() {
    const unbalanced = await db
      .select({
        txId: schema.journalEntries.transactionId,
        sum: sql<number>`SUM(${schema.journalEntries.baseAmountMinor})`,
      })
      .from(schema.journalEntries)
      .groupBy(schema.journalEntries.transactionId)
      .having(sql`SUM(${schema.journalEntries.baseAmountMinor}) != 0`);
    expect(unbalanced).toHaveLength(0);
  }

  it("handles breakfast/lunch/drink, gas Apple Pay + card dedup merge, and dinner AR split & settlement", async () => {
    // 0. Opening cash 5,000 + bank 20,000
    await recordTransaction(
      {
        postedAt: "2026-12-01T00:00:00Z",
        description: "開帳",
        entries: [
          { accountId: "acc-cash", amount: 5000, baseAmountMinor: 5000 },
          { accountId: "acc-bank", amount: 20000, baseAmountMinor: 20000 },
          { accountId: "acc-equity", amount: -25000, baseAmountMinor: -25000 },
        ],
      },
      db
    );

    // 1a. Breakfast via LINE Pay notification
    const lineBreakfast = await processIngestRequest(
      {
        source: "line_pay",
        raw_text: "LINE Pay 付款 NT$ 75 於 早安美芝城",
        currency_hint: "TWD",
        timestamp: "2026-12-10T08:15:00Z",
      },
      db
    );
    expect(lineBreakfast.parsed_data?.amount_minor).toBe(75);
    expect(lineBreakfast.parsed_data?.merchant).toBe("早安美芝城");

    // 1b. Lunch + drink paid in cash
    await recordTransaction(
      {
        postedAt: "2026-12-10T12:10:00Z",
        description: "午餐便當",
        entries: [
          { accountId: "exp-food", amount: 120, baseAmountMinor: 120 },
          { accountId: "acc-cash", amount: -120, baseAmountMinor: -120 },
        ],
      },
      db
    );
    await recordTransaction(
      {
        postedAt: "2026-12-10T13:05:00Z",
        description: "手搖飲",
        entries: [
          { accountId: "exp-food", amount: 65, baseAmountMinor: 65 },
          { accountId: "acc-cash", amount: -65, baseAmountMinor: -65 },
        ],
      },
      db
    );

    // 2. Gas paid via Apple Pay + bank credit card notification 20s later -> cross-channel merge
    const appleGas = await processIngestRequest(
      {
        source: "apple_pay",
        raw_text: "台灣中油 NT$ 900",
        currency_hint: "TWD",
        timestamp: "2026-12-10T17:30:00Z",
      },
      db
    );
    expect(appleGas.transaction_id).toBeTruthy();

    const bankGas = await processIngestRequest(
      {
        source: "richart",
        raw_text: "台新信用卡末4碼(5678)於17:30消費900元",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-10T17:30:20Z",
      },
      db
    );
    expect(bankGas.status).toBe("MERGED_DUPLICATE");
    expect(bankGas.merged_with_id).toBe(appleGas.transaction_id);

    // 3. Dinner with friends: total 1,200 paid by card, then split 800 AR to friend
    await db.insert(schema.counterparties).values({
      id: "cp-aming",
      name: "阿明",
    });

    const dinner = await recordTransaction(
      {
        postedAt: "2026-12-10T19:30:00Z",
        description: "朋友聚餐",
        entries: [
          { accountId: "exp-food", amount: 1200, baseAmountMinor: 1200 },
          { accountId: "acc-card", amount: -1200, baseAmountMinor: -1200 },
        ],
      },
      db
    );

    const { arRecordIds } = await convertExpenseToAr(
      {
        transactionId: dinner.transactionId,
        arAccountId: "acc-ar",
        splits: [{ counterpartyId: "cp-aming", amount: 800 }],
      },
      db
    );
    expect(arRecordIds).toHaveLength(1);

    const openAr = await getOpenArByCounterparty(db);
    expect(openAr).toHaveLength(1);
    expect(openAr[0]!.totalOpenAmount).toBe(800);

    // Friend repays 800 into bank
    await settleArRecords(
      {
        arIds: arRecordIds,
        targetAccountId: "acc-bank",
        arAccountId: "acc-ar",
      },
      db
    );

    const openAfter = await getOpenArByCounterparty(db);
    expect(openAfter).toHaveLength(0);

    await assertLedgerBalanced();
  });

  it("handles weekend trip FX exchange, foreign cash spend, card TWD spend, and statement cycle check", async () => {
    // Opening cash 20,000 TWD
    await recordTransaction(
      {
        postedAt: "2026-12-01T00:00:00Z",
        description: "開帳",
        entries: [
          { accountId: "acc-cash", amount: 20000, baseAmountMinor: 20000 },
          { accountId: "acc-equity", amount: -20000, baseAmountMinor: -20000 },
        ],
      },
      db
    );

    // Exchange 10,000 TWD -> 46,500 JPY
    const jpyRate = computeFxRateScaled(10000, 46500, "JPY");
    await recordTransaction(
      {
        postedAt: "2026-12-11T09:00:00Z",
        description: "換匯日幣",
        entries: [
          {
            accountId: "acc-jpy",
            amount: 46500,
            currency: "JPY",
            exchangeRateScaled: jpyRate,
            baseAmountMinor: 10000,
          },
          { accountId: "acc-cash", amount: -10000, baseAmountMinor: -10000 },
        ],
      },
      db
    );

    // Cash spend in Japan: 1,500 JPY ramen (~323 TWD)
    await recordTransaction(
      {
        postedAt: "2026-12-12T12:00:00Z",
        description: "一蘭拉麵",
        entries: [
          { accountId: "exp-food", amount: 323, baseAmountMinor: 323 },
          {
            accountId: "acc-jpy",
            amount: -1500,
            currency: "JPY",
            exchangeRateScaled: computeFxRateScaled(323, 1500, "JPY"),
            baseAmountMinor: -323,
          },
        ],
      },
      db
    );

    // Card spend abroad recorded directly in TWD
    await recordTransaction(
      {
        postedAt: "2026-12-12T18:00:00Z",
        description: "日本藥妝刷卡",
        entries: [
          { accountId: "exp-food", amount: 2450, baseAmountMinor: 2450 },
          { accountId: "acc-card", amount: -2450, baseAmountMinor: -2450 },
        ],
      },
      db
    );

    // Verify JPY remaining balance is 45,000 JPY
    const jpyRows = await db
      .select({ sum: sql<number>`SUM(${schema.journalEntries.amount})` })
      .from(schema.journalEntries)
      .where(eq(schema.journalEntries.accountId, "acc-jpy"));
    expect(Number(jpyRows[0]?.sum ?? 0)).toBe(45000);

    // Credit card statement cycle check (closing day 15 -> 12/12 falls in 2026-12 statement)
    const cycle = calculateCreditCardDates(new Date("2026-12-12T18:00:00Z"), 15, 2);
    expect(cycle.statementDate.toISOString().slice(0, 10)).toBe("2026-12-15");
    expect(cycle.statementMonthKey).toBe("2026-12");

    await assertLedgerBalanced();
  });

  it("handles monthly salary, recurring stock DCA + detail edit, student loan, and hidden reserve asset", async () => {
    // 1. Monthly salary (INCOME)
    await recordTransaction(
      {
        postedAt: "2026-12-05T09:00:00Z",
        description: "十二月薪水",
        source: "RECURRING",
        entries: [
          { accountId: "acc-bank", amount: 65000, baseAmountMinor: 65000 },
          { accountId: "inc-salary", amount: -65000, baseAmountMinor: -65000 },
        ],
      },
      db
    );

    // 2. Recurring stock DCA transfer (auto-posted) + user later edits memo/description with share details
    const dca = await recordTransaction(
      {
        postedAt: "2026-12-06T09:00:00Z",
        description: "006208 定期定額",
        source: "RECURRING",
        entries: [
          { accountId: "acc-stock", amount: 5000, baseAmountMinor: 5000 },
          { accountId: "acc-bank", amount: -5000, baseAmountMinor: -5000 },
        ],
      },
      db
    );
    await db
      .update(schema.transactions)
      .set({ memo: "成交 45 股 @ 111.11" })
      .where(eq(schema.transactions.id, dca.transactionId));

    // 3. Monthly student loan (principal + interest split)
    await recordTransaction(
      {
        postedAt: "2026-12-10T09:00:00Z",
        description: "學貸月繳",
        source: "RECURRING",
        entries: [
          { accountId: "acc-loan", amount: 4200, baseAmountMinor: 4200 },
          { accountId: "exp-interest", amount: 300, baseAmountMinor: 300 },
          { accountId: "acc-bank", amount: -4500, baseAmountMinor: -4500 },
        ],
      },
      db
    );

    // 4. Sponsored / untouchable reserve asset: record origin, then hide (archive) it
    await recordTransaction(
      {
        postedAt: "2026-12-10T11:00:00Z",
        description: "家人贊助緊急預備金",
        entries: [
          { accountId: "acc-reserve", amount: 100000, baseAmountMinor: 100000 },
          { accountId: "inc-sponsor", amount: -100000, baseAmountMinor: -100000 },
        ],
      },
      db
    );
    await db
      .update(schema.accounts)
      .set({ isArchived: true })
      .where(eq(schema.accounts.id, "acc-reserve"));

    const summary = await getNetWorthSummary(db);
    // Bank: 65000 - 5000 - 4500 = 55500; Stock: 5000; Reserve: 100000 => 160500
    // Loan: +4200 debit (if opening loan balance was 0, net liability is -4200, or test with opening loan)
    expect(summary.totalAssets).toBe(160500);
    expect(summary.totalLiabilities).toBe(-4200);
    expect(summary.netTotal).toBe(164700);

    await assertLedgerBalanced();
  });

  it("handles historical patterns: overseas GBP-to-GBP transfers, excluded club fund, and equity balance adjustments", async () => {
    await db.insert(schema.accounts).values([
      { id: "acc-lloyds", name: "Lloyds", type: "ASSET", subtype: "BANK", currency: "GBP", includeInTotal: true, sortOrder: 40 },
      { id: "acc-revolut", name: "Revolut", type: "ASSET", subtype: "BANK", currency: "GBP", includeInTotal: true, sortOrder: 41 },
      { id: "acc-club", name: "匹克球公積金", type: "ASSET", subtype: "BANK", currency: "TWD", includeInTotal: false, sortOrder: 42 },
    ]);

    // 1. Overseas GBP-to-GBP transfer (100.00 GBP = 10000 pence, ~4,120 TWD)
    const gbpRate = computeFxRateScaled(4120, 10000, "GBP");
    await recordTransaction(
      {
        postedAt: "2026-12-01T00:00:00Z",
        description: "Lloyds 開帳",
        entries: [
          { accountId: "acc-lloyds", amount: 20000, currency: "GBP", exchangeRateScaled: gbpRate, baseAmountMinor: 8240 },
          { accountId: "acc-equity", amount: -8240, baseAmountMinor: -8240 },
        ],
      },
      db
    );
    await recordTransaction(
      {
        postedAt: "2026-12-05T10:00:00Z",
        description: "Lloyds -> Revolut",
        entries: [
          { accountId: "acc-revolut", amount: 10000, currency: "GBP", exchangeRateScaled: gbpRate, baseAmountMinor: 4120 },
          { accountId: "acc-lloyds", amount: -10000, currency: "GBP", exchangeRateScaled: gbpRate, baseAmountMinor: -4120 },
        ],
      },
      db
    );

    // 2. Excluded club fund (匹克球公積金 includeInTotal = false) must NOT inflate personal net worth
    await recordTransaction(
      {
        postedAt: "2026-12-06T14:00:00Z",
        description: "球友繳交公積金",
        entries: [
          { accountId: "acc-club", amount: 3500, baseAmountMinor: 3500 },
          { accountId: "acc-equity", amount: -3500, baseAmountMinor: -3500 },
        ],
      },
      db
    );

    // 3. Balance reconciliation adjustment to EQUITY (cash count discrepancy -50 TWD)
    await recordTransaction(
      {
        postedAt: "2026-12-10T22:00:00Z",
        description: "現金盤點差額調整",
        entries: [
          { accountId: "acc-equity", amount: 50, baseAmountMinor: 50 },
          { accountId: "acc-cash", amount: -50, baseAmountMinor: -50 },
        ],
      },
      db
    );

    const summary = await getNetWorthSummary(db);
    // Only Lloyds (4120) + Revolut (4120) + Cash (-50) = 8190; club fund (3500) excluded!
    expect(summary.totalAssets).toBe(8190);
    expect(summary.netTotal).toBe(8190);

    await assertLedgerBalanced();
  });
});
