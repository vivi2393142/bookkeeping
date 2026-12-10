import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { accounts, journalEntries, transactions } from "@/lib/db/schema";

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
  const items: LedgerTxRowDTO[] = [];

  for (const tx of txList) {
    const entries = await db
      .select()
      .from(journalEntries)
      .where(eq(journalEntries.transactionId, tx.id));

    items.push({
      id: tx.id,
      postedAt: tx.postedAt,
      description: tx.description,
      memo: tx.memo,
      status: tx.status,
      source: tx.source,
      entries: entries.map((e) => ({
        id: e.id,
        accountId: e.accountId,
        accountName: accMap.get(e.accountId)?.name ?? e.accountId,
        accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
        amount: e.amount,
        currency: e.currency,
        baseAmountMinor: e.baseAmountMinor,
      })),
    });
  }

  return { items, needsReviewCount: reviewRows.length };
}
