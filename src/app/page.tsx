import { getSessionUser } from "@/lib/auth";
import { ensureDefaultAccounts } from "@/lib/db/seed";
import { getMonthLedgerData } from "@/lib/ledger/queries";
import { MonthLedgerView } from "@/components/month-ledger-view";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-2xl font-semibold">MoneyLog</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          請使用白名單 Google 帳號登入。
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
  const now = new Date();
  const initialMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const { items, needsReviewCount } = await getMonthLedgerData(initialMonth);

  return (
    <MonthLedgerView
      initialMonth={initialMonth}
      initialItems={items}
      initialReviewCount={needsReviewCount}
    />
  );
}
