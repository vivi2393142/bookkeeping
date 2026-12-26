import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as schema from "@/lib/db/schema";
import { parseNotificationDeterministic } from "../regex-parser";
import { processIngestRequest } from "../service";

describe("Ingest Regex & Dedup Pipeline", () => {
  let dbPath: string;
  let client: ReturnType<typeof createClient>;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    dbPath = path.join(
      os.tmpdir(),
      `ingest-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
    );
    client = createClient({ url: `file:${dbPath}` });
    db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: "./drizzle" });

    await db.insert(schema.accounts).values([
      { id: "exp-food", name: "食", type: "EXPENSE", includeInTotal: true },
      { id: "exp-other", name: "其他", type: "EXPENSE", includeInTotal: true },
      {
        id: "acc-cash",
        name: "現金",
        type: "ASSET",
        subtype: "CASH",
        includeInTotal: true,
      },
      {
        id: "acc-gogo",
        name: "台新@GoGo",
        type: "LIABILITY",
        subtype: "CREDIT_CARD",
        includeInTotal: true,
      },
    ]);

    await db.insert(schema.merchantRules).values({
      id: "rule-familymart",
      matchPattern: "全家便利商店",
      matchType: "EXACT",
      debitAccountId: "exp-food",
      priority: 10,
    });
  });

  afterEach(() => {
    client.close();
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
  });

  it("normalizes full-width TWD amounts without float drift", () => {
    const parsed = parseNotificationDeterministic({
      raw_text: "於１３：３０在 全聯福利中心 消費ＮＴ＄１，４９０元。",
      source: "bank_notification",
      currency_hint: "TWD",
    });
    expect(parsed.amountMinor).toBe(1490);
    expect(parsed.merchant).toBe("全聯福利中心");
    expect(parsed.currency).toBe("TWD");
  });

  it("deduplicates identical source requests and merges cross-channel notifications", async () => {
    const first = await processIngestRequest(
      {
        raw_text: "全家便利商店 NT$ 85",
        source: "apple_pay",
        currency_hint: "TWD",
        timestamp: "2026-12-10T14:00:00Z",
      },
      db
    );
    expect(first.status).toBe("NEEDS_REVIEW"); // matched rule, but no card account_hint yet

    // Exact duplicate from same source
    const dup = await processIngestRequest(
      {
        raw_text: "全家便利商店 NT$ 85",
        source: "apple_pay",
        currency_hint: "TWD",
        timestamp: "2026-12-10T14:00:05Z",
      },
      db
    );
    expect(dup.status).toBe("DUPLICATE");

    // Cross-channel bank notification 15s later enriches card account
    const merged = await processIngestRequest(
      {
        raw_text: "台新信用卡末4碼(5678)於14:00在 連加*全家 消費85元。",
        source: "bank_notification",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-10T14:00:15Z",
      },
      db
    );
    expect(merged.status).toBe("MERGED_DUPLICATE");
    expect(merged.merged_with_id).toBe(first.transaction_id);
  });

  it("forces comprehensive e-commerce merchants into NEEDS_REVIEW", async () => {
    const res = await processIngestRequest(
      {
        raw_text: "台新信用卡於 蝦皮購物 消費新台幣 599 元",
        source: "bank_notification",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-10T15:00:00Z",
      },
      db
    );
    expect(res.status).toBe("NEEDS_REVIEW");
    expect(res.reasoning).toContain("蝦皮");
  });

  it("evaluates custom DB ingest_rules with flexible sources and defaultAccountId", async () => {
    await db.insert(schema.ingestRules).values({
      id: "rule-custom-richart-mail",
      name: "Richart 刷卡信件",
      sourcePattern: "richart_mail",
      regexPattern: "刷卡金額[:：]\\s*TWD\\s*([\\d,]+)\\s*商店[:：]\\s*(.+)",
      amountGroup: 1,
      merchantGroup: 2,
      defaultAccountId: "acc-gogo",
      priority: 5,
      isEnabled: true,
    });

    const res = await processIngestRequest(
      {
        raw_text: "刷卡金額：TWD 85 商店：全家便利商店",
        source: "richart_mail",
        currency_hint: "TWD",
        timestamp: "2026-12-10T16:00:00Z",
      },
      db
    );
    expect(res.status).toBe("POSTED");
    expect(res.parsed_data?.amount_minor).toBe(85);
    expect(res.parsed_data?.merchant).toBe("全家便利商店");
    expect(res.parsed_data?.credit_account_id).toBe("acc-gogo");
  });

  it("skips 0 TWD notifications with IGNORED_ZERO_AMOUNT", async () => {
    const zeroEntry = await processIngestRequest(
      {
        raw_text: "於16:59在 捷運乘車碼 消費 NT$ 0 元",
        source: "wallet",
        currency_hint: "TWD",
        timestamp: "2026-12-20T08:59:47Z",
      },
      db
    );
    expect(zeroEntry.status).toBe("IGNORED_ZERO_AMOUNT");
    expect(zeroEntry.transaction_id).toBeNull();
  });

  it("applies learned rule (title, category, hitCount) on 2nd ingest and falls back after rule deletion", async () => {
    const first = await processIngestRequest(
      {
        raw_text: "台新信用卡於 PX_MART_123 消費新台幣 250 元",
        source: "richart",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-26T10:00:00Z",
      },
      db
    );
    expect(first.parsed_data?.merchant).toBe("PX_MART_123");
    const txRow1 = await db
      .select()
      .from(schema.transactions)
      .where(eq(schema.transactions.id, first.transaction_id!))
      .limit(1);
    expect(JSON.parse(txRow1[0]!.rawPayload!).raw_text).toContain("PX_MART_123");

    // User edits & learns: "以後同商家都這樣"
    await db.insert(schema.merchantRules).values({
      id: "learned-px",
      matchPattern: "PX_MART_123",
      matchType: "EXACT",
      sourcePattern: "richart",
      overrideDescription: "全聯",
      txKind: "EXPENSE",
      debitAccountId: "exp-food",
      creditAccountId: "acc-gogo",
      priority: 50,
      isEnabled: true,
      origin: "LEARNED",
    });

    const second = await processIngestRequest(
      {
        raw_text: "台新信用卡於 PX_MART_123 消費新台幣 320 元",
        source: "richart",
        currency_hint: "TWD",
        timestamp: "2026-12-26T11:00:00Z",
      },
      db
    );
    expect(second.status).toBe("POSTED");
    expect(second.parsed_data?.merchant).toBe("全聯");
    expect(second.parsed_data?.debit_account_id).toBe("exp-food");
    expect(second.parsed_data?.credit_account_id).toBe("acc-gogo");

    const ruleAfterHit = await db
      .select()
      .from(schema.merchantRules)
      .where(eq(schema.merchantRules.id, "learned-px"))
      .limit(1);
    expect(ruleAfterHit[0]!.hitCount).toBe(1);

    // Delete learned rule -> 3rd ingest falls back to original parsing
    await db
      .delete(schema.merchantRules)
      .where(eq(schema.merchantRules.id, "learned-px"));

    const third = await processIngestRequest(
      {
        raw_text: "台新信用卡於 PX_MART_123 消費新台幣 180 元",
        source: "richart",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-26T12:00:00Z",
      },
      db
    );
    expect(third.parsed_data?.merchant).toBe("PX_MART_123");
    expect(third.status).toBe("NEEDS_REVIEW");
  });

  it("sends conflicting learned rules and missing-amount notifications to NEEDS_REVIEW", async () => {
    await db.insert(schema.merchantRules).values([
      {
        id: "conflict-1",
        matchPattern: "星巴克",
        matchType: "EXACT",
        sourcePattern: "*",
        debitAccountId: "exp-food",
        priority: 50,
        isEnabled: true,
      },
      {
        id: "conflict-2",
        matchPattern: "星巴克",
        matchType: "EXACT",
        sourcePattern: "*",
        debitAccountId: "exp-other",
        priority: 50,
        isEnabled: true,
      },
    ]);

    const conflictRes = await processIngestRequest(
      {
        raw_text: "台新信用卡於 星巴克 消費新台幣 150 元",
        source: "richart",
        account_hint: "台新@GoGo",
        currency_hint: "TWD",
        timestamp: "2026-12-26T13:00:00Z",
      },
      db
    );
    expect(conflictRes.status).toBe("NEEDS_REVIEW");
    expect(conflictRes.reasoning).toContain("衝突");

    const missingAmtRes = await processIngestRequest(
      {
        raw_text: "標題：台新銀行 內文：您有一筆新的消費通知",
        source: "richart",
        currency_hint: "TWD",
        timestamp: "2026-12-26T14:00:00Z",
      },
      db
    );
    expect(missingAmtRes.status).toBe("NEEDS_REVIEW");
    expect(missingAmtRes.parsed_data?.amount_minor).toBe(0);
    expect(missingAmtRes.parsed_data?.merchant).not.toContain("標題：");
  });
});
