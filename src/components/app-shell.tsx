"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CheckSquare,
  HandCoins,
  LayoutDashboard,
  ListOrdered,
  Plus,
  Settings,
  WifiOff,
} from "lucide-react";
import { ThemeToggle } from "@/components/theme-toggle";
import {
  flushOfflineMutations,
  listOfflineMutations,
} from "@/lib/offline/queue";

const NAV_ITEMS = [
  { href: "/", label: "總覽", icon: LayoutDashboard },
  { href: "/transactions", label: "明細", icon: ListOrdered },
  { href: "/quick", label: "記一筆", icon: Plus, highlight: true },
  { href: "/review", label: "待審", icon: CheckSquare },
  { href: "/receivables", label: "代墊", icon: HandCoins },
  { href: "/settings", label: "設定", icon: Settings },
] as const;

export function AppShell({
  children,
  title = "MoneyLog",
}: {
  children: React.ReactNode;
  title?: string;
}) {
  const pathname = usePathname();
  const [online, setOnline] = React.useState(true);
  const [pendingSync, setPendingSync] = React.useState(0);

  React.useEffect(() => {
    setOnline(navigator.onLine);
    listOfflineMutations().then((items) => setPendingSync(items.length));

    const handleOnline = async () => {
      setOnline(true);
      const res = await flushOfflineMutations();
      setPendingSync(res.remaining);
    };
    const handleOffline = () => setOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <div className="safe-top flex min-h-dvh flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
      {(!online || pendingSync > 0) && (
        <div className="flex items-center justify-center gap-2 bg-[var(--status-warning)] px-3 py-1.5 text-xs font-medium text-white">
          <WifiOff className="h-3.5 w-3.5" />
          <span>
            {!online
              ? "目前為離線模式，記帳將暫存於本機並在連線後自動同步"
              : `尚有 ${pendingSync} 筆離線記帳待同步`}
          </span>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg-base)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <Link
            href="/"
            className="text-lg font-semibold tracking-tight text-[var(--text-primary)]"
          >
            {title}
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pb-24 pt-4">
        {children}
      </main>

      <nav
        aria-label="主導覽列"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-6 items-center px-1 py-1.5">
          {NAV_ITEMS.map(({ href, label, icon: Icon, ...rest }) => {
            const active = pathname === href;
            const highlight = "highlight" in rest && rest.highlight;
            return (
              <Link
                key={href}
                href={href}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition-colors ${
                  highlight
                    ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                    : active
                      ? "text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
