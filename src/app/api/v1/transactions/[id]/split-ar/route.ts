import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { accounts, counterparties } from "@/lib/db/schema";
import { convertExpenseToAr } from "@/lib/ledger/ar-service";

const SplitArSchema = z.object({
  splits: z
    .array(
      z.object({
        counterpartyName: z.string().min(1),
        amount: z.number().int().positive(),
      })
    )
    .min(1),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = SplitArSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid split payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const arAcc = await db
      .select()
      .from(accounts)
      .where(eq(accounts.subtype, "RECEIVABLE"))
      .limit(1);
    if (!arAcc[0]) {
      return NextResponse.json(
        { error: "找不到 AR 帳戶" },
        { status: 400 }
      );
    }

    const resolvedSplits: Array<{ counterpartyId: string; amount: number }> = [];
    for (const s of parsed.data.splits) {
      const name = s.counterpartyName.trim();
      const existing = await db
        .select()
        .from(counterparties)
        .where(eq(counterparties.name, name))
        .limit(1);
      let cpId = existing[0]?.id;
      if (!cpId) {
        cpId = crypto.randomUUID();
        await db.insert(counterparties).values({ id: cpId, name });
      }
      resolvedSplits.push({ counterpartyId: cpId, amount: s.amount });
    }

    const result = await convertExpenseToAr({
      transactionId: id,
      arAccountId: arAcc[0].id,
      splits: resolvedSplits,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to split AR" },
      { status: 400 }
    );
  }
}
