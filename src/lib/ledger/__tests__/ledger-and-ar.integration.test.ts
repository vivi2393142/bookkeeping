import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import {
  convertExpenseToAr,
  getOpenArByCounterparty,
  settleArRecords,
} from "../ar-service";
import { UnbalancedJournalEntryError } from "../errors";
import { getNetWorthSummary, recordTransaction } from "../service";

async function createTestDb(dbPath: string) {
  const client = createClient({ url: `file:${dbPath}` });
  const testDb = drizzle(client, { schema });
  await migrate(testDb, { migrationsFolder: "./drizzle" });
  return { client, db: testDb };
}

describe("LedgerService & ArService integration", () => {
  let db: Awaited<ReturnType<typeof createTestDb>>["db"];
  let client: Awaited<ReturnType<typeof createTestDb>>["client"];
  let dbPath: string;

  beforeEach(async () => {
    dbPath = path.join(
      os.tmpdir(),
      `moneylog-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    const created = await createTestDb(dbPath);
    db = created.db;
    client = created.client;
    await db.insert(schema.accounts).values([
      {
        id: "acc-bank",
        name: "台新Richart",
        type: "ASSET",
        subtype: "BANK",
        includeInTotal: true,
      },
      {
        id: "acc-ar",
        name: "AR",
        type: "ASSET",
        subtype: "RECEIVABLE",
        includeInTotal: true,
      },
      {
        id: "acc-card",
        name: "台新@GoGo",
        type: "LIABILITY",
        subtype: "CREDIT_CARD",
        includeInTotal: true,
      },
      {
        id: "acc-food",
        name: "食",
        type: "EXPENSE",
        includeInTotal: true,
      },
      {
        id: "acc-equity",
        name: "開帳餘額",
        type: "EQUITY",
        includeInTotal: true,
      },
      {
        id: "acc-excluded",
        name: "公積金",
        type: "ASSET",
        subtype: "INVESTMENT",
        includeInTotal: false,
      },
    ]);

    await db.insert(schema.counterparties).values({
      id: "cp-1",
      name: "力萱",
    });
  });

  afterEach(() => {
    client.close();
    if (fs.existsSync(dbPath)) {
      fs.unlinkSync(dbPath);
    }
  });

  it("enforces double-entry balance and idempotency", async () => {
    await expect(
      recordTransaction(
        {
          postedAt: "2026-12-10T10:00:00Z",
          description: "Bad entry",
          entries: [
            { accountId: "acc-food", amount: 100, baseAmountMinor: 100 },
            { accountId: "acc-card", amount: -90, baseAmountMinor: -90 },
          ],
        },
        db
      )
    ).rejects.toThrow(UnbalancedJournalEntryError);

    const first = await recordTransaction(
      {
        postedAt: "2026-12-10T10:00:00Z",
        description: "聚餐",
        idempotencyKey: "key-1",
        entries: [
          { accountId: "acc-food", amount: 1200, baseAmountMinor: 1200 },
          { accountId: "acc-card", amount: -1200, baseAmountMinor: -1200 },
        ],
      },
      db
    );
    expect(first.deduplicated).toBe(false);

    const dup = await recordTransaction(
      {
        postedAt: "2026-12-10T10:00:00Z",
        description: "聚餐",
        idempotencyKey: "key-1",
        entries: [
          { accountId: "acc-food", amount: 1200, baseAmountMinor: 1200 },
          { accountId: "acc-card", amount: -1200, baseAmountMinor: -1200 },
        ],
      },
      db
    );
    expect(dup.deduplicated).toBe(true);
    expect(dup.transactionId).toBe(first.transactionId);
  });

  it("splits expense to AR and settles batch AR into bank account", async () => {
    // Opening bank balance 10,000 + excluded 50,000
    await recordTransaction(
      {
        postedAt: "2026-12-01T00:00:00Z",
        description: "開帳",
        entries: [
          { accountId: "acc-bank", amount: 10000, baseAmountMinor: 10000 },
          { accountId: "acc-excluded", amount: 50000, baseAmountMinor: 50000 },
          { accountId: "acc-equity", amount: -60000, baseAmountMinor: -60000 },
        ],
      },
      db
    );

    const dinner = await recordTransaction(
      {
        postedAt: "2026-12-10T12:00:00Z",
        description: "河粉",
        entries: [
          { accountId: "acc-food", amount: 1200, baseAmountMinor: 1200 },
          { accountId: "acc-card", amount: -1200, baseAmountMinor: -1200 },
        ],
      },
      db
    );

    // Split 400 to 力萱
    const { arRecordIds } = await convertExpenseToAr(
      {
        transactionId: dinner.transactionId,
        arAccountId: "acc-ar",
        splits: [{ counterpartyId: "cp-1", amount: 400 }],
      },
      db
    );
    expect(arRecordIds).toHaveLength(1);

    // Net worth: Bank 10,000 + AR 400 = 10,400 assets; Card 1,200 liability; Net = 9,200 (excluded 50k ignored)
    const beforeSettle = await getNetWorthSummary(db);
    expect(beforeSettle).toEqual({
      totalAssets: 10400,
      totalLiabilities: 1200,
      netTotal: 9200,
    });

    const openGroups = await getOpenArByCounterparty(db);
    expect(openGroups).toHaveLength(1);
    expect(openGroups[0]?.totalOpenAmount).toBe(400);

    // Settle into bank
    const settled = await settleArRecords(
      {
        arIds: arRecordIds,
        targetAccountId: "acc-bank",
        arAccountId: "acc-ar",
      },
      db
    );
    expect(settled.settledCount).toBe(1);
    expect(settled.totalAmount).toBe(400);

    expect(await getOpenArByCounterparty(db)).toHaveLength(0);

    // Net worth stays 9,200: Bank 10,400 + AR 0, Card 1,200
    const afterSettle = await getNetWorthSummary(db);
    expect(afterSettle).toEqual({
      totalAssets: 10400,
      totalLiabilities: 1200,
      netTotal: 9200,
    });
  });
});
