import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ingestRules, MATCH_TYPES, merchantRules, RULE_TX_KINDS } from "@/lib/db/schema";

const PatchIngestRuleSchema = z.object({
  kind: z.literal("ingest").optional(),
  name: z.string().trim().min(1).optional(),
  sourcePattern: z.string().trim().min(1).optional(),
  regexPattern: z.string().min(1).optional(),
  amountGroup: z.number().int().min(1).max(20).optional(),
  merchantGroup: z.number().int().min(1).max(20).nullable().optional(),
  accountGroup: z.number().int().min(1).max(20).nullable().optional(),
  defaultAccountId: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(9999).optional(),
  isEnabled: z.boolean().optional(),
});

const PatchMerchantRuleSchema = z.object({
  kind: z.literal("merchant"),
  matchPattern: z.string().trim().min(1).optional(),
  matchType: z.enum(MATCH_TYPES).optional(),
  sourcePattern: z.string().trim().min(1).optional(),
  overrideDescription: z.string().trim().nullable().optional(),
  txKind: z.enum(RULE_TX_KINDS).optional(),
  debitAccountId: z.string().min(1).optional(),
  creditAccountId: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(9999).optional(),
  isEnabled: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = await req.json();

    if (body?.kind === "merchant") {
      const parsed = PatchMerchantRuleSchema.parse(body);
      if (parsed.matchPattern && parsed.matchType === "REGEX") {
        new RegExp(parsed.matchPattern, "i");
      }
      await db
        .update(merchantRules)
        .set({
          ...(parsed.matchPattern !== undefined && { matchPattern: parsed.matchPattern }),
          ...(parsed.matchType !== undefined && { matchType: parsed.matchType }),
          ...(parsed.sourcePattern !== undefined && { sourcePattern: parsed.sourcePattern }),
          ...(parsed.overrideDescription !== undefined && {
            overrideDescription: parsed.overrideDescription,
          }),
          ...(parsed.txKind !== undefined && { txKind: parsed.txKind }),
          ...(parsed.debitAccountId !== undefined && { debitAccountId: parsed.debitAccountId }),
          ...(parsed.creditAccountId !== undefined && { creditAccountId: parsed.creditAccountId }),
          ...(parsed.priority !== undefined && { priority: parsed.priority }),
          ...(parsed.isEnabled !== undefined && { isEnabled: parsed.isEnabled }),
        })
        .where(eq(merchantRules.id, id));
      return NextResponse.json({ ok: true });
    }

    const parsed = PatchIngestRuleSchema.parse(body);
    if (parsed.regexPattern) {
      new RegExp(parsed.regexPattern, "i");
    }

    await db
      .update(ingestRules)
      .set({
        ...(parsed.name !== undefined && { name: parsed.name }),
        ...(parsed.sourcePattern !== undefined && { sourcePattern: parsed.sourcePattern }),
        ...(parsed.regexPattern !== undefined && { regexPattern: parsed.regexPattern }),
        ...(parsed.amountGroup !== undefined && { amountGroup: parsed.amountGroup }),
        ...(parsed.merchantGroup !== undefined && { merchantGroup: parsed.merchantGroup }),
        ...(parsed.accountGroup !== undefined && { accountGroup: parsed.accountGroup }),
        ...(parsed.defaultAccountId !== undefined && { defaultAccountId: parsed.defaultAccountId }),
        ...(parsed.priority !== undefined && { priority: parsed.priority }),
        ...(parsed.isEnabled !== undefined && { isEnabled: parsed.isEnabled }),
      })
      .where(eq(ingestRules.id, id));

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "更新規則失敗" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") ?? "ingest";

  if (kind === "merchant") {
    await db.delete(merchantRules).where(eq(merchantRules.id, id));
  } else {
    await db.delete(ingestRules).where(eq(ingestRules.id, id));
  }

  return NextResponse.json({ ok: true });
}
