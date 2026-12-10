"use client";

import * as React from "react";
import { Search, Split } from "lucide-react";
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

export default function TransactionsPage() {
  const [query, setQuery] = React.useState("");
  const [items, setItems] = React.useState<TxRow[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [splitTarget, setSplitTarget] = React.useState<TxRow | null>(null);
  const [cpName, setCpName] = React.useState("");
  const [splitAmt, setSplitAmt] = React.useState("");
  const [feedback, setFeedback] = React.useState<string | null>(null);

  const load = React.useCallback(async (q: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/v1/transactions?limit=80&q=${encodeURIComponent(q)}`
      );
      const data = await res.json();
      setItems(data.transactions ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      load(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, load]);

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
    load(query);
  }

  return (
    <AppShell title="交易明細與搜尋">
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
          <Search className="h-4 w-4 text-[var(--text-secondary)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋摘要、店名、備註（支援 1.8 萬筆即時查詢）..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] outline-none"
          />
        </div>

        {loading ? (
          <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
            載入中...
          </p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-secondary)]">
            查無符合條件的交易紀錄
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((tx) => {
              const totalTwd = tx.entries
                .filter((e) => e.baseAmountMinor > 0)
                .reduce((s, e) => s + e.baseAmountMinor, 0);
              const isSimpleExpense =
                tx.entries.length === 2 &&
                tx.entries.some((e) => e.accountType === "EXPENSE");

              return (
                <div
                  key={tx.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {tx.description}
                      </p>
                      <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                        {tx.postedAt.slice(0, 16).replace("T", " ")} ·{" "}
                        {tx.entries
                          .map(
                            (e) =>
                              `${e.accountName} (${e.baseAmountMinor > 0 ? "+" : ""}${e.baseAmountMinor})`
                          )
                          .join(" / ")}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="tabular-nums text-sm font-semibold">
                        NT$ {totalTwd.toLocaleString()}
                      </span>
                      {isSimpleExpense && (
                        <button
                          type="button"
                          onClick={() => {
                            setSplitTarget(tx);
                            setSplitAmt(String(totalTwd));
                            setFeedback(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <Split className="h-3 w-3" />
                          轉 AR
                        </button>
                      )}
                    </div>
                  </div>
                </div>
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
                轉為代墊款 (AR)：{splitTarget.description}
              </h3>
              <div className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  <span>代墊對象名稱</span>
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
                  <span>代墊台幣金額（全額或部分拆帳）</span>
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
                    確認轉 AR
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
