"use client";

import * as React from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { PeriodPickerPopover } from "@/components/period-picker-popover";
import { readClientCache, writeClientCache } from "@/lib/client-cache";

interface SubCatStat {
  id: string;
  name: string;
  amount: number;
}

export interface CatStat {
  id: string;
  name: string;
  amount: number;
  percent: number;
  children: SubCatStat[];
}

export interface InitialStatsData {
  period: string;
  label: string;
  totalIncome: number;
  totalExpense: number;
  breakdown: CatStat[];
}

const CHART_COLORS = [
  "#c94156",
  "#e07a5f",
  "#d4a373",
  "#689f7d",
  "#4ea877",
  "#577590",
  "#8e8d96",
];

function shiftRefDate(refDate: string, period: string, delta: number): string {
  const d = new Date(refDate);
  if (period === "week") {
    d.setUTCDate(d.getUTCDate() + delta * 7);
  } else if (period === "month") {
    d.setUTCMonth(d.getUTCMonth() + delta);
  } else if (period === "year") {
    d.setUTCFullYear(d.getUTCFullYear() + delta);
  }
  return d.toISOString().slice(0, 10);
}

export function StatsView({
  initialData,
  initialRefDate,
}: {
  initialData?: InitialStatsData;
  initialRefDate?: string;
} = {}) {
  const defaultRefDate = React.useMemo(
    () => initialRefDate ?? new Date().toISOString().slice(0, 10),
    [initialRefDate]
  );
  const [period, setPeriod] = React.useState<"week" | "month" | "year" | "all">("month");
  const [txType, setTxType] = React.useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [refDate, setRefDate] = React.useState(defaultRefDate);
  const [label, setLabel] = React.useState(initialData?.label ?? `${defaultRefDate.slice(0, 4)} 年 ${Number(defaultRefDate.slice(5, 7))} 月`);
  const [totalIncome, setTotalIncome] = React.useState(initialData?.totalIncome ?? 0);
  const [totalExpense, setTotalExpense] = React.useState(initialData?.totalExpense ?? 0);
  const [breakdown, setBreakdown] = React.useState<CatStat[]>(initialData?.breakdown ?? []);
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [showPicker, setShowPicker] = React.useState(false);
  const hasHydrated = React.useRef(Boolean(initialData));

  const load = React.useCallback(async () => {
    const cacheKey = `stats:${period}:${refDate}:${txType}`;
    const cached = readClientCache<InitialStatsData>(cacheKey);
    if (cached) {
      setLabel(cached.label);
      setTotalIncome(cached.totalIncome);
      setTotalExpense(cached.totalExpense);
      setBreakdown(cached.breakdown);
    }

    const res = await fetch(
      `/api/v1/stats?period=${period}&ref=${refDate}&type=${txType}`
    );
    const data = await res.json();
    const next: InitialStatsData = {
      period,
      label: data.label ?? "",
      totalIncome: data.totalIncome ?? 0,
      totalExpense: data.totalExpense ?? 0,
      breakdown: data.breakdown ?? [],
    };
    setLabel(next.label);
    setTotalIncome(next.totalIncome);
    setTotalExpense(next.totalExpense);
    setBreakdown(next.breakdown);
    writeClientCache(cacheKey, next);
  }, [period, refDate, txType]);

  React.useLayoutEffect(() => {
    const cacheKey = `stats:${period}:${refDate}:${txType}`;
    const cached = readClientCache<InitialStatsData>(cacheKey);
    if (cached) {
      setLabel(cached.label);
      setTotalIncome(cached.totalIncome);
      setTotalExpense(cached.totalExpense);
      setBreakdown(cached.breakdown);
    }
  }, [period, refDate, txType]);

  React.useEffect(() => {
    const onSynced = () => {
      void load();
    };
    window.addEventListener("moneylog-tx-synced", onSynced);
    return () => window.removeEventListener("moneylog-tx-synced", onSynced);
  }, [load]);

  React.useEffect(() => {
    if (
      hasHydrated.current &&
      period === "month" &&
      txType === "EXPENSE" &&
      refDate === defaultRefDate
    ) {
      hasHydrated.current = false;
      return;
    }
    load();
  }, [load, period, txType, refDate, defaultRefDate]);

  const totalTarget = txType === "EXPENSE" ? totalExpense : totalIncome;

  let cumulative = 0;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  return (
    <AppShell title="統計">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">
          {(
            [
              ["week", "週"],
              ["month", "月"],
              ["year", "年"],
              ["all", "全部"],
            ] as const
          ).map(([val, text]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPeriod(val)}
              className={`rounded-lg py-1.5 text-xs font-medium ${
                period === val
                  ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {text}
            </button>
          ))}
        </div>

        {period !== "all" && (
          <div className="relative">
            <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
              <button
                type="button"
                onClick={() => setRefDate((r) => shiftRefDate(r, period, -1))}
                className="p-1.5 text-[var(--text-secondary)]"
                aria-label="上一區間"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowPicker((v) => !v)}
                className="tabular-nums rounded-lg px-3 py-1 text-sm font-semibold hover:bg-[var(--surface-subtle)]"
              >
                {label}
              </button>
              <button
                type="button"
                onClick={() => setRefDate((r) => shiftRefDate(r, period, 1))}
                className="p-1.5 text-[var(--text-secondary)]"
                aria-label="下一區間"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {showPicker && (
              <div className="absolute inset-x-0 top-full z-40 mt-1.5">
                <PeriodPickerPopover
                  mode={period}
                  refDate={refDate}
                  onSelectDate={(next) => setRefDate(next)}
                  onClose={() => setShowPicker(false)}
                />
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 divide-x divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <button
            type="button"
            onClick={() => setTxType("INCOME")}
            className={`relative py-2.5 text-xs font-semibold ${
              txType === "INCOME"
                ? "text-[var(--status-success)]"
                : "text-[var(--text-secondary)]"
            }`}
          >
            收入 $ {totalIncome.toLocaleString()}
            {txType === "INCOME" && (
              <span className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-[var(--status-success)]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTxType("EXPENSE")}
            className={`relative py-2.5 text-xs font-semibold ${
              txType === "EXPENSE"
                ? "text-[var(--status-alert)]"
                : "text-[var(--text-secondary)]"
            }`}
          >
            支出 $ {totalExpense.toLocaleString()}
            {txType === "EXPENSE" && (
              <span className="absolute bottom-0 left-3 right-3 h-0.5 rounded-full bg-[var(--status-alert)]" />
            )}
          </button>
        </div>

        {breakdown.length === 0 ? (
          <p className="py-12 text-center text-xs text-[var(--text-secondary)]">
            此區間無資料
          </p>
        ) : (
          <>
            <div className="flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] py-5">
              <svg width="160" height="160" viewBox="0 0 160 160">
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke="var(--surface-subtle)"
                  strokeWidth="24"
                />
                {breakdown.map((item, idx) => {
                  const fraction =
                    totalTarget > 0 ? item.amount / totalTarget : 0;
                  const dash = fraction * circumference;
                  const offset = -cumulative * circumference;
                  cumulative += fraction;
                  return (
                    <circle
                      key={item.id}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                      strokeWidth="24"
                      strokeDasharray={`${dash} ${circumference - dash}`}
                      strokeDashoffset={offset}
                      transform="rotate(-90 80 80)"
                    />
                  );
                })}
                <text
                  x="80"
                  y="76"
                  textAnchor="middle"
                  className="fill-[var(--text-secondary)] text-[10px]"
                >
                  {txType === "EXPENSE" ? "總支出" : "總收入"}
                </text>
                <text
                  x="80"
                  y="96"
                  textAnchor="middle"
                  className="tabular-nums fill-[var(--text-primary)] text-xs font-semibold"
                >
                  $ {totalTarget.toLocaleString()}
                </text>
              </svg>
            </div>

            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="divide-y divide-[var(--border)]">
                {breakdown.map((cat, idx) => {
                  const isExp = expandedId === cat.id;
                  const color = CHART_COLORS[idx % CHART_COLORS.length];
                  return (
                    <div key={cat.id}>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExp ? null : cat.id)}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-sm hover:bg-[var(--surface-subtle)]"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="tabular-nums inline-block w-11 rounded px-1.5 py-0.5 text-center text-[11px] font-semibold text-white"
                            style={{ backgroundColor: color }}
                          >
                            {cat.percent.toFixed(0)}%
                          </span>
                          <span className="font-medium">{cat.name}</span>
                          {cat.children.length > 0 &&
                            (isExp ? (
                              <ChevronUp className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                            ))}
                        </div>
                        <span className="tabular-nums font-semibold">
                          $ {cat.amount.toLocaleString()}
                        </span>
                      </button>

                      {isExp && cat.children.length > 0 && (
                        <div className="divide-y divide-[var(--border)] bg-[var(--surface-subtle)] px-4">
                          {cat.children.map((sub) => (
                            <div
                              key={sub.id}
                              className="flex items-center justify-between py-2 text-xs text-[var(--text-secondary)]"
                            >
                              <span>{sub.name}</span>
                              <span className="tabular-nums">
                                $ {sub.amount.toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
