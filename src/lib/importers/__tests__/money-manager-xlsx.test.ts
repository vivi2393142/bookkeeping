import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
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

  it("incremental patch import skips identical transactions and only adds new ones", async () => {
    const buildBuffer = (rows: unknown[][]) => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ["日期", "資產", "分類", "子分類", "內容", "NTD", "收入/支出", "標籤", "備忘錄", "金額", "幣別", "資產"],
        ...rows,
      ]);
      XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    };

    const row1 = [46367.5, "現金", "食", "午餐", "牛肉麵", 180, "支出", "", "", 180, "TWD", ""];
    const row2Out = [46367.75, "現金", "AR", "", "x午餐代墊", 100, "轉帳到", "", "", 100, "TWD", ""];
    const row2In = [46367.75, "AR", "現金", "", "x午餐代墊", 100, "轉帳入", "", "", 100, "TWD", ""];
    const row3Out = [46368.5, "現金", "AR", "", "x晚餐代墊", 200, "轉帳到", "", "", 200, "TWD", ""];
    const row3In = [46368.5, "AR", "現金", "", "x晚餐代墊", 200, "轉帳入", "", "", 200, "TWD", ""];

    const dbPath = path.join(os.tmpdir(), `mm-patch-test-${Date.now()}.db`);
    const client = createClient({ url: `file:${dbPath}` });
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });

    try {
      const first = await executeMoneyManagerImport(
        buildBuffer([row1, row2Out, row2In]),
        db
      );
      expect(first.transactionsCreated).toBe(2);
      expect(first.arRecordsCreated).toBe(1);

      const patch = await executeMoneyManagerImport(
        buildBuffer([row1, row2Out, row2In, row3Out, row3In]),
        db,
        undefined,
        { incremental: true }
      );
      expect(patch.skippedCount).toBe(2);
      expect(patch.transactionsCreated).toBe(1);
      expect(patch.arRecordsCreated).toBe(1);
    } finally {
      client.close();
      if (fs.existsSync(dbPath)) {
        fs.unlinkSync(dbPath);
      }
    }
  });
});
