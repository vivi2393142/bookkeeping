"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Download, Upload } from "lucide-react";
import { AppShell } from "@/components/app-shell";

export default function SettingsBackupPage() {
  const [restoreMsg, setRestoreMsg] = React.useState<string | null>(null);

  async function handleRestoreZip(file: File) {
    setRestoreMsg("校驗與還原中...");
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/backup", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok) {
      setRestoreMsg(data.error ?? "還原失敗");
      return;
    }
    setRestoreMsg(
      `還原完成：共重建 ${data.result.restoredTables} 張資料表、${data.result.totalRows} 筆紀錄。`
    );
  }

  return (
    <AppShell
      title="備份與還原"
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
          隨時匯出完整 .zip 備份包（含 CSV + manifest.json + dump.sql）或一般 Excel 總帳。
        </p>

        <div className="grid grid-cols-2 gap-2">
          <a
            href="/api/v1/backup?format=zip"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            下載備份 (.zip)
          </a>
          <a
            href="/api/v1/backup?format=xlsx"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" />
            匯出 Excel (.xlsx)
          </a>
        </div>

        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] py-4 text-xs text-[var(--text-secondary)]">
          <Upload className="h-4 w-4" />
          <span>選擇 .zip 備份檔並還原</span>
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
          <p className="text-xs font-medium text-[var(--text-primary)]">
            {restoreMsg}
          </p>
        )}
      </div>
    </AppShell>
  );
}
