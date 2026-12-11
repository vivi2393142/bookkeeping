import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { QuickEntryForm } from "@/components/quick-entry-form";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import {
  accounts,
  exchangeRates,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import { FX_RATE_SCALE } from "@/lib/ledger/money";

export const dynamic = "force-dynamic";

export default async function QuickEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;
  await ensureDefaultAccounts();

  const [accRows, rateRows] = await Promise.all([
    db
      .select()
      .from(accounts)
      .where(eq(accounts.isArchived, false))
      .orderBy(asc(accounts.sortOrder), asc(accounts.name)),
    db.select().from(exchangeRates),
  ]);

  let initialTransaction:
    | {
        id: string;
        postedAt: string;
        description: string;
        memo: string | null;
        entries: Array<{
          accountId: string;
          accountType: string;
          baseAmountMinor: number;
        }>;
      }
    | undefined;

  if (id) {
    const txRows = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, id))
      .limit(1);
    const tx = txRows[0];
    if (tx) {
      const entries = await db
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.transactionId, id));
      const accMap = new Map(accRows.map((a) => [a.id, a]));
      initialTransaction = {
        id: tx.id,
        postedAt: tx.postedAt,
        description: tx.description,
        memo: tx.memo,
        entries: entries.map((e) => ({
          accountId: e.accountId,
          accountType: accMap.get(e.accountId)?.type ?? "EXPENSE",
          baseAmountMinor: e.baseAmountMinor,
        })),
      };
    }
  }

  return (
    <AppShell
      title={id ? "編輯" : "記一筆"}
      showFab={false}
      showNav={false}
      headerLeft={
        <Link
          href="/"
          className="-ml-1 inline-flex items-center gap-0.5 rounded-lg py-1 pr-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label="返回"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>返回</span>
        </Link>
      }
    >
      <QuickEntryForm
        initialAccounts={accRows}
        initialRates={rateRows.map((r) => ({
          currency: r.currency,
          rateToTwd: r.rateScaled / FX_RATE_SCALE,
        }))}
        {...(id ? { editTransactionId: id } : {})}
        {...(initialTransaction ? { initialTransaction } : {})}
      />
    </AppShell>
  );
}
