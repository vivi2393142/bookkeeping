import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  accounts,
  creditCardConfigs,
  exchangeRates,
  journalEntries,
  recurringRules,
  transactions,
} from "@/lib/db/schema";
import { calculateCreditCardDates } from "./credit-card";
import { FX_RATE_SCALE } from "./money";

export interface LedgerTxEntryDTO {
  id: string;
  accountId: string;
  accountName: string;
  accountType: string;
  amount: number;
  currency: string;
  baseAmountMinor: number;
}

export interface LedgerTxRowDTO {
  id: string;
  postedAt: string;
  description: string;
  memo: string | null;
  status: string;
  source: string;
  entries: LedgerTxEntryDTO[];
}

export async function getMonthLedgerData(monthKey: string): Promise<{
  items: LedgerTxRowDTO[];
  needsReviewCount: number;
}> {
  const [y, m] = monthKey.split("-").map(Number);
  const start = new Date(Date.UTC(y!, m! - 1, 1)).toISOString();
  const end = new Date(Date.UTC(y!, m!, 1)).toISOString();

  const [txList, reviewRows, allAccounts] = await Promise.all([
    db
      .select()
      .from(transactions)
      .where(
        and(gte(transactions.postedAt, start), lt(transactions.postedAt, end))
      )
      .orderBy(desc(transactions.postedAt))
      .limit(300),
    db
      .select({ id: transactions.id })
      .from(transactions)
      .where(eq(transactions.status, "NEEDS_REVIEW")),
    db.select().from(accounts),
  ]);

  const accMap = new Map(allAccounts.map((a) => [a.id, a]));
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

  const items: LedgerTxRowDTO[] = txList.map((tx) => ({
    id: tx.id,
    postedAt: tx.postedAt,
    description: tx.description,
    memo: tx.memo,
    status: tx.status,
    source: tx.source,
    entries: (entriesByTx.get(tx.id) ?? []).map((e) => ({
      id: e.id,
      accountId: e.accountId,
      accountName: accMap.get(e.accountId)?.name ?? e.accountId,
      accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
      amount: e.amount,
      currency: e.currency,
      baseAmountMinor: e.baseAmountMinor,
    })),
  }));

  return { items, needsReviewCount: reviewRows.length };
}

export async function getAccountsWithCycles() {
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

  const now = new Date();
  const cardCycles = new Map<
    string,
    { thisCycleSpent: number; nextCycleSpent: number; thisMonthKey: string }
  >();

  if (ccConfigs.length > 0) {
    const ccIds = Array.from(new Set(ccConfigs.map((c) => c.accountId)));
    const twoMonthsAgoIso = new Date(
      now.getTime() - 65 * 24 * 60 * 60 * 1000
    ).toISOString();
    const ccEntries = await db
      .select({
        accountId: journalEntries.accountId,
        baseAmountMinor: journalEntries.baseAmountMinor,
        postedAt: transactions.postedAt,
      })
      .from(journalEntries)
      .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
      .where(
        and(
          eq(transactions.status, "POSTED"),
          inArray(journalEntries.accountId, ccIds),
          lt(journalEntries.baseAmountMinor, 0),
          gte(transactions.postedAt, twoMonthsAgoIso)
        )
      );

    for (const cfg of ccConfigs) {
      const currentCycle = calculateCreditCardDates(
        now,
        cfg.statementClosingDay,
        cfg.paymentDueDay
      );
      cardCycles.set(cfg.accountId, {
        thisCycleSpent: 0,
        nextCycleSpent: 0,
        thisMonthKey: currentCycle.statementMonthKey,
      });
    }

    for (const e of ccEntries) {
      const cfg = ccMap.get(e.accountId);
      const bucket = cardCycles.get(e.accountId);
      if (!cfg || !bucket) continue;

      const txCycle = calculateCreditCardDates(
        new Date(e.postedAt),
        cfg.statementClosingDay,
        cfg.paymentDueDay
      );
      const spend = -e.baseAmountMinor;
      if (txCycle.statementMonthKey === bucket.thisMonthKey) {
        bucket.nextCycleSpent += spend;
      }
    }

    for (const r of rows) {
      const bucket = cardCycles.get(r.id);
      if (bucket) {
        bucket.thisCycleSpent = Math.max(
          0,
          -Number(r.balanceTwd) - bucket.nextCycleSpent
        );
      }
    }
  }

  return rows.map((r) => ({
    ...r,
    creditCardConfig: ccMap.get(r.id) ?? null,
    cycleSummary: cardCycles.get(r.id) ?? null,
  }));
}

export async function getStatsData(
  period: string,
  refDateStr: string,
  targetType: "EXPENSE" | "INCOME"
) {
  const ref = refDateStr ? new Date(refDateStr) : new Date();
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const d = ref.getUTCDate();

  let range: { start: string; end: string; label: string } | null = null;
  if (period === "week") {
    const day = ref.getUTCDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const startDt = new Date(Date.UTC(y, m, d + diffToMon));
    const endDt = new Date(Date.UTC(y, m, d + diffToMon + 7));
    range = {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${startDt.toISOString().slice(0, 10)} ~ ${new Date(endDt.getTime() - 86400000).toISOString().slice(0, 10)}`,
    };
  } else if (period === "month") {
    const startDt = new Date(Date.UTC(y, m, 1));
    const endDt = new Date(Date.UTC(y, m + 1, 1));
    range = {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${y} 年 ${m + 1} 月`,
    };
  } else if (period === "year") {
    const startDt = new Date(Date.UTC(y, 0, 1));
    const endDt = new Date(Date.UTC(y + 1, 0, 1));
    range = {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${y} 年`,
    };
  }

  const allAccounts = await db.select().from(accounts);
  const accMap = new Map(allAccounts.map((a) => [a.id, a]));
  const conditions = [eq(transactions.status, "POSTED")];
  if (range) {
    conditions.push(
      gte(transactions.postedAt, range.start),
      lt(transactions.postedAt, range.end)
    );
  }

  const rows = await db
    .select({
      accountId: journalEntries.accountId,
      baseAmountMinor: sql<number>`COALESCE(SUM(${journalEntries.baseAmountMinor}), 0)`,
    })
    .from(journalEntries)
    .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(and(...conditions))
    .groupBy(journalEntries.accountId);

  let totalIncome = 0;
  let totalExpense = 0;
  const byParent = new Map<
    string,
    {
      id: string;
      name: string;
      amount: number;
      children: Map<string, { id: string; name: string; amount: number }>;
    }
  >();

  for (const r of rows) {
    const acc = accMap.get(r.accountId);
    if (!acc) continue;
    const sumVal = Number(r.baseAmountMinor);
    if (acc.type === "INCOME") totalIncome += -sumVal;
    if (acc.type === "EXPENSE") totalExpense += sumVal;
    if (acc.type !== targetType) continue;
    const amt = targetType === "EXPENSE" ? sumVal : -sumVal;
    if (amt <= 0) continue;

    const parent = acc.parentId ? accMap.get(acc.parentId) : acc;
    const parentId = parent?.id ?? acc.id;
    const parentName = parent?.name ?? acc.name;
    let group = byParent.get(parentId);
    if (!group) {
      group = { id: parentId, name: parentName, amount: 0, children: new Map() };
      byParent.set(parentId, group);
    }
    group.amount += amt;
    if (acc.parentId) {
      const existingSub = group.children.get(acc.id);
      if (existingSub) existingSub.amount += amt;
      else group.children.set(acc.id, { id: acc.id, name: acc.name, amount: amt });
    }
  }

  const totalTarget = targetType === "EXPENSE" ? totalExpense : totalIncome;
  const breakdown = Array.from(byParent.values())
    .sort((a, b) => b.amount - a.amount)
    .map((g) => ({
      id: g.id,
      name: g.name,
      amount: g.amount,
      percent: totalTarget > 0 ? Math.round((g.amount / totalTarget) * 1000) / 10 : 0,
      children: Array.from(g.children.values()).sort((a, b) => b.amount - a.amount),
    }));

  return {
    period,
    label: range?.label ?? "全部時間",
    totalIncome,
    totalExpense,
    breakdown,
  };
}

export async function getReviewItemsData() {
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

  return { items, accounts: allAccounts };
}

export async function getRatesAndRecurringData() {
  const [rateRows, ruleRows, accRows] = await Promise.all([
    db.select().from(exchangeRates),
    db.select().from(recurringRules),
    db
      .select()
      .from(accounts)
      .where(eq(accounts.isArchived, false))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name)),
  ]);

  return {
    rates: rateRows.map((r) => ({
      currency: r.currency,
      rateToTwd: r.rateScaled / FX_RATE_SCALE,
    })),
    rules: ruleRows,
    accounts: accRows,
  };
}
