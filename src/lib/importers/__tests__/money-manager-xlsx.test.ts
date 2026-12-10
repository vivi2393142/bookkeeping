import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import {
  executeMoneyManagerImport,
  previewMoneyManagerImport,
} from "../money-manager-xlsx";

describe("Money Manager .xlsx importer", () => {
  const realXlsxPath = path.resolve(process.cwd(), "2026-12-10.xlsx");

  it("losslessly imports all 18,271 rows from 2026-12-10.xlsx with zero unbalanced transactions", async () => {
    if (!fs.existsSync(realXlsxPath)) {
      return;
    }

    const buffer = fs.readFileSync(realXlsxPath);
    const preview = previewMoneyManagerImport(buffer);

    expect(preview.totalRows).toBe(18271);
    expect(preview.pairedTransfers).toBe(4205);
    expect(preview.unpairedTransfers).toBe(2);
    expect(preview.balanceAdjustments).toBe(6);

    const dbPath = path.join(
      os.tmpdir(),
      `mm-import-test-${Date.now()}.db`
    );
    const client = createClient({ url: `file:${dbPath}` });
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });

    try {
      const result = await executeMoneyManagerImport(buffer, db);
      expect(result.pairedTransfersCount).toBe(4205);
      expect(result.transactionsCreated).toBeGreaterThan(14000);
      expect(result.journalEntriesCreated).toBe(result.transactionsCreated * 2);

      // Verify Invariant 1 across the entire imported ledger:
      // Every single transaction MUST sum to 0.
      const unbalanced = await db
        .select({
          txId: schema.journalEntries.transactionId,
          sum: sql<number>`SUM(${schema.journalEntries.baseAmountMinor})`,
        })
        .from(schema.journalEntries)
        .groupBy(schema.journalEntries.transactionId)
        .having(sql`SUM(${schema.journalEntries.baseAmountMinor}) != 0`);

      expect(unbalanced).toHaveLength(0);
    } finally {
      client.close();
      if (fs.existsSync(dbPath)) {
        fs.unlinkSync(dbPath);
      }
    }
  }, 30_000);
});
