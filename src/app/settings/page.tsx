"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckSquare,
  ChevronRight,
  Coins,
  DatabaseBackup,
  FileSpreadsheet,
  FolderTree,
  Repeat,
  Smartphone,
  Wallet,
} from "lucide-react";
import { useTheme } from "next-themes";
import { AppShell } from "@/components/app-shell";

const MENU_GROUPS = [
  {
    title: "類別與帳戶",
    items: [
      {
        href: "/accounts",
        label: "資產設定",
        desc: "新增／編輯帳戶、信用卡結帳與自動付款",
        icon: Wallet,
      },
      {
        href: "/settings/categories",
        label: "收支類別",
        desc: "管理支出／收入大項目與子類別",
        icon: FolderTree,
      },
      {
        href: "/settings/recurring",
        label: "重複設定",
        desc: "設定每月固定支出、學貸本息與定期定額",
        icon: Repeat,
      },
      {
        href: "/review",
        label: "待確認紀錄",
        desc: "檢視自動推播或待核對交易",
        icon: CheckSquare,
      },
    ],
  },
  {
    title: "資料與備份",
    items: [
      {
        href: "/settings/import",
        label: "匯入 Money Manager (.xlsx)",
        desc: "從舊版 12 欄 Excel 匯入歷史帳本",
        icon: FileSpreadsheet,
      },
      {
        href: "/settings/backup",
        label: "備份與還原",
        desc: "匯出通用 .zip / Excel 總帳，或從備份還原",
        icon: DatabaseBackup,
      },
    ],
  },
  {
    title: "貨幣與自動化",
    items: [
      {
        href: "/settings/rates",
        label: "匯率設定",
        desc: "查看或更新外幣換算參考匯率",
        icon: Coins,
      },
      {
        href: "/settings/shortcuts",
        label: "iPhone 自動記帳設定",
        desc: "上傳通知截圖分析 Regex 與捷徑步驟",
        icon: Smartphone,
      },
    ],
  },
] as const;

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <AppShell title="設定">
      <div className="flex flex-col gap-5">
        {/* Theme selection */}
        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              外觀風格
            </span>
          </div>
          <div className="flex items-center justify-between px-3.5 py-3">
            <span className="text-sm font-medium">深淺色主題</span>
            {mounted && (
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-0.5 text-xs">
                {(
                  [
                    ["system", "跟隨系統"],
                    ["light", "淺色"],
                    ["dark", "深色"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTheme(val)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      theme === val
                        ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Grouped settings list */}
        {MENU_GROUPS.map((group) => (
          <section
            key={group.title}
            className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
          >
            <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                {group.title}
              </span>
            </div>
            <div className="divide-y divide-[var(--border)]">
              {group.items.map(({ href, label, desc, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center justify-between px-3.5 py-3 transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  <div className="flex items-center gap-3">
                    <Icon className="h-4.5 w-4.5 text-[var(--text-secondary)]" />
                    <div>
                      <p className="text-sm font-medium">{label}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {desc}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-[var(--text-secondary)]" />
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </AppShell>
  );
}
