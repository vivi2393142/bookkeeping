import { eq, sql } from "drizzle-orm";
import { AppShell } from "@/components/app-shell";
import { getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { accounts, journalEntries, transactions } from "@/lib/db/schema";
import { getNetWorthSummary } from "@/lib/ledger/service";

export const dynamic = "force-dynamic";

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  BANK: "銀行帳戶",
  CREDIT_CARD: "信用卡",
  RECEIVABLE: "應收代墊款",
  INVESTMENT: "投資帳戶",
  LOAN: "貸款",
};

export default async function AccountsPage() {
  const user = await getSessionUser();
  if (!user) {
    return null;
  }

  await ensureDefaultAccounts();
  const netWorth = await getNetWorthSummary();

  const rows = await db
    .select({
      id: accounts.id,
      name: accounts.name,
      type: accounts.type,
      subtype: accounts.subtype,
      includeInTotal: accounts.includeInTotal,
      balance: sql<number>`COALESCE(SUM(CASE WHEN ${transactions.status} = 'POSTED' THEN ${journalEntries.baseAmountMinor} ELSE 0 END), 0)`,
    })
    .from(accounts)
    .leftJoin(journalEntries, eq(accounts.id, journalEntries.accountId))
    .leftJoin(transactions, eq(journalEntries.transactionId, transactions.id))
    .where(sql`${accounts.type} IN ('ASSET', 'LIABILITY')`)
    .groupBy(accounts.id);

  const grouped = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = row.subtype ?? (row.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  return (
    <AppShell title="資產">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 text-center">
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">資產</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-success)]">
              {netWorth.totalAssets.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">負債</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-alert)]">
              {netWorth.totalLiabilities.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">淨總額</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold">
              {netWorth.netTotal.toLocaleString()}
            </p>
          </div>
        </div>

        {Array.from(grouped.entries()).map(([subtype, list]) => (
          <section
            key={subtype}
            className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {SUBTYPE_LABELS[subtype] ?? subtype}
              </span>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {list.map((acc) => {
                const bal = Number(acc.balance);
                return (
                  <div
                    key={acc.id}
                    className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span>{acc.name}</span>
                      {!acc.includeInTotal && (
                        <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                          不計總額
                        </span>
                      )}
                    </div>
                    <span
                      className={`tabular-nums font-medium ${
                        acc.type === "LIABILITY" && bal < 0
                          ? "text-[var(--status-alert)]"
                          : ""
                      }`}
                    >
                      {bal.toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
