"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PeriodPickerPopover } from "@/components/period-picker-popover";
import {
  readClientCache,
  usePrivacyMask,
  writeClientCache,
} from "@/lib/client-cache";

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

interface FilterAccountOption {
  id: string;
  name: string;
  type: string;
  parentId: string | null;
  isArchived: boolean;
}

type SearchPeriodPreset = "all" | "month" | "3m" | "year" | "custom";

function formatLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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

export function MonthLedgerView({
  initialMonth,
  initialItems,
  initialReviewCount,
}: {
  initialMonth?: string;
  initialItems?: TxRow[];
  initialReviewCount?: number;
} = {}) {
  const router = useRouter();
  const [month, setMonth] = React.useState(() => {
    if (initialMonth) return initialMonth;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [showSearch, setShowSearch] = React.useState(false);
  const [showAdvanced, setShowAdvanced] = React.useState(true);
  const [showMonthPicker, setShowMonthPicker] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [searchPeriod, setSearchPeriod] = React.useState<SearchPeriodPreset>("all");
  const [customFrom, setCustomFrom] = React.useState("");
  const [customTo, setCustomTo] = React.useState("");
  const [filterAccountId, setFilterAccountId] = React.useState("");
  const [filterCategoryId, setFilterCategoryId] = React.useState("");
  const [minAmount, setMinAmount] = React.useState("");
  const [maxAmount, setMaxAmount] = React.useState("");
  const [filterAccounts, setFilterAccounts] = React.useState<FilterAccountOption[]>([]);

  const [items, setItems] = React.useState<TxRow[]>(() => initialItems ?? []);
  const [hasLoaded, setHasLoaded] = React.useState(() => Boolean(initialItems));
  const [unauthorized, setUnauthorized] = React.useState(false);
  const [hideAmounts, toggleHideAmounts] = usePrivacyMask();
  const [reviewCount, setReviewCount] = React.useState(
    () => initialReviewCount ?? 0
  );
  const [checkingReview, setCheckingReview] = React.useState(false);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const hasHydratedInitial = React.useRef(Boolean(initialItems));

  const hasAdvancedFilter =
    Boolean(query.trim()) ||
    Boolean(filterAccountId) ||
    Boolean(filterCategoryId) ||
    Boolean(minAmount.trim()) ||
    Boolean(maxAmount.trim()) ||
    (showSearch && searchPeriod !== "month");

  const touchStartX = React.useRef<number | null>(null);
  const touchStartY = React.useRef<number | null>(null);

  React.useEffect(() => {
    const accParam = new URLSearchParams(window.location.search).get("accountId");
    if (accParam) {
      setFilterAccountId(accParam);
      setShowSearch(true);
    }
  }, []);

  React.useEffect(() => {
    if (!showSearch || filterAccounts.length > 0) return;
    fetch("/api/v1/accounts")
      .then((r) => r.json())
      .then((d) => setFilterAccounts(d.accounts ?? []))
      .catch(() => {});
  }, [showSearch, filterAccounts.length]);

  const load = React.useCallback(async () => {
    if (!hasAdvancedFilter) {
      const cached = readClientCache<{
        items: TxRow[];
        needsReviewCount: number;
      }>(`ledger:${month}`);
      if (cached) {
        setItems(cached.items);
        setReviewCount(cached.needsReviewCount);
        setHasLoaded(true);
      }
    }

    const params = new URLSearchParams({ limit: "300" });
    if (query.trim()) params.set("q", query.trim());
    if (filterAccountId) params.set("accountId", filterAccountId);
    if (filterCategoryId) params.set("categoryId", filterCategoryId);
    if (minAmount.trim()) params.set("minAmount", minAmount.trim());
    if (maxAmount.trim()) params.set("maxAmount", maxAmount.trim());

    if (!hasAdvancedFilter) {
      params.set("month", month);
    } else if (searchPeriod === "month") {
      params.set("month", month);
    } else if (searchPeriod === "3m") {
      const end = new Date();
      const start = new Date();
      start.setMonth(start.getMonth() - 3);
      params.set("from", formatLocalYmd(start));
      params.set("to", formatLocalYmd(end));
    } else if (searchPeriod === "year") {
      const y = new Date().getFullYear();
      params.set("from", `${y}-01-01`);
      params.set("to", `${y}-12-31`);
    } else if (searchPeriod === "custom") {
      if (customFrom) params.set("from", customFrom);
      if (customTo) params.set("to", customTo);
    }

    setCheckingReview(true);
    try {
      const [txRes, sumRes] = await Promise.all([
        fetch(`/api/v1/transactions?${params.toString()}`),
        fetch("/api/v1/accounts/summary"),
      ]);
      if (txRes.status === 401 || sumRes.status === 401) {
        setUnauthorized(true);
        return;
      }
      const txData = await txRes.json();
      const sumData = await sumRes.json();
      const nextItems = (txData.transactions ?? []) as TxRow[];
      const nextReview = Number(sumData.needsReviewCount ?? 0);
      setItems(nextItems);
      setReviewCount(nextReview);
      setHasLoaded(true);
      if (!hasAdvancedFilter) {
        writeClientCache(`ledger:${month}`, {
          items: nextItems,
          needsReviewCount: nextReview,
        });
      }
    } finally {
      setCheckingReview(false);
    }
  }, [
    month,
    query,
    filterAccountId,
    filterCategoryId,
    minAmount,
    maxAmount,
    hasAdvancedFilter,
    searchPeriod,
    customFrom,
    customTo,
  ]);

  React.useLayoutEffect(() => {
    if (hasAdvancedFilter) return;
    const cached = readClientCache<{
      items: TxRow[];
      needsReviewCount: number;
    }>(`ledger:${month}`);
    if (cached) {
      setItems(cached.items);
      setReviewCount(cached.needsReviewCount);
      setHasLoaded(true);
    }
  }, [month, hasAdvancedFilter]);

  React.useEffect(() => {
    const onSynced = () => {
      void load();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void load();
      }
    };
    window.addEventListener("moneylog-tx-synced", onSynced);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("moneylog-tx-synced", onSynced);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  React.useEffect(() => {
    // Pre-warm accounts & exchange rates cache so tapping + (/quick) opens instantaneously
    fetch("/api/v1/accounts")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.accounts?.length) writeClientCache("all_accounts", d.accounts);
      })
      .catch(() => {});
    fetch("/api/v1/exchange-rates")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.rates?.length) writeClientCache("exchange_rates", d.rates);
      })
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    if (hasHydratedInitial.current && month === initialMonth && !hasAdvancedFilter) {
      hasHydratedInitial.current = false;
      return;
    }
    if (!hasAdvancedFilter) {
      load();
      return;
    }
    const timer = setTimeout(() => {
      load();
    }, 150);
    return () => clearTimeout(timer);
  }, [month, initialMonth, hasAdvancedFilter, load]);

  React.useEffect(() => {
    const checkSyncError = () => {
      try {
        const err = window.localStorage.getItem("moneylog_sync_error");
        if (err) {
          setSyncError(err);
          window.localStorage.removeItem("moneylog_sync_error");
        }
      } catch {}
    };
    checkSyncError();
    const onSynced = () => {
      checkSyncError();
      void load();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void load();
      }
    };
    window.addEventListener("moneylog-tx-synced", onSynced);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("moneylog-tx-synced", onSynced);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  function resetSearchFilters() {
    setQuery("");
    setSearchPeriod("all");
    setCustomFrom("");
    setCustomTo("");
    setFilterAccountId("");
    setFilterCategoryId("");
    setMinAmount("");
    setMaxAmount("");
  }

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

    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && !hasAdvancedFilter) {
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

  if (unauthorized) {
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

  return (
    <AppShell
      title="明細"
      headerRight={
        <div className="flex items-center gap-2">
          {reviewCount > 0 ? (
            <Link
              href="/review"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-foreground)]"
            >
              {checkingReview ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <CheckSquare className="h-3 w-3" />
              )}
              待審核 {reviewCount}
            </Link>
          ) : checkingReview ? (
            <Link
              href="/review"
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]"
            >
              <Loader2 className="h-3 w-3 animate-spin" />
              待審核…
            </Link>
          ) : null}
          <button
            type="button"
            onClick={toggleHideAmounts}
            aria-label={hideAmounts ? "顯示金額" : "隱藏金額"}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {hideAmounts ? (
              <EyeOff className="h-4.5 w-4.5" />
            ) : (
              <Eye className="h-4.5 w-4.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (showSearch) {
                setShowSearch(false);
                resetSearchFilters();
              } else {
                setShowSearch(true);
              }
            }}
            aria-label="搜尋交易"
            className={`rounded-lg p-1.5 transition-colors ${
              showSearch
                ? "bg-[var(--surface-subtle)] text-[var(--accent)]"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {showSearch ? <X className="h-4.5 w-4.5" /> : <Search className="h-4.5 w-4.5" />}
          </button>
        </div>
      }
    >
      <div
        className="flex flex-col gap-3"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {syncError && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--status-alert)]/40 bg-[var(--status-alert)]/10 px-3 py-2 text-xs text-[var(--status-alert)]">
            <span>{syncError}</span>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              aria-label="關閉錯誤提示"
              className="shrink-0 p-0.5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {showSearch && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
            <div className="flex items-center gap-2 rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜尋店名、內容、備註..."
                className="w-full bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                aria-label="展開或收合進階篩選"
                className={`rounded-md p-1 ${
                  showAdvanced
                    ? "text-[var(--accent)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
            </div>

            {showAdvanced && (
              <div className="flex flex-col gap-2 text-xs">
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--text-secondary)]">期間</span>
                    <select
                      value={searchPeriod}
                      onChange={(e) =>
                        setSearchPeriod(e.target.value as SearchPeriodPreset)
                      }
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                    >
                      <option value="all">全部（總）</option>
                      <option value="month">目前月份</option>
                      <option value="3m">近三個月</option>
                      <option value="year">今年</option>
                      <option value="custom">自訂區間</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--text-secondary)]">資產</span>
                    <select
                      value={filterAccountId}
                      onChange={(e) => setFilterAccountId(e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                    >
                      <option value="">全部資產</option>
                      {filterAccounts
                        .filter((a) => a.type === "ASSET" || a.type === "LIABILITY")
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                            {a.isArchived ? " (隱藏)" : ""}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--text-secondary)]">類別</span>
                    <select
                      value={filterCategoryId}
                      onChange={(e) => setFilterCategoryId(e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                    >
                      <option value="">全部類別</option>
                      {filterAccounts
                        .filter((a) => a.type === "EXPENSE" || a.type === "INCOME")
                        .map((a) => {
                          const parent = a.parentId
                            ? filterAccounts.find((p) => p.id === a.parentId)?.name
                            : null;
                          return (
                            <option key={a.id} value={a.id}>
                              {parent ? `${parent} / ${a.name}` : a.name}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                </div>

                {searchPeriod === "custom" && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={customFrom}
                      onChange={(e) => setCustomFrom(e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={customTo}
                      onChange={(e) => setCustomTo(e.target.value)}
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
                    />
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                    金額
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder="最小"
                    value={minAmount}
                    onChange={(e) => setMinAmount(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <span className="text-[var(--text-secondary)]">～</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder="最大"
                    value={maxAmount}
                    onChange={(e) => setMaxAmount(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={resetSearchFilters}
                    className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    重設
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>符合條件：{items.length} 筆（最多顯示 300 筆）</span>
            </div>
          </div>
        )}

        {!hasAdvancedFilter && (
          <div className="relative">
            <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, -1))}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="上個月"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowMonthPicker((v) => !v)}
                className="tabular-nums rounded-lg px-3 py-1 text-sm font-semibold hover:bg-[var(--surface-subtle)]"
              >
                {formatMonthLabel(month)}
              </button>
              <button
                type="button"
                onClick={() => setMonth((m) => shiftMonth(m, 1))}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="下個月"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {showMonthPicker && (
              <div className="absolute inset-x-0 top-full z-40 mt-1.5">
                <PeriodPickerPopover
                  mode="month"
                  refDate={`${month}-01`}
                  onSelectDate={(next) => setMonth(next.slice(0, 7))}
                  onClose={() => setShowMonthPicker(false)}
                />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 text-center">
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">收入</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-success)]">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : monthIncome.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">支出</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-alert)]">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : monthExpense.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">合計</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--text-primary)]">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : (monthIncome - monthExpense).toLocaleString()}
            </p>
          </div>
        </div>

        {!hasLoaded ? (
          <div className="flex flex-col gap-3">
            <div className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
            <div className="h-24 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
          </div>
        ) : groupedByDay.size === 0 ? (
          <p className="py-12 text-center text-xs text-[var(--text-secondary)]">
            本月尚無紀錄（可左右滑動切換月份，或點右下角 + 記一筆）
          </p>
        ) : (
          <div className="flex flex-col gap-2">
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
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1">
                    <span className="tabular-nums text-[11px] font-medium text-[var(--text-secondary)]">
                      {day}
                    </span>
                    <div className="tabular-nums flex items-center gap-3 text-[11px] font-medium">
                      <span className="text-[var(--status-success)]">
                        {hideAmounts
                          ? "••••"
                          : `$ ${dayIncome.toLocaleString()}`}
                      </span>
                      <span className="text-[var(--status-alert)]">
                        {hideAmounts
                          ? "••••"
                          : `$ ${dayExpense.toLocaleString()}`}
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
                      const expenseTotal = tx.entries
                        .filter((e) => e.accountType === "EXPENSE")
                        .reduce((s, e) => s + e.baseAmountMinor, 0);
                      const totalTwd = tx.entries
                        .filter((e) => e.baseAmountMinor > 0)
                        .reduce((s, e) => s + e.baseAmountMinor, 0);
                      const arSplitAmt =
                        hasExpense && totalTwd > expenseTotal
                          ? totalTwd - expenseTotal
                          : 0;

                      const displayAmount = hasExpense
                        ? expenseTotal
                        : totalTwd;

                      const catLeg = tx.entries.find(
                        (e) =>
                          e.accountType === "EXPENSE" ||
                          e.accountType === "INCOME"
                      );
                      const payLeg =
                        tx.entries.find(
                          (e) =>
                            e.baseAmountMinor < 0 &&
                            (e.accountType === "ASSET" ||
                              e.accountType === "LIABILITY")
                        ) ??
                        tx.entries.find(
                          (e) =>
                            e.accountType === "ASSET" ||
                            e.accountType === "LIABILITY"
                        );

                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => router.push(`/quick?id=${tx.id}`)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block truncate text-xs leading-snug">
                              {tx.description}
                            </span>
                            <p className="truncate text-[11px] leading-snug text-[var(--text-secondary)]">
                              {catLeg?.accountName ?? "轉帳"} ·{" "}
                              {payLeg?.accountName ?? ""}
                              {arSplitAmt > 0 &&
                                `（含代墊 ${arSplitAmt.toLocaleString()} / 實付 ${totalTwd.toLocaleString()}）`}
                            </p>
                          </div>

                          <span
                            className={`tabular-nums shrink-0 text-xs ${
                              hasIncome
                                ? "text-[var(--status-success)]"
                                : hasExpense && expenseTotal > 0
                                  ? "text-[var(--status-alert)]"
                                  : "text-[var(--text-primary)]"
                            }`}
                          >
                            {hideAmounts
                              ? "••••"
                              : `$ ${displayAmount.toLocaleString()}`}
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
      </div>
    </AppShell>
  );
}
