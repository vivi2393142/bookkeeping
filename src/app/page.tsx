import Link from "next/link";
import { ArrowRight, CheckSquare, HandCoins, Plus } from "lucide-react";
import { desc, eq, sql } from "drizzle-orm";
import { AppShell } from "@/components/app-shell";
import { isGoogleAuthConfigured, getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import {
  accounts,
  arRecords,
  journalEntries,
  transactions,
} from "@/lib/db/schema";
import { getNetWorthSummary } from "@/lib/ledger/service";

export const dynamic = "force-dynamic";

function formatTwd(amount: number): string {
  return Math.round(amount).toLocaleString("zh-TW");
}

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-semibold">MoneyLog</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          個人專屬複式記帳系統，請使用白名單 Google 帳號登入。
        </p>
        <a
          href="/api/auth/login"
          className="rounded-xl bg-[var(--accent)] px-6 py-3 text-sm font-semibold text-[var(--accent-foreground)]"
        >
          使用 Google 帳號登入
        </a>
      </main>
    );
  }

  await ensureDefaultAccounts();
  const netWorth = await getNetWorthSummary();

  const reviewRows = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.status, "NEEDS_REVIEW"));

  const openArRows = await db
    .select({ originalAmount: arRecords.originalAmount })
    .from(arRecords)
    .where(eq(arRecords.status, "OPEN"));
  const openArTotal = openArRows.reduce((s, r) => s + r.originalAmount, 0);

  const accountBalances = await db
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

  const recentTxs = await db
    .select()
    .from(transactions)
    .orderBy(desc(transactions.postedAt))
    .limit(6);

  return (
    <AppShell>
      <div className="flex flex-col gap-4">
        {!isGoogleAuthConfigured() && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-secondary)]">
            目前為本機測試模式（尚未設定 Google 白名單登入）。可於{" "}
            <Link href="/settings" className="underline">
              設定中心
            </Link>{" "}
            匯入你的 Money Manager `.xlsx` 開始測試。
          </div>
        )}

        {/* Money Manager 3-column Net Worth Summary */}
        <section
          aria-label="資產負債總覽"
          className="grid grid-cols-3 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <div className="text-right">
            <p className="text-xs text-[var(--text-secondary)]">資產</p>
            <p className="tabular-nums mt-1 text-base font-semibold text-[var(--status-success)] sm:text-lg">
              <span className="mr-0.5 text-[11px] font-normal">NT$</span>
              {formatTwd(netWorth.totalAssets)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--text-secondary)]">負債</p>
            <p className="tabular-nums mt-1 text-base font-semibold text-[var(--status-alert)] sm:text-lg">
              <span className="mr-0.5 text-[11px] font-normal">NT$</span>
              {formatTwd(netWorth.totalLiabilities)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--text-secondary)]">淨總額</p>
            <p className="tabular-nums mt-1 text-base font-semibold text-[var(--text-primary)] sm:text-lg">
              <span className="mr-0.5 text-[11px] font-normal">NT$</span>
              {formatTwd(netWorth.netTotal)}
            </p>
          </div>
        </section>

        {/* Action Badges: Quick Entry + Review + AR */}
        <div className="grid grid-cols-2 gap-3">
          <Link
            href="/review"
            className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 transition-colors hover:bg-[var(--surface-subtle)]"
          >
            <div className="flex items-center gap-2.5">
              <CheckSquare className="h-4 w-4 text-[var(--status-warning)]" />
              <div>
                <p className="text-xs text-[var(--text-secondary)]">待審核箱</p>
                <p className="tabular-nums text-sm font-semibold">
                  {reviewRows.length} 筆待確認
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[var(--text-secondary)]" />
          </Link>

          <Link
            href="/receivables"
            className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 transition-colors hover:bg-[var(--surface-subtle)]"
          >
            <div className="flex items-center gap-2.5">
              <HandCoins className="h-4 w-4 text-[var(--status-success)]" />
              <div>
                <p className="text-xs text-[var(--text-secondary)]">未收代墊 AR</p>
                <p className="tabular-nums text-sm font-semibold">
                  NT$ {formatTwd(openArTotal)}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[var(--text-secondary)]" />
          </Link>
        </div>

        {/* Quick Entry CTA */}
        <Link
          href="/quick"
          className="flex items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3.5 text-sm font-semibold text-[var(--accent-foreground)]"
        >
          <Plus className="h-4 w-4" />
          手動記一筆（支出 / 收入 / 轉帳 / 拆帳）
        </Link>

        {/* Accounts Overview */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">帳戶餘額</h2>
            <span className="text-xs text-[var(--text-secondary)]">
              共 {accountBalances.length} 個帳戶
            </span>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {accountBalances.slice(0, 12).map((acc) => {
              const bal = Number(acc.balance);
              return (
                <div
                  key={acc.id}
                  className="flex items-center justify-between py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{acc.name}</span>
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
                        : "text-[var(--text-primary)]"
                    }`}
                  >
                    NT$ {formatTwd(bal)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Recent Transactions */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">近期交易</h2>
            <Link
              href="/transactions"
              className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              查看全部 →
            </Link>
          </div>
          {recentTxs.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-secondary)]">
              尚無交易紀錄，可點上方「手動記一筆」或至設定頁匯入 `.xlsx`。
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {recentTxs.map((tx) => (
                <div
                  key={tx.id}
                  className="flex items-center justify-between py-2.5 text-sm"
                >
                  <div>
                    <p className="font-medium">{tx.description}</p>
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      {tx.postedAt.slice(0, 10)} · {tx.source}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      tx.status === "NEEDS_REVIEW"
                        ? "bg-[var(--status-warning)]/15 text-[var(--status-warning)]"
                        : "bg-[var(--surface-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {tx.status === "NEEDS_REVIEW" ? "待審核" : "已入帳"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
