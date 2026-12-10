import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts, ensureDefaultIngestRules } from "@/lib/db/seed";
import { accounts, ingestRules, MATCH_TYPES, merchantRules } from "@/lib/db/schema";

const CreateIngestRuleSchema = z.object({
  kind: z.literal("ingest").default("ingest"),
  name: z.string().trim().min(1, "規則名稱不得為空"),
  sourcePattern: z.string().trim().min(1).default("*"),
  regexPattern: z.string().min(1, "Regex 不得為空"),
  amountGroup: z.number().int().min(1).max(20).default(1),
  merchantGroup: z.number().int().min(1).max(20).nullable().optional(),
  accountGroup: z.number().int().min(1).max(20).nullable().optional(),
  defaultAccountId: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(9999).default(100),
  isEnabled: z.boolean().default(true),
});

const CreateMerchantRuleSchema = z.object({
  kind: z.literal("merchant"),
  matchPattern: z.string().trim().min(1, "關鍵字或 Regex 不得為空"),
  matchType: z.enum(MATCH_TYPES).default("EXACT"),
  debitAccountId: z.string().min(1, "請選擇對應費用科目"),
  creditAccountId: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(9999).default(100),
});

function assertValidRegex(pattern: string) {
  try {
    new RegExp(pattern, "i");
  } catch (err) {
    throw new Error(
      `Regex 語法錯誤：${err instanceof Error ? err.message : "無效格式"}`
    );
  }
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();

  const [ingestRows, merchantRows, allAccounts] = await Promise.all([
    db.select().from(ingestRules).orderBy(asc(ingestRules.priority)),
    db.select().from(merchantRules).orderBy(asc(merchantRules.priority)),
    db.select().from(accounts).orderBy(asc(accounts.sortOrder)),
  ]);

  const paymentAccounts = allAccounts.filter(
    (a) =>
      (a.type === "ASSET" || a.type === "LIABILITY") &&
      !a.isArchived &&
      a.subtype !== "RECEIVABLE"
  );
  const expenseAccounts = allAccounts.filter(
    (a) => a.type === "EXPENSE" && !a.isArchived
  );

  return NextResponse.json({
    ingestRules: ingestRows,
    merchantRules: merchantRows,
    paymentAccounts: paymentAccounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      subtype: a.subtype,
    })),
    expenseAccounts: expenseAccounts.map((a) => ({
      id: a.id,
      name: a.name,
      parentId: a.parentId,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();

    if (body?.action === "seed_defaults") {
      await ensureDefaultIngestRules();
      const ingestRows = await db
        .select()
        .from(ingestRules)
        .orderBy(asc(ingestRules.priority));
      return NextResponse.json({ ingestRules: ingestRows });
    }

    if (body?.kind === "merchant") {
      const parsed = CreateMerchantRuleSchema.parse(body);
      if (parsed.matchType === "REGEX") {
        assertValidRegex(parsed.matchPattern);
      }
      const id = crypto.randomUUID();
      await db.insert(merchantRules).values({
        id,
        matchPattern: parsed.matchPattern,
        matchType: parsed.matchType,
        debitAccountId: parsed.debitAccountId,
        creditAccountId: parsed.creditAccountId ?? null,
        priority: parsed.priority,
      });
      return NextResponse.json({ id, kind: "merchant" }, { status: 201 });
    }

    const parsed = CreateIngestRuleSchema.parse(body);
    assertValidRegex(parsed.regexPattern);

    const id = crypto.randomUUID();
    await db.insert(ingestRules).values({
      id,
      name: parsed.name,
      sourcePattern: parsed.sourcePattern,
      regexPattern: parsed.regexPattern,
      amountGroup: parsed.amountGroup,
      merchantGroup: parsed.merchantGroup ?? null,
      accountGroup: parsed.accountGroup ?? null,
      defaultAccountId: parsed.defaultAccountId ?? null,
      priority: parsed.priority,
      isEnabled: parsed.isEnabled,
    });

    return NextResponse.json({ id, kind: "ingest" }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "建立規則失敗" },
      { status: 400 }
    );
  }
}
