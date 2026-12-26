import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts, ensureDefaultIngestRules } from "@/lib/db/seed";
import {
  accounts,
  ingestRules,
  journalEntries,
  MATCH_TYPES,
  merchantRules,
  RULE_TX_KINDS,
  transactions,
} from "@/lib/db/schema";
import { doesSourceMatchRule } from "@/lib/ingest/regex-parser";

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
  sourcePattern: z.string().trim().min(1).default("*"),
  overrideDescription: z.string().trim().nullable().optional(),
  txKind: z.enum(RULE_TX_KINDS).default("EXPENSE"),
  debitAccountId: z.string().min(1, "請選擇對應科目"),
  creditAccountId: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(9999).default(50),
  isEnabled: z.boolean().default(true),
  origin: z.enum(["MANUAL", "LEARNED"]).default("MANUAL"),
  applyToPast: z.boolean().optional().default(false),
  excludeTransactionId: z.string().optional(),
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
  const incomeAccounts = allAccounts.filter(
    (a) => a.type === "INCOME" && !a.isArchived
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
    incomeAccounts: incomeAccounts.map((a) => ({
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
      await ensureDefaultAccounts();
      const parsed = CreateMerchantRuleSchema.parse(body);
      if (parsed.matchType === "REGEX") {
        assertValidRegex(parsed.matchPattern);
      }
      const id = crypto.randomUUID();
      await db.insert(merchantRules).values({
        id,
        matchPattern: parsed.matchPattern,
        matchType: parsed.matchType,
        sourcePattern: parsed.sourcePattern,
        overrideDescription: parsed.overrideDescription ?? null,
        txKind: parsed.txKind,
        debitAccountId: parsed.debitAccountId,
        creditAccountId: parsed.creditAccountId ?? null,
        priority: parsed.priority,
        isEnabled: parsed.isEnabled,
        origin: parsed.origin,
      });

      let updatedPastCount = 0;
      if (parsed.applyToPast) {
        const pastTxs = await db
          .select()
          .from(transactions)
          .where(eq(transactions.source, "IOS_SHORTCUT"));

        const patLower = parsed.matchPattern.toLowerCase();
        const regex =
          parsed.matchType === "REGEX"
            ? new RegExp(parsed.matchPattern, "i")
            : null;

        for (const tx of pastTxs) {
          if (parsed.excludeTransactionId && tx.id === parsed.excludeTransactionId) {
            continue;
          }
          let txSource = "*";
          let rawText = "";
          let parsedMerchant = "";
          if (tx.rawPayload) {
            try {
              const meta = JSON.parse(tx.rawPayload) as {
                source?: string;
                raw_text?: string;
                parsed_merchant?: string;
              };
              if (meta.source) txSource = meta.source;
              if (meta.raw_text) rawText = meta.raw_text;
              if (meta.parsed_merchant) parsedMerchant = meta.parsed_merchant;
            } catch {}
          }
          if (!doesSourceMatchRule(txSource, parsed.sourcePattern)) continue;

          const target = `${tx.description} ${parsedMerchant} ${rawText}`.trim();
          const isMatch = regex
            ? regex.test(target)
            : tx.description.toLowerCase() === patLower ||
              parsedMerchant.toLowerCase() === patLower ||
              target.toLowerCase().includes(patLower);

          if (!isMatch) continue;

          await db.transaction(async (trx) => {
            if (parsed.overrideDescription) {
              await trx
                .update(transactions)
                .set({
                  description: parsed.overrideDescription,
                  updatedAt: new Date().toISOString(),
                })
                .where(eq(transactions.id, tx.id));
            }
            const legs = await trx
              .select()
              .from(journalEntries)
              .where(eq(journalEntries.transactionId, tx.id));
            if (legs.length === 2) {
              const debitLeg = legs.find((l) => l.baseAmountMinor > 0);
              const creditLeg = legs.find((l) => l.baseAmountMinor < 0);
              if (debitLeg) {
                await trx
                  .update(journalEntries)
                  .set({ accountId: parsed.debitAccountId })
                  .where(eq(journalEntries.id, debitLeg.id));
              }
              if (creditLeg && parsed.creditAccountId) {
                await trx
                  .update(journalEntries)
                  .set({ accountId: parsed.creditAccountId })
                  .where(eq(journalEntries.id, creditLeg.id));
              }
            }
          });
          updatedPastCount += 1;
        }
      }

      return NextResponse.json(
        { id, kind: "merchant", updatedPastCount },
        { status: 201 }
      );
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
