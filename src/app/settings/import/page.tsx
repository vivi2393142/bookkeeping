"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Upload } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface PreviewSummary {
  totalRows: number;
  pairedTransfers: number;
  unpairedTransfers: number;
  expenses: number;
  incomes: number;
  balanceAdjustments: number;
  accountsDetected: Array<{ name: string }>;
  currencies: string[];
  dateRange: { min: string; max: string } | null;
}

export default function SettingsImportPage() {
  const [xlsxFile, setXlsxFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<PreviewSummary | null>(null);
  const [importMsg, setImportMsg] = React.useState<string | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [incremental, setIncremental] = React.useState(true);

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
      fd.append("incremental", incremental ? "true" : "false");
      const res = await fetch("/api/v1/import/money-manager", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "匯入失敗");
      try {
        for (let i = window.localStorage.length - 1; i >= 0; i--) {
          const k = window.localStorage.key(i);
          if (k?.startsWith("moneylog_swr_v1:")) {
            window.localStorage.removeItem(k);
          }
        }
      } catch {}
      setImportMsg(
        `匯入完成：新增 ${data.result.transactionsCreated} 筆交易、略過 ${data.result.skippedCount ?? 0} 筆重複、新增 ${data.result.accountsCreated} 個科目、${data.result.arRecordsCreated} 筆未結代墊。`
      );
      setPreview(null);
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : "匯入失敗");
    } finally {
      setImporting(false);
    }
  }

  return (
    <AppShell
      title="匯入 Money Manager"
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
      <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-xs text-[var(--text-secondary)]">
          選擇 Money Manager 匯出的 12 欄 .xlsx 檔案，系統會自動合併成對轉帳、保留外幣與台幣鎖定值，並轉換 x 開頭的未結代墊款。
        </p>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface-subtle)] py-5 text-xs font-medium">
          <Upload className="h-4 w-4" />
          <span>{xlsxFile ? xlsxFile.name : "選擇 .xlsx 檔案"}</span>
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
          <div className="rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
            <p className="font-semibold">解析預覽：</p>
            <ul className="tabular-nums mt-1.5 space-y-1 text-[var(--text-secondary)]">
              <li>總原始筆數：{preview.totalRows.toLocaleString()} 筆</li>
              <li>日期範圍：{preview.dateRange?.min} ~ {preview.dateRange?.max}</li>
              <li>配對轉帳：{preview.pairedTransfers.toLocaleString()} 組</li>
              <li>支出 / 收入：{preview.expenses.toLocaleString()} / {preview.incomes.toLocaleString()} 筆</li>
              <li>偵測帳戶：{preview.accountsDetected.length} 個（{preview.currencies.join(", ")}）</li>
            </ul>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={incremental}
                onChange={(e) => setIncremental(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span>增量補齊模式（一模一樣的略過，只新增缺漏紀錄）</span>
            </label>
            <button
              type="button"
              disabled={importing}
              onClick={handleExecuteImport}
              className="mt-3 w-full rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
            >
              {importing ? "匯入中..." : incremental ? "開始增量補齊" : "確認全量匯入"}
            </button>
          </div>
        )}

        {importMsg && (
          <p className="text-xs font-medium text-[var(--status-success)]">
            {importMsg}
          </p>
        )}
      </div>
    </AppShell>
  );
}
