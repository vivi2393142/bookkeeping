"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface ScreenshotAnalysis {
  bankOrWallet: string;
  regexPattern: string;
  shortcutSteps: string[];
  suggestedAccountHint: string;
}

export default function SettingsShortcutsPage() {
  const [screenshots, setScreenshots] = React.useState<FileList | null>(null);
  const [analysis, setAnalysis] = React.useState<ScreenshotAnalysis | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!screenshots || screenshots.length === 0) return;
    setAnalyzing(true);
    setErrMsg(null);
    try {
      const fd = new FormData();
      Array.from(screenshots).forEach((f) => fd.append("files", f));
      const res = await fetch("/api/v1/shortcuts/analyze-screenshot", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "分析失敗");
      setAnalysis(data.analysis);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "分析失敗");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <AppShell
      title="iPhone 自動記帳"
      headerRight={
        <Link
          href="/settings"
          className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
        >
          <ChevronLeft className="h-4 w-4" />
          設定
        </Link>
      }
    >
      <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-xs text-[var(--text-secondary)]">
          上傳銀行或行動支付的刷卡通知截圖，系統會幫你寫出對應的 Regex 與 iOS 捷徑設定步驟。
        </p>

        <form onSubmit={handleAnalyze} className="flex flex-col gap-3">
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => setScreenshots(e.target.files)}
            className="text-xs text-[var(--text-secondary)]"
          />
          <button
            type="submit"
            disabled={analyzing || !screenshots?.length}
            className="rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
          >
            {analyzing ? "分析中..." : "分析通知截圖"}
          </button>
        </form>

        {errMsg && (
          <p className="text-xs text-[var(--status-alert)]">{errMsg}</p>
        )}

        {analysis && (
          <div className="flex flex-col gap-2 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
            <p className="font-semibold">來源：{analysis.bankOrWallet}</p>
            <p>
              account_hint：<code>{analysis.suggestedAccountHint}</code>
            </p>
            <pre className="overflow-x-auto rounded bg-[var(--surface)] p-2 font-mono text-[11px]">
              {analysis.regexPattern}
            </pre>
            <ol className="list-decimal space-y-1 pl-4 text-[var(--text-secondary)]">
              {analysis.shortcutSteps.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </AppShell>
  );
}
