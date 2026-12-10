import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  accounts,
  journalEntries,
  merchantRules,
  transactions,
} from "@/lib/db/schema";

const ApproveReviewSchema = z.object({
  transactionId: z.string().min(1),
  description: z.string().min(1).optional(),
  debitAccountId: z.string().min(1).optional(),
  creditAccountId: z.string().min(1).optional(),
  rememberMerchantPattern: z.string().min(1).optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const pendingTxs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.status, "NEEDS_REVIEW"))
    .orderBy(desc(transactions.postedAt));

  const allAccounts = await db.select().from(accounts);
  const accMap = new Map(allAccounts.map((a) => [a.id, a]));

  const items = [];
  for (const tx of pendingTxs) {
    const entries = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.transactionId, tx.id));
    items.push({
      ...tx,
      entries: entries.map((e) => ({
        ...e,
        accountName: accMap.get(e.accountId)?.name ?? e.accountId,
        accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
      })),
    });
  }

  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = ApproveReviewSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid review payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    await db.transaction(async (tx) => {
      await tx
        .update(transactions)
        .set({
          status: "POSTED",
          ...(d.description ? { description: d.description } : {}),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(transactions.id, d.transactionId));

      const entries = await tx
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.transactionId, d.transactionId));

      const debitLeg = entries.find((e) => e.baseAmountMinor > 0);
      const creditLeg = entries.find((e) => e.baseAmountMinor < 0);

      if (d.debitAccountId && debitLeg) {
        await tx
          .update(journalEntries)
          .set({ accountId: d.debitAccountId })
          .where(eq(journalEntries.id, debitLeg.id));
      }
      if (d.creditAccountId && creditLeg) {
        await tx
          .update(journalEntries)
          .set({ accountId: d.creditAccountId })
          .where(eq(journalEntries.id, creditLeg.id));
      }

      if (d.rememberMerchantPattern && (d.debitAccountId || debitLeg)) {
        await tx.insert(merchantRules).values({
          id: crypto.randomUUID(),
          matchPattern: d.rememberMerchantPattern.trim(),
          matchType: "EXACT",
          debitAccountId: d.debitAccountId ?? debitLeg!.accountId,
          creditAccountId: d.creditAccountId ?? null,
          priority: 50,
        });
      }
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Approval failed" },
      { status: 500 }
    );
  }
}
