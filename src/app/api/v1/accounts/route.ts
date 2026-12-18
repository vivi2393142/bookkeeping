import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import {
  ACCOUNT_SUBTYPES,
  ACCOUNT_TYPES,
  accounts,
  creditCardConfigs,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import { calculateCreditCardDates } from "@/lib/ledger/credit-card";
import { FX_RATE_SCALE } from "@/lib/ledger/money";
import { recordTransaction } from "@/lib/ledger/service";

const CreditCardConfigSchema = z.object({
  creditLimit: z.number().int().min(0).default(0),
  statementClosingDay: z.number().int().min(1).max(31),
  paymentDueDay: z.number().int().min(1).max(31),
  autoDebitAccountId: z.string().nullable().optional(),
  autoDebitEnabled: z.boolean().default(false),
});

const CreateAccountSchema = z.object({
  name: z.string().min(1),
  type: z.enum(ACCOUNT_TYPES),
  subtype: z.enum(ACCOUNT_SUBTYPES).nullable().optional(),
  currency: z.string().length(3).default("TWD"),
  parentId: z.string().nullable().optional(),
  includeInTotal: z.boolean().default(true),
  openingBalance: z.number().int().optional(),
  creditCardConfig: CreditCardConfigSchema.optional(),
});

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();

  const rows = await db
    .select({
      id: accounts.id,
      parentId: accounts.parentId,
      name: accounts.name,
      type: accounts.type,
      subtype: accounts.subtype,
      currency: accounts.currency,
      includeInTotal: accounts.includeInTotal,
      isArchived: accounts.isArchived,
      sortOrder: accounts.sortOrder,
      balanceTwd: sql<number>`COALESCE(SUM(CASE WHEN ${transactions.status} = 'POSTED' THEN ${journalEntries.baseAmountMinor} ELSE 0 END), 0)`,
    })
    .from(accounts)
    .leftJoin(journalEntries, eq(accounts.id, journalEntries.accountId))
    .leftJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .groupBy(accounts.id)
    .orderBy(asc(accounts.sortOrder), asc(accounts.name));

  const ccConfigs = await db.select().from(creditCardConfigs);
  const ccMap = new Map(ccConfigs.map((c) => [c.accountId, c]));

  // Compute current statement cycle vs next cycle spend for credit cards
  const now = new Date();
  const cardCycles = new Map<
    string,
    { thisCycleSpent: number; nextCycleSpent: number; thisMonthKey: string }
  >();

  if (ccConfigs.length > 0) {
    const ccIds = new Set(ccConfigs.map((c) => c.accountId));
    const ccEntries = await db
      .select({
        accountId: journalEntries.accountId,
        baseAmountMinor: journalEntries.baseAmountMinor,
        postedAt: transactions.postedAt,
      })
      .from(journalEntries)
      .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
      .where(eq(transactions.status, "POSTED"));

    const prevRefDate = new Date(now);
    prevRefDate.setMonth(prevRefDate.getMonth() - 1);
    const prevCycleMap = new Map<string, string>();

    for (const cfg of ccConfigs) {
      const currentCycle = calculateCreditCardDates(
        now,
        cfg.statementClosingDay,
        cfg.paymentDueDay
      );
      const prevCycle = calculateCreditCardDates(
        prevRefDate,
        cfg.statementClosingDay,
        cfg.paymentDueDay
      );
      prevCycleMap.set(cfg.accountId, prevCycle.statementMonthKey);
      cardCycles.set(cfg.accountId, {
        thisCycleSpent: 0,
        nextCycleSpent: 0,
        thisMonthKey: currentCycle.statementMonthKey,
      });
    }

    for (const e of ccEntries) {
      if (!ccIds.has(e.accountId) || e.baseAmountMinor >= 0) continue;
      const cfg = ccMap.get(e.accountId);
      const bucket = cardCycles.get(e.accountId);
      if (!cfg || !bucket) continue;

      const txCycle = calculateCreditCardDates(
        new Date(e.postedAt),
        cfg.statementClosingDay,
        cfg.paymentDueDay
      );
      const spend = -e.baseAmountMinor;
      const prevKey = prevCycleMap.get(e.accountId);
      if (txCycle.statementMonthKey === bucket.thisMonthKey) {
        bucket.nextCycleSpent += spend; // unbilled current accruing cycle
      } else if (prevKey && txCycle.statementMonthKey === prevKey) {
        bucket.thisCycleSpent += spend; // previous billed statement cycle
      }
    }
  }

  return NextResponse.json({
    accounts: rows.map((r) => ({
      ...r,
      creditCardConfig: ccMap.get(r.id) ?? null,
      cycleSummary: cardCycles.get(r.id) ?? null,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid account payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const id = crypto.randomUUID();
  await db.insert(accounts).values({
    id,
    name: d.name.trim(),
    type: d.type,
    subtype: d.subtype ?? null,
    currency: d.currency.toUpperCase(),
    parentId: d.parentId ?? null,
    includeInTotal: d.includeInTotal,
  });

  if (d.subtype === "CREDIT_CARD" && d.creditCardConfig) {
    await db.insert(creditCardConfigs).values({
      accountId: id,
      creditLimit: d.creditCardConfig.creditLimit,
      statementClosingDay: d.creditCardConfig.statementClosingDay,
      paymentDueDay: d.creditCardConfig.paymentDueDay,
      autoDebitAccountId: d.creditCardConfig.autoDebitAccountId ?? null,
      autoDebitEnabled: d.creditCardConfig.autoDebitEnabled,
    });
  }

  if (d.openingBalance && d.openingBalance !== 0) {
    const equityAccs = await db
      .select()
      .from(accounts)
      .where(eq(accounts.type, "EQUITY"))
      .limit(1);
    let eqId = equityAccs[0]?.id;
    if (!eqId) {
      eqId = crypto.randomUUID();
      await db.insert(accounts).values({
        id: eqId,
        name: "開帳與結餘調整",
        type: "EQUITY",
        includeInTotal: true,
      });
    }

    await recordTransaction({
      postedAt: new Date().toISOString(),
      description: `起始金額（${d.name.trim()}）`,
      status: "POSTED",
      source: "MANUAL",
      entries: [
        {
          accountId: id,
          amount: d.openingBalance,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: d.openingBalance,
        },
        {
          accountId: eqId,
          amount: -d.openingBalance,
          currency: "TWD",
          exchangeRateScaled: FX_RATE_SCALE,
          baseAmountMinor: -d.openingBalance,
        },
      ],
    });
  }

  return NextResponse.json({ id }, { status: 201 });
}

const ReorderAccountsSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = ReorderAccountsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid reorder payload", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  await db.transaction(async (tx) => {
    for (let i = 0; i < parsed.data.orderedIds.length; i++) {
      await tx
        .update(accounts)
        .set({ sortOrder: i + 1 })
        .where(eq(accounts.id, parsed.data.orderedIds[i]!));
    }
  });

  return NextResponse.json({ ok: true });
}
