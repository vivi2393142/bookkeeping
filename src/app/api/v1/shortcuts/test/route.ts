import { NextResponse } from "next/server";
import { asc } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { accounts, ingestRules } from "@/lib/db/schema";
import { classifyTransactionCategory } from "@/lib/ingest/classifier";
import { parseNotificationDeterministic } from "@/lib/ingest/regex-parser";

const TestRuleSchema = z.object({
  source: z.string().trim().min(1).default("test"),
  raw_text: z.string().min(1, "請輸入測試通知文字"),
  currency_hint: z.string().length(3).default("TWD"),
  candidateRule: z
    .object({
      regexPattern: z.string().min(1),
      amountGroup: z.number().int().min(1).max(20).default(1),
      merchantGroup: z.number().int().min(1).max(20).nullable().optional(),
      accountGroup: z.number().int().min(1).max(20).nullable().optional(),
      defaultAccountId: z.string().nullable().optional(),
    })
    .optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const input = TestRuleSchema.parse(body);

    await ensureDefaultAccounts();

    const rules = input.candidateRule
      ? [
          {
            id: "candidate-preview",
            name: "預覽測試規則",
            sourcePattern: "*",
            regexPattern: input.candidateRule.regexPattern,
            amountGroup: input.candidateRule.amountGroup,
            merchantGroup: input.candidateRule.merchantGroup ?? null,
            accountGroup: input.candidateRule.accountGroup ?? null,
            defaultAccountId: input.candidateRule.defaultAccountId ?? null,
            priority: 1,
            isEnabled: true,
          },
        ]
      : await db.select().from(ingestRules).orderBy(asc(ingestRules.priority));

    const parsed = parseNotificationDeterministic(
      {
        raw_text: input.raw_text,
        source: input.source,
        currency_hint: input.currency_hint,
      },
      rules
    );

    const allAccounts = await db.select().from(accounts);
    const parentNameMap = new Map(allAccounts.map((a) => [a.id, a.name]));
    const expenseCategories = allAccounts
      .filter((a) => a.type === "EXPENSE" && !a.isArchived)
      .map((a) => ({
        id: a.id,
        name: a.name,
        parentName: a.parentId ? (parentNameMap.get(a.parentId) ?? null) : null,
      }));

    const classification = await classifyTransactionCategory(
      parsed.merchant,
      parsed.normalizedText,
      expenseCategories,
      db
    );

    return NextResponse.json({
      parsed,
      classification,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "測試解析失敗" },
      { status: 400 }
    );
  }
}
