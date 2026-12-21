import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  accounts,
  arRecords,
  counterparties,
  journalEntries,
  merchantRules,
  transactions,
} from "@/lib/db/schema";
import {
  extractCounterpartyNameFromDesc,
  isPayableAccount,
  isReceivableAccount,
} from "@/lib/ledger/ar-service";

const ApproveReviewSchema = z.object({
  transactionId: z.string().min(1),
  description: z.string().min(1).optional(),
  debitAccountId: z.string().min(1).optional(),
  creditAccountId: z.string().min(1).optional(),
  rememberMerchantPattern: z.string().min(1).optional(),
  mode: z.enum(["EXPENSE", "TRANSFER", "AR"]).optional(),
  arDirection: z.enum(["RECEIVABLE", "PAYABLE"]).optional(),
  counterpartyName: z.string().optional(),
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

      let finalDebitAccId = d.debitAccountId ?? debitLeg?.accountId;
      let finalCreditAccId = d.creditAccountId ?? creditLeg?.accountId;

      const resolveCpId = async (rawName: string, fallback: string) => {
        const cpName = extractCounterpartyNameFromDesc(rawName, fallback);
        const existingCp = await tx
          .select({ id: counterparties.id })
          .from(counterparties)
          .where(eq(counterparties.name, cpName))
          .limit(1);
        if (existingCp[0]?.id) return existingCp[0].id;
        const cpId = crypto.randomUUID();
        await tx.insert(counterparties).values({ id: cpId, name: cpName });
        return cpId;
      };

      if (d.mode === "AR" && debitLeg && creditLeg) {
        const dir = d.arDirection ?? "RECEIVABLE";
        const [txRow] = await tx
          .select({ description: transactions.description })
          .from(transactions)
          .where(eq(transactions.id, d.transactionId))
          .limit(1);
        const cpSource =
          d.counterpartyName?.trim() || d.description || txRow?.description || "";
        const cpId = await resolveCpId(
          cpSource,
          dir === "PAYABLE" ? "一般應付款" : "一般應收款"
        );

        if (dir === "RECEIVABLE") {
          const arAccRows = await tx
            .select()
            .from(accounts)
            .where(
              and(eq(accounts.type, "ASSET"), eq(accounts.subtype, "RECEIVABLE"))
            )
            .limit(1);
          let arAccountId = arAccRows[0]?.id;
          if (!arAccountId) {
            arAccountId = crypto.randomUUID();
            await tx.insert(accounts).values({
              id: arAccountId,
              name: "AR",
              type: "ASSET",
              subtype: "RECEIVABLE",
              currency: "TWD",
              includeInTotal: true,
            });
          }
          finalDebitAccId = arAccountId;
          await tx
            .update(journalEntries)
            .set({ accountId: arAccountId })
            .where(eq(journalEntries.id, debitLeg.id));
          if (d.creditAccountId) {
            await tx
              .update(journalEntries)
              .set({ accountId: d.creditAccountId })
              .where(eq(journalEntries.id, creditLeg.id));
          }
          await tx.insert(arRecords).values({
            id: crypto.randomUUID(),
            journalEntryId: debitLeg.id,
            counterpartyId: cpId,
            originalAmount: debitLeg.baseAmountMinor,
            direction: "RECEIVABLE",
            status: "OPEN",
          });
        } else {
          const apAccRows = await tx
            .select()
            .from(accounts)
            .where(
              and(eq(accounts.type, "LIABILITY"), eq(accounts.subtype, "RECEIVABLE"))
            )
            .limit(1);
          let apAccountId = apAccRows[0]?.id;
          if (!apAccountId) {
            apAccountId = crypto.randomUUID();
            await tx.insert(accounts).values({
              id: apAccountId,
              name: "AP",
              type: "LIABILITY",
              subtype: "RECEIVABLE",
              currency: "TWD",
              includeInTotal: true,
            });
          }
          finalCreditAccId = apAccountId;
          if (d.debitAccountId) {
            await tx
              .update(journalEntries)
              .set({ accountId: d.debitAccountId })
              .where(eq(journalEntries.id, debitLeg.id));
          }
          await tx
            .update(journalEntries)
            .set({ accountId: apAccountId })
            .where(eq(journalEntries.id, creditLeg.id));
          await tx.insert(arRecords).values({
            id: crypto.randomUUID(),
            journalEntryId: creditLeg.id,
            counterpartyId: cpId,
            originalAmount: Math.abs(creditLeg.baseAmountMinor),
            direction: "PAYABLE",
            status: "OPEN",
          });
        }
      } else {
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

        if (d.mode === "TRANSFER" && debitLeg && creditLeg) {
          const [debitAcc] = finalDebitAccId
            ? await tx
                .select()
                .from(accounts)
                .where(eq(accounts.id, finalDebitAccId))
                .limit(1)
            : [];
          const [creditAcc] = finalCreditAccId
            ? await tx
                .select()
                .from(accounts)
                .where(eq(accounts.id, finalCreditAccId))
                .limit(1)
            : [];
          if (debitAcc && isReceivableAccount(debitAcc)) {
            const cpId = await resolveCpId(d.description ?? "", "一般應收款");
            await tx.insert(arRecords).values({
              id: crypto.randomUUID(),
              journalEntryId: debitLeg.id,
              counterpartyId: cpId,
              originalAmount: debitLeg.baseAmountMinor,
              direction: "RECEIVABLE",
              status: "OPEN",
            });
          } else if (creditAcc && isPayableAccount(creditAcc)) {
            const cpId = await resolveCpId(d.description ?? "", "一般應付款");
            await tx.insert(arRecords).values({
              id: crypto.randomUUID(),
              journalEntryId: creditLeg.id,
              counterpartyId: cpId,
              originalAmount: Math.abs(creditLeg.baseAmountMinor),
              direction: "PAYABLE",
              status: "OPEN",
            });
          }
        }
      }

      if (d.rememberMerchantPattern && finalDebitAccId && d.mode !== "AR") {
        await tx.insert(merchantRules).values({
          id: crypto.randomUUID(),
          matchPattern: d.rememberMerchantPattern.trim(),
          matchType: "EXACT",
          debitAccountId: finalDebitAccId,
          creditAccountId: finalCreditAccId ?? null,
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
