"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Search,
  Split,
  Trash2,
} from "lucide-react";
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

interface AccountOption {
  id: string;
  name: string;
  type: string;
  isArchived?: boolean;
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
  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [reviewCount, setReviewCount] = React.useState(0);
  const [loading, setLoading] = React.useState(true);

  // Edit transaction modal
  const [editingTx, setEditingTx] = React.useState<TxRow | null>(null);
  const [editDesc, setEditDesc] = React.useState("");
  const [editAmt, setEditAmt] = React.useState("");
  const [editMemo, setEditMemo] = React.useState("");
  const [editDebitId, setEditDebitId] = React.useState("");
  const [editCreditId, setEditCreditId] = React.useState("");

  // Split AR modal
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
      if (q.trim()) params.set("q", q.trim());
      else params.set("month", m);

      const [txRes, sumRes, accRes] = await Promise.all([
        fetch(`/api/v1/transactions?${params.toString()}`),
        fetch("/api/v1/accounts/summary"),
        fetch("/api/v1/accounts"),
      ]);
      const txData = await txRes.json();
      const sumData = await sumRes.json();
      const accData = await accRes.json();
      setItems(txData.transactions ?? []);
      setReviewCount(Number(sumData.needsReviewCount ?? 0));
      setAccounts(
        ((accData.accounts ?? []) as AccountOption[]).filter(
          (a) => !a.isArchived
        )
      );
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

    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !query) {
      setMonth((prev) => shiftMonth(prev, dx < 0 ? 1 : -1));
    }
  }

  function openEdit(tx: TxRow) {
    const debitLeg = tx.entries.find((e) => e.baseAmountMinor > 0);
    const creditLeg = tx.entries.find((e) => e.baseAmountMinor < 0);
    setEditingTx(tx);
    setEditDesc(tx.description);
    setEditAmt(String(debitLeg?.baseAmountMinor ?? 0));
    setEditMemo(tx.memo ?? "");
    setEditDebitId(debitLeg?.accountId ?? "");
    setEditCreditId(creditLeg?.accountId ?? "");
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;
    const res = await fetch(`/api/v1/transactions/${editingTx.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        description: editDesc.trim(),
        memo: editMemo.trim() || null,
        amountTwd: Math.max(1, Math.round(Number(editAmt))),
        debitAccountId: editDebitId || undefined,
        creditAccountId: editCreditId || undefined,
      }),
    });
    if (res.ok) {
      setEditingTx(null);
      load(month, query);
    }
  }

  async function handleDeleteTx(id: string) {
    const res = await fetch(`/api/v1/transactions/${id}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setEditingTx(null);
      load(month, query);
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

  return (
    <AppShell
      title="明細"
      headerRight={
        <div className="flex items-center gap-2">
          {reviewCount > 0 && (
            <Link
              href="/review"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-foreground)]"
            >
              <CheckSquare className="h-3 w-3" />
              待確認 {reviewCount}
            </Link>
          )}
          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            aria-label="搜尋交易"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Search className="h-4.5 w-4.5" />
          </button>
        </div>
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

                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => openEdit(tx)}
                          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">
                              {tx.description}
                            </span>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              {catLeg?.accountName ?? "轉帳"} ·{" "}
                              {payLeg?.accountName ?? ""}
                            </p>
                          </div>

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
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* Edit / Delete Transaction Modal */}
        {editingTx && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
            <form
              onSubmit={handleSaveEdit}
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:rounded-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold">編輯紀錄</h3>
                {editingTx.entries.length === 2 &&
                  editingTx.entries.some((e) => e.accountType === "EXPENSE") && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = editingTx;
                        setEditingTx(null);
                        setSplitTarget(target);
                        setSplitAmt(editAmt);
                        setFeedback(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium"
                    >
                      <Split className="h-3.5 w-3.5" />
                      轉為應收應付
                    </button>
                  )}
              </div>

              <div className="mt-4 flex flex-col gap-3">
                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-16 text-xs text-[var(--text-secondary)]">
                    金額
                  </span>
                  <input
                    type="number"
                    required
                    inputMode="numeric"
                    value={editAmt}
                    onChange={(e) => setEditAmt(e.target.value)}
                    className="tabular-nums flex-1 bg-transparent font-semibold outline-none"
                  />
                </div>

                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-16 text-xs text-[var(--text-secondary)]">
                    內容
                  </span>
                  <input
                    type="text"
                    required
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="flex-1 bg-transparent outline-none"
                  />
                </div>

                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-16 text-xs text-[var(--text-secondary)]">
                    備忘錄
                  </span>
                  <input
                    type="text"
                    value={editMemo}
                    onChange={(e) => setEditMemo(e.target.value)}
                    className="flex-1 bg-transparent outline-none"
                  />
                </div>

                {editingTx.entries.length === 2 && (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs text-[var(--text-secondary)]">
                        借方科目
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {accounts.slice(0, 18).map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setEditDebitId(a.id)}
                            className={`rounded-md border px-2 py-1 text-xs ${
                              editDebitId === a.id
                                ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                                : "border-[var(--border)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {a.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-xs text-[var(--text-secondary)]">
                        貸方帳戶
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {accounts
                          .filter(
                            (a) => a.type === "ASSET" || a.type === "LIABILITY"
                          )
                          .map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => setEditCreditId(a.id)}
                              className={`rounded-md border px-2 py-1 text-xs ${
                                editCreditId === a.id
                                  ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                                  : "border-[var(--border)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {a.name}
                            </button>
                          ))}
                      </div>
                    </div>
                  </>
                )}

                <div className="mt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleDeleteTx(editingTx.id)}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--status-alert)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    刪除
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingTx(null)}
                      className="rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                    >
                      儲存
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Split AR Modal */}
        {splitTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={handleSplitAr}
              className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h3 className="text-base font-semibold">
                轉為應收應付：{splitTarget.description}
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
