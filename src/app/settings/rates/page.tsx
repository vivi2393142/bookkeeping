"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface FxRateRow {
  currency: string;
  rateToTwd: number;
}

export default function SettingsRatesPage() {
  const [rates, setRates] = React.useState<FxRateRow[]>([]);
  const [msg, setMsg] = React.useState<string | null>(null);

  const loadRates = React.useCallback(async () => {
    const res = await fetch("/api/v1/exchange-rates");
    const data = await res.json();
    setRates(data.rates ?? []);
  }, []);

  React.useEffect(() => {
    loadRates();
  }, [loadRates]);

  return (
    <AppShell
      title="匯率設定"
      headerRight={
        <Link
          href="/settings"
          className="-mr-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-4.5 w-4.5" />
          設定
        </Link>
      }
    >
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--text-secondary)]">
            基準貨幣：TWD（記帳當下仍可手動調整）
          </span>
          <button
            type="button"
            onClick={async () => {
              setMsg("更新中...");
              const res = await fetch("/api/v1/exchange-rates", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "refresh_public" }),
              });
              if (res.ok) {
                await loadRates();
                setMsg("已更新參考匯率");
              } else {
                setMsg("更新失敗");
              }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium"
          >
            <RefreshCw className="h-3 w-3" />
            更新匯率
          </button>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {rates.map((r) => (
            <div
              key={r.currency}
              className="flex items-center justify-between py-2.5 text-sm"
            >
              <span className="font-medium">{r.currency}</span>
              <span className="tabular-nums text-[var(--text-secondary)]">
                1 {r.currency} ≈ {r.rateToTwd.toFixed(3)} TWD
              </span>
            </div>
          ))}
        </div>

        {msg && <p className="text-xs text-[var(--text-secondary)]">{msg}</p>}
      </div>
    </AppShell>
  );
}
