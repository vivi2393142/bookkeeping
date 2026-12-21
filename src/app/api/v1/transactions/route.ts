import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq, gte, inArray, like, lt, lte, or } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import {
  accounts,
  counterparties,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import {
  extractCounterpartyNameFromDesc,
  isPayableAccount,
  isReceivableAccount,
} from "@/lib/ledger/ar-service";
import { computeFxRateScaled, FX_RATE_SCALE } from "@/lib/ledger/money";
import { recordTransaction, type JournalLineInput } from "@/lib/ledger/service";

const ManualTransactionSchema = z.object({
  kind: z.enum(["EXPENSE", "INCOME", "TRANSFER"]),
  postedAt: z.string().optional(),
  description: z.string().min(1),
  memo: z.string().optional(),
  amount: z.number().int().positive(),
  currency: z.string().length(3).default("TWD"),
  /** Locked TWD integer amount when currency !== "TWD" */
  baseAmountTwd: z.number().int().positive().optional(),
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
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
  transferFee: z
    .object({
      amount: z.number().int().positive(),
      expenseAccountId: z.string().min(1).optional(),
    })
    .optional(),
});

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();
  const url = new URL(req.url);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const month = url.searchParams.get("month")?.trim() ?? ""; // YYYY-MM
  const fromDate = url.searchParams.get("from")?.trim() ?? ""; // YYYY-MM-DD
  const toDate = url.searchParams.get("to")?.trim() ?? ""; // YYYY-MM-DD
  const accountId = url.searchParams.get("accountId")?.trim() ?? "";
  const categoryId = url.searchParams.get("categoryId")?.trim() ?? "";
  const minAmountRaw = url.searchParams.get("minAmount")?.trim() ?? "";
  const maxAmountRaw = url.searchParams.get("maxAmount")?.trim() ?? "";
  const limit = Math.min(500, Math.max(10, Number(url.searchParams.get("limit") ?? 100)));

  const allAccounts = await db.select().from(accounts);
  const accMap = new Map(allAccounts.map((a) => [a.id, a]));

  const conditions = [];
  if (query) {
    conditions.push(
      or(
        like(transactions.description, `%${query}%`),
        like(transactions.memo, `%${query}%`)
      )
    );
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(fromDate)) {
    conditions.push(gte(transactions.postedAt, `${fromDate}T00:00:00.000Z`));
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    conditions.push(lte(transactions.postedAt, `${toDate}T23:59:59.999Z`));
  }
  if (!fromDate && !toDate && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number);
    const start = new Date(Date.UTC(y!, m! - 1, 1)).toISOString();
    const end = new Date(Date.UTC(y!, m!, 1)).toISOString();
    conditions.push(
      and(gte(transactions.postedAt, start), lt(transactions.postedAt, end))
    );
  }

  if (accountId) {
    conditions.push(
      inArray(
        transactions.id,
        db
          .select({ id: journalEntries.transactionId })
          .from(journalEntries)
          .where(eq(journalEntries.accountId, accountId))
      )
    );
  }

  if (categoryId) {
    const childIds = allAccounts
      .filter((a) => a.parentId === categoryId)
      .map((a) => a.id);
    const targetIds = [categoryId, ...childIds];
    conditions.push(
      inArray(
        transactions.id,
        db
          .select({ id: journalEntries.transactionId })
          .from(journalEntries)
          .where(inArray(journalEntries.accountId, targetIds))
      )
    );
  }

  const minAmt = minAmountRaw !== "" ? Number(minAmountRaw) : null;
  const maxAmt = maxAmountRaw !== "" ? Number(maxAmountRaw) : null;
  if (minAmt !== null && Number.isFinite(minAmt) && minAmt >= 0) {
    conditions.push(
      inArray(
        transactions.id,
        db
          .select({ id: journalEntries.transactionId })
          .from(journalEntries)
          .where(gte(journalEntries.baseAmountMinor, Math.round(minAmt)))
      )
    );
  }
  if (maxAmt !== null && Number.isFinite(maxAmt) && maxAmt >= 0) {
    conditions.push(
      inArray(
        transactions.id,
        db
          .select({ id: journalEntries.transactionId })
          .from(journalEntries)
          .where(
            and(
              gte(journalEntries.baseAmountMinor, 1),
              lte(journalEntries.baseAmountMinor, Math.round(maxAmt))
            )
          )
      )
    );
  }

  const txList = await db
    .select()
    .from(transactions)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(transactions.postedAt))
    .limit(limit);

  const txIds = txList.map((t) => t.id);
  const allEntries =
    txIds.length > 0
      ? await db
          .select()
          .from(journalEntries)
          .where(inArray(journalEntries.transactionId, txIds))
      : [];

  const entriesByTx = new Map<string, typeof allEntries>();
  for (const e of allEntries) {
    const list = entriesByTx.get(e.transactionId) ?? [];
    list.push(e);
    entriesByTx.set(e.transactionId, list);
  }

  const results = txList.map((tx) => ({
    ...tx,
    entries: (entriesByTx.get(tx.id) ?? []).map((e) => ({
      ...e,
      accountName: accMap.get(e.accountId)?.name ?? e.accountId,
      accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
    })),
  }));

  return NextResponse.json({ transactions: results });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    await ensureDefaultAccounts();
    const body = await req.json();
    const parsed = ManualTransactionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid transaction payload", issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const currency = d.currency.toUpperCase();
    const baseTwd = currency === "TWD" ? d.amount : (d.baseAmountTwd ?? d.amount);
    const rateScaled =
      currency === "TWD"
        ? FX_RATE_SCALE
        : computeFxRateScaled(baseTwd, d.amount, currency);

    const postedAt = d.postedAt
      ? new Date(d.postedAt).toISOString()
      : new Date().toISOString();

    const entries: JournalLineInput[] = [];

    if (d.kind === "EXPENSE" && d.apPayable) {
      const cpName = d.apPayable.counterpartyName.trim();
      const existingCp = await db
        .select()
        .from(counterparties)
        .where(eq(counterparties.name, cpName))
        .limit(1);

      let cpId = existingCp[0]?.id;
      if (!cpId) {
        cpId = crypto.randomUUID();
        await db.insert(counterparties).values({ id: cpId, name: cpName });
      }

      const apAccounts = await db
        .select()
        .from(accounts)
        .where(
          and(eq(accounts.type, "LIABILITY"), eq(accounts.subtype, "RECEIVABLE"))
        )
        .limit(1);
      let apAccountId = apAccounts[0]?.id;
      if (!apAccountId) {
        apAccountId = crypto.randomUUID();
        await db.insert(accounts).values({
          id: apAccountId,
          name: "AP",
          type: "LIABILITY",
          subtype: "RECEIVABLE",
          currency: "TWD",
          includeInTotal: true,
        });
      }

      entries.push(
        {
          accountId: d.toAccountId,
          amount: baseTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: baseTwd,
        },
        {
          accountId: apAccountId,
          amount: -baseTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: -baseTwd,
          arAttachment: {
            counterpartyId: cpId,
            originalAmount: baseTwd,
            direction: "PAYABLE",
            status: "OPEN",
          },
        }
      );
    } else if (d.kind === "EXPENSE" && d.arSplits && d.arSplits.length > 0) {
      const arTotal = d.arSplits.reduce((s, x) => s + x.amountTwd, 0);
      if (arTotal > baseTwd) {
        return NextResponse.json(
          { error: "代墊總額不可超過消費總額" },
          { status: 400 }
        );
      }

      const arAccounts = await db
        .select()
        .from(accounts)
        .where(eq(accounts.subtype, "RECEIVABLE"))
        .limit(1);
      const arAccountId = arAccounts[0]?.id;
      if (!arAccountId) {
        return NextResponse.json(
          { error: "找不到應收帳款 (AR) 帳戶" },
          { status: 400 }
        );
      }

      const personalTwd = baseTwd - arTotal;
      if (personalTwd > 0) {
        entries.push({
          accountId: d.toAccountId,
          amount: personalTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: personalTwd,
        });
      }

      for (const split of d.arSplits) {
        const cpName = split.counterpartyName.trim();
        const existingCp = await db
          .select()
          .from(counterparties)
          .where(eq(counterparties.name, cpName))
          .limit(1);

        let cpId = existingCp[0]?.id;
        if (!cpId) {
          cpId = crypto.randomUUID();
          await db.insert(counterparties).values({ id: cpId, name: cpName });
        }

        entries.push({
          accountId: arAccountId,
          amount: split.amountTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: split.amountTwd,
          arAttachment: {
            counterpartyId: cpId,
            originalAmount: split.amountTwd,
            status: "OPEN",
          },
        });
      }

      entries.push({
        accountId: d.fromAccountId,
        amount: -d.amount,
        currency,
        exchangeRateScaled: rateScaled,
        baseAmountMinor: -baseTwd,
      });
    } else if (d.kind === "EXPENSE") {
      entries.push(
        {
          accountId: d.toAccountId,
          amount: baseTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: baseTwd,
        },
        {
          accountId: d.fromAccountId,
          amount: -d.amount,
          currency,
          exchangeRateScaled: rateScaled,
          baseAmountMinor: -baseTwd,
        }
      );
    } else if (d.kind === "INCOME") {
      entries.push(
        {
          accountId: d.toAccountId,
          amount: d.amount,
          currency,
          exchangeRateScaled: rateScaled,
          baseAmountMinor: baseTwd,
        },
        {
          accountId: d.fromAccountId,
          amount: -baseTwd,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: -baseTwd,
        }
      );
    } else {
      // TRANSFER: automatically create OPEN AR/AP records if transferring to/from RECEIVABLE
      const involvedAccounts = await db
        .select()
        .from(accounts)
        .where(inArray(accounts.id, [d.toAccountId, d.fromAccountId]));
      const toAcc = involvedAccounts.find((a) => a.id === d.toAccountId);
      const fromAcc = involvedAccounts.find((a) => a.id === d.fromAccountId);

      let toArAttachment: JournalLineInput["arAttachment"] | undefined;
      let fromArAttachment: JournalLineInput["arAttachment"] | undefined;

      const resolveCounterpartyFromDesc = async (fallback: string) => {
        const cpName = extractCounterpartyNameFromDesc(d.description, fallback);
        const existingCp = await db
          .select()
          .from(counterparties)
          .where(eq(counterparties.name, cpName))
          .limit(1);
        let cpId = existingCp[0]?.id;
        if (!cpId) {
          cpId = crypto.randomUUID();
          await db.insert(counterparties).values({ id: cpId, name: cpName });
        }
        return cpId;
      };

      if (toAcc && isReceivableAccount(toAcc)) {
        const cpId = await resolveCounterpartyFromDesc("一般應收款");
        toArAttachment = {
          counterpartyId: cpId,
          originalAmount: baseTwd,
          direction: "RECEIVABLE",
          status: "OPEN",
        };
      } else if (fromAcc && isPayableAccount(fromAcc)) {
        const cpId = await resolveCounterpartyFromDesc("一般應付款");
        fromArAttachment = {
          counterpartyId: cpId,
          originalAmount: baseTwd,
          direction: "PAYABLE",
          status: "OPEN",
        };
      } else if (toAcc && isPayableAccount(toAcc)) {
        const cpId = await resolveCounterpartyFromDesc("一般應付款");
        toArAttachment = {
          counterpartyId: cpId,
          originalAmount: baseTwd,
          direction: "PAYABLE",
          status: "OPEN",
        };
      }

      entries.push(
        {
          accountId: d.toAccountId,
          amount: d.amount,
          currency,
          exchangeRateScaled: rateScaled,
          baseAmountMinor: baseTwd,
          ...(toArAttachment ? { arAttachment: toArAttachment } : {}),
        },
        {
          accountId: d.fromAccountId,
          amount: -d.amount,
          currency,
          exchangeRateScaled: rateScaled,
          baseAmountMinor: -baseTwd,
          ...(fromArAttachment ? { arAttachment: fromArAttachment } : {}),
        }
      );
    }

    const result = await recordTransaction({
      postedAt,
      description: d.description,
      memo: d.memo ?? null,
      status: "POSTED",
      source: "MANUAL",
      entries,
    });

    // If TRANSFER includes a fee, record a separate balanced Expense transaction
    let feeTransactionId: string | null = null;
    if (d.kind === "TRANSFER" && d.transferFee && d.transferFee.amount > 0) {
      let feeExpenseId = d.transferFee.expenseAccountId;
      if (!feeExpenseId) {
        const expAccs = await db
          .select()
          .from(accounts)
          .where(eq(accounts.type, "EXPENSE"));
        feeExpenseId =
          expAccs.find((a) => a.name.includes("手續費"))?.id ??
          expAccs.find((a) => a.name === "其他")?.id ??
          expAccs[0]?.id;
      }

      if (feeExpenseId) {
        const feeRes = await recordTransaction({
          postedAt,
          description: `手續費（${d.description}）`,
          memo: d.memo ?? null,
          status: "POSTED",
          source: "MANUAL",
          entries: [
            {
              accountId: feeExpenseId,
              amount: d.transferFee.amount,
              currency: "TWD",
              exchangeRateScaled: FX_RATE_SCALE,
              baseAmountMinor: d.transferFee.amount,
            },
            {
              accountId: d.fromAccountId,
              amount: -d.transferFee.amount,
              currency: "TWD",
              exchangeRateScaled: FX_RATE_SCALE,
              baseAmountMinor: -d.transferFee.amount,
            },
          ],
        });
        feeTransactionId = feeRes.transactionId;
      }
    }

    return NextResponse.json(
      { ...result, feeTransactionId },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create transaction" },
      { status: 500 }
    );
  }
}
