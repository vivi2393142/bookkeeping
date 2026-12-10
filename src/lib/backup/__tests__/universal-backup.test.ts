import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { getNetWorthSummary, recordTransaction } from "@/lib/ledger/service";
import {
  exportUniversalBackupZip,
  restoreFromUniversalZip,
} from "../universal";

describe("Universal Backup & Restore", () => {
  let dbPath: string;
  let client: ReturnType<typeof createClient>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    dbPath = path.join(
      os.tmpdir(),
      `backup-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    client = createClient({ url: `file:${dbPath}` });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });

    await db.insert(schema.accounts).values([
      { id: "acc-bank", name: "台新Richart", type: "ASSET", subtype: "BANK", includeInTotal: true },
      { id: "acc-food", name: "食", type: "EXPENSE", includeInTotal: true },
      { id: "acc-eq", name: "開帳", type: "EQUITY", includeInTotal: true },
    ]);

    await recordTransaction(
      {
        postedAt: "2026-12-01T00:00:00Z",
        description: "開帳",
        entries: [
          { accountId: "acc-bank", amount: 50000, baseAmountMinor: 50000 },
          { accountId: "acc-eq", amount: -50000, baseAmountMinor: -50000 },
        ],
      },
      db
    );
    await recordTransaction(
      {
        postedAt: "2026-12-02T12:00:00Z",
        description: "午餐",
        entries: [
          { accountId: "acc-food", amount: 150, baseAmountMinor: 150 },
          { accountId: "acc-bank", amount: -150, baseAmountMinor: -150 },
        ],
      },
      db
    );
  });

  afterEach(() => {
    client.close();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it("exports verifiable zip and restores exact ledger balances after wipe", async () => {
    const before = await getNetWorthSummary(db);
    expect(before.netTotal).toBe(49850);

    const { buffer, manifest } = await exportUniversalBackupZip(db);
    expect(manifest.tables.transactions?.rows).toBe(2);
    expect(manifest.tables.journal_entries?.rows).toBe(4);

    // Wipe database
    await db.delete(schema.journalEntries);
    await db.delete(schema.transactions);
    await db.delete(schema.accounts);
    expect((await getNetWorthSummary(db)).netTotal).toBe(0);

    // Restore from zip
    const restored = await restoreFromUniversalZip(buffer, db);
    expect(restored.restoredTables).toBe(12);

    const after = await getNetWorthSummary(db);
    expect(after).toEqual(before);
  });
});
