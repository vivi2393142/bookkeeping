import { NextResponse } from "next/server";
import { and, eq, gte, lt } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { accounts, journalEntries, transactions } from "@/lib/db/schema";

function getPeriodRange(
  period: string,
  refDateStr: string
): { start: string; end: string; label: string } | null {
  const ref = refDateStr ? new Date(refDateStr) : new Date();
  const y = ref.getUTCFullYear();
  const m = ref.getUTCMonth();
  const d = ref.getUTCDate();

  if (period === "week") {
    const day = ref.getUTCDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const startDt = new Date(Date.UTC(y, m, d + diffToMon));
    const endDt = new Date(Date.UTC(y, m, d + diffToMon + 7));
    return {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${startDt.toISOString().slice(0, 10)} ~ ${new Date(endDt.getTime() - 86400000).toISOString().slice(0, 10)}`,
    };
  }
  if (period === "month") {
    const startDt = new Date(Date.UTC(y, m, 1));
    const endDt = new Date(Date.UTC(y, m + 1, 1));
    return {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${y} 年 ${m + 1} 月`,
    };
  }
  if (period === "year") {
    const startDt = new Date(Date.UTC(y, 0, 1));
    const endDt = new Date(Date.UTC(y + 1, 0, 1));
    return {
      start: startDt.toISOString(),
      end: endDt.toISOString(),
      label: `${y} 年`,
    };
  }
  return null;
}

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await ensureDefaultAccounts();
  const url = new URL(req.url);
  const period = url.searchParams.get("period") ?? "month";
  const ref = url.searchParams.get("ref") ?? new Date().toISOString().slice(0, 10);
  const targetType = url.searchParams.get("type") === "INCOME" ? "INCOME" : "EXPENSE";

  const range = getPeriodRange(period, ref);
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
      baseAmountMinor: journalEntries.baseAmountMinor,
    })
    .from(journalEntries)
    .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(and(...conditions));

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
    if (acc.type === "INCOME") totalIncome += -r.baseAmountMinor;
    if (acc.type === "EXPENSE") totalExpense += r.baseAmountMinor;

    if (acc.type !== targetType) continue;
    const amt = targetType === "EXPENSE" ? r.baseAmountMinor : -r.baseAmountMinor;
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

  return NextResponse.json({
    period,
    label: range?.label ?? "全部時間",
    totalIncome,
    totalExpense,
    breakdown,
  });
}
