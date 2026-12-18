import { NextResponse } from "next/server";
import { and, eq, inArray, lte } from "drizzle-orm";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { accounts, journalEntries, transactions } from "@/lib/db/schema";

function getMonthKeysEndingAt(monthKey: string, count: number): string[] {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    keys.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
    );
  }
  return keys;
}

function getMonthEndIso(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  return new Date(Date.UTC(y, m, 1)).toISOString();
}

function getMonthStartIso(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  return new Date(Date.UTC(y, m, 1)).toISOString();
}

interface BreakdownRow {
  accountId: string;
  name: string;
  amount: number;
  percent: number;
}

function toBreakdownRows(map: Map<string, { name: string; amount: number }>): {
  total: number;
  items: BreakdownRow[];
} {
  let total = 0;
  for (const v of map.values()) total += v.amount;
  const items = Array.from(map.entries())
    .map(([accountId, v]) => ({
      accountId,
      name: v.name,
      amount: v.amount,
      percent: total > 0 ? Math.round((v.amount / total) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
  return { total, items };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const url = new URL(req.url);
  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthParam = url.searchParams.get("month")?.trim() ?? defaultMonth;
  const month = /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : defaultMonth;

  const monthKeys = getMonthKeysEndingAt(month, 6);
  const endIso = getMonthEndIso(month);
  const startIso = getMonthStartIso(month);

  // 1. All POSTED journal entries for this account up to end of selected month
  const rows = await db
    .select({
      txId: transactions.id,
      postedAt: transactions.postedAt,
      baseAmountMinor: journalEntries.baseAmountMinor,
    })
    .from(journalEntries)
    .innerJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(
      and(
        eq(journalEntries.accountId, id),
        eq(transactions.status, "POSTED"),
        lte(transactions.postedAt, endIso)
      )
    );

  // Compute cumulative closing balance at end of each of the 6 months
  const monthEndBounds = monthKeys.map((k) => ({
    monthKey: k,
    endIso: getMonthEndIso(k),
  }));
  const series = monthEndBounds.map(({ monthKey, endIso: bound }) => {
    let balance = 0;
    for (const r of rows) {
      if (r.postedAt < bound) {
        balance += r.baseAmountMinor;
      }
    }
    return {
      monthKey,
      label: `${Number(monthKey.slice(5, 7))}月`,
      balance,
    };
  });

  // 2. Breakdown for transactions within selected month
  const monthRows = rows.filter(
    (r) => r.postedAt >= startIso && r.postedAt < endIso
  );
  const monthTxIds = Array.from(new Set(monthRows.map((r) => r.txId)));

  const expensesMap = new Map<string, { name: string; amount: number }>();
  const incomesMap = new Map<string, { name: string; amount: number }>();
  const transfersOutMap = new Map<string, { name: string; amount: number }>();
  const transfersInMap = new Map<string, { name: string; amount: number }>();

  if (monthTxIds.length > 0) {
    const [allAccounts, allMonthEntries] = await Promise.all([
      db.select().from(accounts),
      db
        .select()
        .from(journalEntries)
        .where(inArray(journalEntries.transactionId, monthTxIds)),
    ]);
    const accMap = new Map(allAccounts.map((a) => [a.id, a]));
    const entriesByTx = new Map<string, typeof allMonthEntries>();
    for (const e of allMonthEntries) {
      const list = entriesByTx.get(e.transactionId) ?? [];
      list.push(e);
      entriesByTx.set(e.transactionId, list);
    }

    for (const txId of monthTxIds) {
      const txEntries = entriesByTx.get(txId) ?? [];
      const selfLeg = txEntries.find((e) => e.accountId === id);
      if (!selfLeg) continue;
      const otherLegs = txEntries.filter((e) => e.accountId !== id);

      for (const other of otherLegs) {
        const otherAcc = accMap.get(other.accountId);
        if (!otherAcc) continue;
        const absAmt = Math.abs(other.baseAmountMinor);
        if (absAmt === 0) continue;

        if (otherAcc.type === "EXPENSE") {
          const parentName = otherAcc.parentId
            ? accMap.get(otherAcc.parentId)?.name
            : null;
          const displayName = parentName
            ? `${parentName} / ${otherAcc.name}`
            : otherAcc.name;
          const cur = expensesMap.get(otherAcc.id) ?? {
            name: displayName,
            amount: 0,
          };
          cur.amount += absAmt;
          expensesMap.set(otherAcc.id, cur);
        } else if (otherAcc.type === "INCOME") {
          const parentName = otherAcc.parentId
            ? accMap.get(otherAcc.parentId)?.name
            : null;
          const displayName = parentName
            ? `${parentName} / ${otherAcc.name}`
            : otherAcc.name;
          const cur = incomesMap.get(otherAcc.id) ?? {
            name: displayName,
            amount: 0,
          };
          cur.amount += absAmt;
          incomesMap.set(otherAcc.id, cur);
        } else if (otherAcc.type === "ASSET" || otherAcc.type === "LIABILITY") {
          if (selfLeg.baseAmountMinor < 0) {
            const cur = transfersOutMap.get(otherAcc.id) ?? {
              name: otherAcc.name,
              amount: 0,
            };
            cur.amount += absAmt;
            transfersOutMap.set(otherAcc.id, cur);
          } else if (selfLeg.baseAmountMinor > 0) {
            const cur = transfersInMap.get(otherAcc.id) ?? {
              name: otherAcc.name,
              amount: 0,
            };
            cur.amount += absAmt;
            transfersInMap.set(otherAcc.id, cur);
          }
        }
      }
    }
  }

  return NextResponse.json({
    month,
    series,
    expenses: toBreakdownRows(expensesMap),
    incomes: toBreakdownRows(incomesMap),
    transfersOut: toBreakdownRows(transfersOutMap),
    transfersIn: toBreakdownRows(transfersInMap),
  });
}
