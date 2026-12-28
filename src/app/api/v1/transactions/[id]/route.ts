import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import {
  accounts,
  arRecords,
  counterparties,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import {
  convertExpenseToAr,
  extractCounterpartyNameFromDesc,
  isPayableAccount,
  isReceivableAccount,
} from "@/lib/ledger/ar-service";
import { validateTransactionBalance } from "@/lib/ledger/balance";
import { FX_RATE_SCALE } from "@/lib/ledger/money";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const txRows = await db
    .select()
    .from(transactions)
    .where(eq(transactions.id, id))
    .limit(1);

  const tx = txRows[0];
  if (!tx) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  const entries = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.transactionId, id));

  const allAccounts = await db.select().from(accounts);
  const accMap = new Map(allAccounts.map((a) => [a.id, a]));

  return NextResponse.json({
    transaction: {
      ...tx,
      entries: entries.map((e) => ({
        ...e,
        accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
      })),
    },
  });
}

const UpdateTxSchema = z.object({
  postedAt: z.string().optional(),
  description: z.string().min(1).optional(),
  memo: z.string().nullable().optional(),
  amountTwd: z.number().int().positive().optional(),
  debitAccountId: z.string().min(1).optional(),
  creditAccountId: z.string().min(1).optional(),
  arSplits: z
    .array(
      z.object({
        counterpartyName: z.string().min(1),
        amountTwd: z.number().int().positive(),
      })
    )
    .optional(),
  apPayable: z
    .object({
      counterpartyName: z.string().min(1),
    })
    .optional(),
  arCounterpartyName: z.string().optional(),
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
    const parsed = UpdateTxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid update payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    await db.transaction(async (tx) => {
      await tx
        .update(transactions)
        .set({
          ...(d.postedAt ? { postedAt: new Date(d.postedAt).toISOString() } : {}),
          ...(d.description ? { description: d.description.trim() } : {}),
          ...(d.memo !== undefined ? { memo: d.memo } : {}),
          updatedAt: new Date().toISOString(),
        })
        .where(eq(transactions.id, id));

      const entries = await tx
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.transactionId, id));

      if (entries.length === 2) {
        const debitLeg = entries.find((e) => e.baseAmountMinor > 0) ?? entries[0];
        const creditLeg =
          entries.find((e) => e.baseAmountMinor < 0) ??
          entries.find((e) => e.id !== debitLeg?.id);
        if (debitLeg && creditLeg) {
          const newAmt = d.amountTwd ?? debitLeg.baseAmountMinor;
          const newDebitAcc = d.debitAccountId ?? debitLeg.accountId;
          const newCreditAcc = d.creditAccountId ?? creditLeg.accountId;

          validateTransactionBalance([
            { baseAmountMinor: newAmt },
            { baseAmountMinor: -newAmt },
          ]);

          await tx
            .update(journalEntries)
            .set({
              accountId: newDebitAcc,
              ...(d.amountTwd !== undefined
                ? {
                    amount: newAmt,
                    currency: "TWD",
                    exchangeRateScaled: FX_RATE_SCALE,
                    baseAmountMinor: newAmt,
                  }
                : {}),
            })
            .where(eq(journalEntries.id, debitLeg.id));

          await tx
            .update(journalEntries)
            .set({
              accountId: newCreditAcc,
              ...(d.amountTwd !== undefined
                ? {
                    amount: -newAmt,
                    currency: "TWD",
                    exchangeRateScaled: FX_RATE_SCALE,
                    baseAmountMinor: -newAmt,
                  }
                : {}),
            })
            .where(eq(journalEntries.id, creditLeg.id));

          // Ensure transfers into an AR/AP account have an OPEN AR/AP record
          const [debitAcc] = await tx
            .select()
            .from(accounts)
            .where(eq(accounts.id, newDebitAcc))
            .limit(1);
          const [creditAcc] = await tx
            .select()
            .from(accounts)
            .where(eq(accounts.id, newCreditAcc))
            .limit(1);
          if (debitAcc && isReceivableAccount(debitAcc)) {
            const existingAr = await tx
              .select({ id: arRecords.id })
              .from(arRecords)
              .where(eq(arRecords.journalEntryId, debitLeg.id))
              .limit(1);
            const txRow = await tx
              .select({ description: transactions.description })
              .from(transactions)
              .where(eq(transactions.id, id))
              .limit(1);
            const rawDesc = d.description ?? txRow[0]?.description ?? "";
            const cpName =
              d.arCounterpartyName?.trim() ||
              extractCounterpartyNameFromDesc(rawDesc, "一般應收款");
            const existingCp = await tx
              .select({ id: counterparties.id })
              .from(counterparties)
              .where(eq(counterparties.name, cpName))
              .limit(1);
            let cpId = existingCp[0]?.id;
            if (!cpId) {
              cpId = crypto.randomUUID();
              await tx.insert(counterparties).values({ id: cpId, name: cpName });
            }
            if (!existingAr[0]) {
              await tx.insert(arRecords).values({
                id: crypto.randomUUID(),
                journalEntryId: debitLeg.id,
                counterpartyId: cpId,
                originalAmount: newAmt,
                direction: "RECEIVABLE",
                status: "OPEN",
              });
            } else if (d.arCounterpartyName?.trim() || d.amountTwd !== undefined) {
              await tx
                .update(arRecords)
                .set({
                  counterpartyId: cpId,
                  originalAmount: newAmt,
                  status: "OPEN",
                })
                .where(eq(arRecords.id, existingAr[0].id));
            }
          } else if (creditAcc && isPayableAccount(creditAcc)) {
            const existingAp = await tx
              .select({ id: arRecords.id })
              .from(arRecords)
              .where(eq(arRecords.journalEntryId, creditLeg.id))
              .limit(1);
            if (!existingAp[0]) {
              const txRow = await tx
                .select({ description: transactions.description })
                .from(transactions)
                .where(eq(transactions.id, id))
                .limit(1);
              const rawDesc = d.description ?? txRow[0]?.description ?? "";
              const cpName = extractCounterpartyNameFromDesc(rawDesc, "一般應付款");
              const existingCp = await tx
                .select({ id: counterparties.id })
                .from(counterparties)
                .where(eq(counterparties.name, cpName))
                .limit(1);
              let cpId = existingCp[0]?.id;
              if (!cpId) {
                cpId = crypto.randomUUID();
                await tx.insert(counterparties).values({ id: cpId, name: cpName });
              }
              await tx.insert(arRecords).values({
                id: crypto.randomUUID(),
                journalEntryId: creditLeg.id,
                counterpartyId: cpId,
                originalAmount: newAmt,
                direction: "PAYABLE",
                status: "OPEN",
              });
            }
          }

          if (d.apPayable) {
            const cpName = d.apPayable.counterpartyName.trim();
            const existingCp = await tx
              .select({ id: counterparties.id })
              .from(counterparties)
              .where(eq(counterparties.name, cpName))
              .limit(1);
            let cpId = existingCp[0]?.id;
            if (!cpId) {
              cpId = crypto.randomUUID();
              await tx.insert(counterparties).values({ id: cpId, name: cpName });
            }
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
            await tx
              .update(journalEntries)
              .set({ accountId: apAccountId })
              .where(eq(journalEntries.id, creditLeg.id));
            const existingAp = await tx
              .select({ id: arRecords.id })
              .from(arRecords)
              .where(eq(arRecords.journalEntryId, creditLeg.id))
              .limit(1);
            if (!existingAp[0]) {
              await tx.insert(arRecords).values({
                id: crypto.randomUUID(),
                journalEntryId: creditLeg.id,
                counterpartyId: cpId,
                originalAmount: newAmt,
                direction: "PAYABLE",
                status: "OPEN",
              });
            }
          }
        }
      }
    });

    if (d.arSplits && d.arSplits.length > 0 && !d.apPayable) {
      const arAccRows = await db
        .select()
        .from(accounts)
        .where(and(eq(accounts.type, "ASSET"), eq(accounts.subtype, "RECEIVABLE")))
        .limit(1);
      let arAccountId = arAccRows[0]?.id;
      if (!arAccountId) {
        arAccountId = crypto.randomUUID();
        await db.insert(accounts).values({
          id: arAccountId,
          name: "AR",
          type: "ASSET",
          subtype: "RECEIVABLE",
          currency: "TWD",
          includeInTotal: true,
        });
      }
      const splits: Array<{ counterpartyId: string; amount: number }> = [];
      for (const s of d.arSplits) {
        const cpName = s.counterpartyName.trim();
        const existingCp = await db
          .select({ id: counterparties.id })
          .from(counterparties)
          .where(eq(counterparties.name, cpName))
          .limit(1);
        let cpId = existingCp[0]?.id;
        if (!cpId) {
          cpId = crypto.randomUUID();
          await db.insert(counterparties).values({ id: cpId, name: cpName });
        }
        splits.push({ counterpartyId: cpId, amount: s.amountTwd });
      }
      await convertExpenseToAr({
        transactionId: id,
        arAccountId,
        splits,
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Update failed" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  await db.delete(transactions).where(eq(transactions.id, id));
  return NextResponse.json({ ok: true });
}
