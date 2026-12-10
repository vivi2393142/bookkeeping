"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Search, Split } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface TxEntry {
  id: string;
  accountId: string;
  accountName: string;
  accountType: string;
  amount: number;
  currency: string;
  baseAmountMinor: number;
}

interface TxRow {
  id: string;
  postedAt: string;
  description: string;
  memo: string | null;
  status: string;
  source: string;
  entries: TxEntry[];
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

export function MonthLedgerView() {
  const [month, setMonth] = React.useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [showSearch, setShowSearch] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [items, setItems] = React.useState<TxRow[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [splitTarget, setSplitTarget] = React.useState<TxRow | null>(null);
  const [cpName, setCpName] = React.useState("");
  const [splitAmt, setSplitAmt] = React.useState("");
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const touchStartX = React.useRef<number | null>(null);
  const touchStartY = React.useRef<number | null>(null);

  const load = React.useCallback(async (m: string, q: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "300" });
      if (q.trim()) {
        params.set("q", q.trim());
      } else {
        params.set("month", m);
      }
      const res = await fetch(`/api/v1/transactions?${params.toString()}`);
      const data = await res.json();
      setItems(data.transactions ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      load(month, query);
    }, 150);
    return () => clearTimeout(timer);
  }, [month, query, load]);

  function onTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
    touchStartY.current = e.touches[0]?.clientY ?? null;
  }

  function onTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current === null || touchStartY.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartY.current;
    const dx = endX - touchStartX.current;
    const dy = endY - touchStartY.current;
    touchStartX.current = null;
    touchStartY.current = null;

    // Horizontal swipe (> 60px and mostly horizontal) switches month
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !query) {
      setMonth((prev) => shiftMonth(prev, dx < 0 ? 1 : -1));
    }
  }

  let monthIncome = 0;
  let monthExpense = 0;

  const groupedByDay = new Map<string, TxRow[]>();
  for (const tx of items) {
    if (tx.status !== "POSTED") continue;
    const dayKey = tx.postedAt.slice(0, 10);
    const list = groupedByDay.get(dayKey) ?? [];
    list.push(tx);
    groupedByDay.set(dayKey, list);

    for (const e of tx.entries) {
      if (e.accountType === "INCOME") monthIncome += -e.baseAmountMinor;
      if (e.accountType === "EXPENSE") monthExpense += e.baseAmountMinor;
    }
  }

  async function handleSplitAr(e: React.FormEvent) {
    e.preventDefault();
    if (!splitTarget) return;
    setFeedback(null);
    const res = await fetch(`/api/v1/transactions/${splitTarget.id}/split-ar`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        splits: [
          {
            counterpartyName: cpName.trim(),
            amount: Math.round(Number(splitAmt)),
          },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback(data.error ?? "拆帳失敗");
      return;
    }
    setSplitTarget(null);
    setCpName("");
    setSplitAmt("");
    load(month, query);
  }

  return (
    <AppShell
      title="明細"
      headerRight={
        <button
          type="button"
          onClick={() => setShowSearch((v) => !v)}
          aria-label="搜尋交易"
          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Search className="h-4.5 w-4.5" />
        </button>
      }
    >
      <div
        className="flex flex-col gap-3"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {showSearch && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
            <Search className="h-4 w-4 text-[var(--text-secondary)]" />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋店名、內容、備註..."
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
        )}

        {/* Month switcher */}
        {!query && (
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="上個月"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums text-sm font-semibold">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              aria-label="下個月"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* 3-column summary */}
        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-center">
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">收入</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-success)]">
              {monthIncome.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">支出</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-alert)]">
              {monthExpense.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">合計</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--text-primary)]">
              {(monthIncome - monthExpense).toLocaleString()}
            </p>
          </div>
        </div>

        {/* Daily grouped list */}
        {loading ? (
          <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
            載入中...
          </p>
        ) : groupedByDay.size === 0 ? (
          <p className="py-12 text-center text-xs text-[var(--text-secondary)]">
            本月尚無紀錄（可左右滑動切換月份，或點右下角 + 記一筆）
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {Array.from(groupedByDay.entries()).map(([day, dayTxs]) => {
              let dayIncome = 0;
              let dayExpense = 0;
              for (const tx of dayTxs) {
                for (const e of tx.entries) {
                  if (e.accountType === "INCOME") dayIncome += -e.baseAmountMinor;
                  if (e.accountType === "EXPENSE") dayExpense += e.baseAmountMinor;
                }
              }

              return (
              <section
                key={day}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
                  <span className="tabular-nums text-xs font-medium text-[var(--text-secondary)]">
                    {day}
                  </span>
                  <div className="tabular-nums flex items-center gap-3 text-xs font-medium">
                    <span className="text-[var(--status-success)]">
                      $ {dayIncome.toLocaleString()}
                    </span>
                    <span className="text-[var(--status-alert)]">
                      $ {dayExpense.toLocaleString()}
                    </span>
                  </div>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {dayTxs.map((tx) => {
                    const hasExpense = tx.entries.some(
                      (e) => e.accountType === "EXPENSE"
                    );
                    const hasIncome = tx.entries.some(
                      (e) => e.accountType === "INCOME"
                    );
                    const totalTwd = tx.entries
                      .filter((e) => e.baseAmountMinor > 0)
                      .reduce((s, e) => s + e.baseAmountMinor, 0);

                    const catLeg = tx.entries.find(
                      (e) =>
                        e.accountType === "EXPENSE" ||
                        e.accountType === "INCOME"
                    );
                    const payLeg = tx.entries.find(
                      (e) =>
                        e.accountType === "ASSET" ||
                        e.accountType === "LIABILITY"
                    );
                    const isSimpleExpense =
                      tx.entries.length === 2 && hasExpense;

                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">
                              {tx.description}
                            </span>
                          </div>
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {catLeg?.accountName ?? "轉帳"} ·{" "}
                            {payLeg?.accountName ?? ""}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {isSimpleExpense && (
                            <button
                              type="button"
                              onClick={() => {
                                setSplitTarget(tx);
                                setSplitAmt(String(totalTwd));
                                setFeedback(null);
                              }}
                              title="轉為代墊款"
                              className="rounded-md p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
                            >
                              <Split className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span
                            className={`tabular-nums text-sm font-semibold ${
                              hasIncome
                                ? "text-[var(--status-success)]"
                                : hasExpense
                                  ? "text-[var(--status-alert)]"
                                  : "text-[var(--text-primary)]"
                            }`}
                          >
                            {totalTwd.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
              );
            })}
          </div>
        )}

        {splitTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={handleSplitAr}
              className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h3 className="text-base font-semibold">
                轉為代墊款：{splitTarget.description}
              </h3>
              <div className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  <span>對象名稱</span>
                  <input
                    type="text"
                    required
                    value={cpName}
                    onChange={(e) => setCpName(e.target.value)}
                    placeholder="例如：力萱、球友"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  <span>代墊台幣金額</span>
                  <input
                    type="number"
                    required
                    inputMode="numeric"
                    value={splitAmt}
                    onChange={(e) => setSplitAmt(e.target.value)}
                    className="tabular-nums rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>
                {feedback && (
                  <p className="text-xs text-[var(--status-alert)]">{feedback}</p>
                )}
                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSplitTarget(null)}
                    className="rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                  >
                    確認
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
