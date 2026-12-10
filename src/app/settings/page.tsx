"use client";

import * as React from "react";
import { Download, RefreshCw, Sparkles, Upload } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface PreviewSummary {
  totalRows: number;
  pairedTransfers: number;
  unpairedTransfers: number;
  expenses: number;
  incomes: number;
  balanceAdjustments: number;
  openArCount: number;
  settledArCount: number;
  accountsDetected: Array<{ name: string; type: string; subtype: string | null }>;
  currencies: string[];
  dateRange: { min: string; max: string } | null;
}

interface FxRateRow {
  currency: string;
  rateToTwd: number;
  source: string;
}

interface ScreenshotAnalysis {
  bankOrWallet: string;
  sampleTexts: string[];
  regexPattern: string;
  shortcutSteps: string[];
  suggestedAccountHint: string;
}

export default function SettingsPage() {
  const [xlsxFile, setXlsxFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<PreviewSummary | null>(null);
  const [importMsg, setImportMsg] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);

  const [rates, setRates] = React.useState<FxRateRow[]>([]);
  const [rateMsg, setRateMsg] = React.useState<string | null>(null);

  const [restoreMsg, setRestoreMsg] = React.useState<string | null>(null);

  const [screenshots, setScreenshots] = React.useState<FileList | null>(null);
  const [analysis, setAnalysis] = React.useState<ScreenshotAnalysis | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);
  const [analysisErr, setAnalysisErr] = React.useState<string | null>(null);

  const loadRates = React.useCallback(async () => {
    const res = await fetch("/api/v1/exchange-rates");
    const data = await res.json();
    setRates(data.rates ?? []);
  }, []);

  React.useEffect(() => {
    loadRates();
  }, [loadRates]);

  async function handlePreviewXlsx(file: File) {
    setXlsxFile(file);
    setImportMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("mode", "preview");
    const res = await fetch("/api/v1/import/money-manager", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      setImportMsg(data.error ?? "解析失敗");
      return;
    }
    setPreview(data.preview);
  }

  async function handleExecuteImport() {
    if (!xlsxFile) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", xlsxFile);
      fd.append("mode", "execute");
      const res = await fetch("/api/v1/import/money-manager", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "匯入失敗");
      setImportMsg(
        `匯入成功！建立 ${data.result.accountsCreated} 個科目、${data.result.transactionsCreated} 筆交易（含 ${data.result.pairedTransfersCount} 組配對轉帳）、${data.result.arRecordsCreated} 筆待收 AR。`
      );
      setPreview(null);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : "匯入失敗");
    } finally {
      setImporting(false);
    }
  }

  async function handleRestoreZip(file: File) {
    setRestoreMsg("還原校驗中...");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/backup", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setRestoreMsg(data.error ?? "還原失敗");
      return;
    }
    setRestoreMsg(
      `還原成功！已重建 ${data.result.restoredTables} 張資料表，共 ${data.result.totalRows} 筆紀錄。`
    );
  }

  async function handleAnalyzeScreenshots(e: React.FormEvent) {
    e.preventDefault();
    if (!screenshots || screenshots.length === 0) return;
    setAnalyzing(true);
    setAnalysisErr(null);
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
      setAnalysisErr(err instanceof Error ? err.message : "分析失敗");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <AppShell title="設定與資料中心">
      <div className="flex flex-col gap-5">
        {/* 1. Money Manager .xlsx Importer */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-sm font-semibold">
            1. Money Manager 歷史帳本匯入 (.xlsx)
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            支援 12 欄格式，自動合併成對轉帳、保留外幣與台幣鎖定值、並轉換 x 開頭未結 AR。
          </p>
          <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] py-4 text-xs font-medium">
            <Upload className="h-4 w-4" />
            <span>{xlsxFile ? xlsxFile.name : "選擇 Money Manager .xlsx 檔案"}</span>
            <input
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handlePreviewXlsx(f);
              }}
            />
          </label>

          {preview && (
            <div className="mt-3 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
              <p className="font-semibold">解析預覽摘要：</p>
              <ul className="tabular-nums mt-1.5 space-y-1 text-[var(--text-secondary)]">
                <li>總原始筆數：{preview.totalRows.toLocaleString()} 筆</li>
                <li>日期範圍：{preview.dateRange?.min} ~ {preview.dateRange?.max}</li>
                <li>配對轉帳合併：{preview.pairedTransfers.toLocaleString()} 組</li>
                <li>支出 / 收入：{preview.expenses.toLocaleString()} / {preview.incomes.toLocaleString()} 筆</li>
                <li>偵測帳戶數：{preview.accountsDetected.length} 個（幣別：{preview.currencies.join(", ")}）</li>
              </ul>
              <button
                type="button"
                disabled={importing}
                onClick={handleExecuteImport}
                className="mt-3 w-full rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
              >
                {importing ? "匯入寫入中..." : "確認開始全量匯入"}
              </button>
            </div>
          )}

          {importMsg && (
            <p className="mt-2 text-xs font-medium text-[var(--status-success)]">
              {importMsg}
            </p>
          )}
        </section>

        {/* 2. Universal Backup & Restore */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="text-sm font-semibold">2. 通用格式備份與一鍵還原</h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            零廠商綁定：隨時匯出完整 CSV + manifest.json + dump.sql 壓縮包，或人類可讀 Excel 總帳。
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href="/api/v1/backup?format=zip"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              下載完整備份 (.zip)
            </a>
            <a
              href="/api/v1/backup?format=xlsx"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 text-xs font-medium"
            >
              <Download className="h-3.5 w-3.5" />
              匯出可讀總帳 (.xlsx)
            </a>
          </div>

          <label className="mt-2 flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] py-3 text-xs text-[var(--text-secondary)]">
            <Upload className="h-3.5 w-3.5" />
            <span>從 .zip 備份包一鍵還原資料庫</span>
            <input
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleRestoreZip(f);
              }}
            />
          </label>
          {restoreMsg && (
            <p className="mt-2 text-xs font-medium text-[var(--text-primary)]">
              {restoreMsg}
            </p>
          )}
        </section>

        {/* 3. Reference Exchange Rates */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">3. 參考匯率表（基準：TWD）</h2>
            <button
              type="button"
              onClick={async () => {
                setRateMsg("更新中...");
                const res = await fetch("/api/v1/exchange-rates", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ action: "refresh_public" }),
                });
                if (res.ok) {
                  await loadRates();
                  setRateMsg("已從公開來源更新參考匯率");
                } else {
                  setRateMsg("更新失敗");
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-[11px] font-medium"
            >
              <RefreshCw className="h-3 w-3" />
              一鍵更新匯率
            </button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {rates.map((r) => (
              <div
                key={r.currency}
                className="flex items-center justify-between rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs"
              >
                <span className="font-semibold">{r.currency}</span>
                <span className="tabular-nums">{r.rateToTwd.toFixed(3)}</span>
              </div>
            ))}
          </div>
          {rateMsg && (
            <p className="mt-2 text-xs text-[var(--text-secondary)]">{rateMsg}</p>
          )}
        </section>

        {/* 4. iOS Shortcut Screenshot Analyzer Wizard */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-[var(--status-warning)]" />
            4. 通知截圖分析精靈（iOS 捷徑設定幫手）
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            上傳 1～多張銀行／行動支付消費通知截圖，由 Gemini 分析出 Regex 與 iOS 自動化設定步驟。
          </p>

          <form onSubmit={handleAnalyzeScreenshots} className="mt-3 flex flex-col gap-2">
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
              {analyzing ? "分析截圖中..." : "分析通知並產生捷徑教學"}
            </button>
          </form>

          {analysisErr && (
            <p className="mt-2 text-xs text-[var(--status-alert)]">{analysisErr}</p>
          )}

          {analysis && (
            <div className="mt-3 flex flex-col gap-2 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
              <p className="font-semibold">識別來源：{analysis.bankOrWallet}</p>
              <p>建議 account_hint：<code>{analysis.suggestedAccountHint}</code></p>
              <p>建議 Regex：</p>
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
        </section>
      </div>
    </AppShell>
  );
}
