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
        `匯入完成：${data.result.accountsCreated} 個科目、${data.result.transactionsCreated} 筆交易（含 ${data.result.pairedTransfersCount} 組轉帳）、${data.result.arRecordsCreated} 筆未結代墊。`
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
          className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
        >
          <ChevronLeft className="h-4 w-4" />
          設定
        </Link>
      }
    >
      <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <p className="text-xs text-[var(--text-secondary)]">
          選擇 Money Manager 匯出的 12 欄 `.xlsx` 檔案，系統會自動合併成對轉帳、保留外幣與台幣鎖定值，並轉換 `x` 開頭的未結代墊款。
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
            <button
              type="button"
              disabled={importing}
              onClick={handleExecuteImport}
              className="mt-3 w-full rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
            >
              {importing ? "匯入中..." : "確認開始匯入"}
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
