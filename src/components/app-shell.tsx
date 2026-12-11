"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  HandCoins,
  ListOrdered,
  Plus,
  Settings,
  Wallet,
  WifiOff,
} from "lucide-react";
import {
  flushOfflineMutations,
  listOfflineMutations,
} from "@/lib/offline/queue";

const NAV_ITEMS = [
  { href: "/", label: "明細", icon: ListOrdered },
  { href: "/stats", label: "統計", icon: BarChart3 },
  { href: "/accounts", label: "資產", icon: Wallet },
  { href: "/receivables", label: "應收應付", icon: HandCoins },
  { href: "/settings", label: "設定", icon: Settings },
] as const;

export function AppShell({
  children,
  title = "MoneyLog",
  showFab = true,
  showNav = true,
  headerRight,
}: {
  children: React.ReactNode;
  title?: string;
  showFab?: boolean;
  showNav?: boolean;
  headerRight?: React.ReactNode;
}) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = React.useState<string | null>(null);
  const [online, setOnline] = React.useState(true);
  const [pendingSync, setPendingSync] = React.useState(0);

  React.useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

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
    <div className="flex min-h-dvh flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
      {pendingHref && pendingHref !== pathname && (
        <div className="fixed inset-x-0 top-0 z-50 h-0.5 animate-pulse bg-[var(--accent)]" />
      )}
      {(!online || pendingSync > 0) && (
        <div className="flex items-center justify-center gap-2 bg-[var(--status-warning)] px-3 py-1.5 text-xs font-medium text-white">
          <WifiOff className="h-3.5 w-3.5" />
          <span>
            {!online
              ? "目前離線中，記帳將暫存於本機並於連線後自動同步"
              : `尚有 ${pendingSync} 筆離線記帳待同步`}
          </span>
        </div>
      )}

      <header className="safe-top sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <h1 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </h1>
          {headerRight}
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-2xl flex-1 px-4 pt-2.5 ${
          showNav ? "pb-32" : "pb-3"
        }`}
      >
        {children}
      </main>

      {showFab && pathname !== "/quick" && !pathname.startsWith("/settings") && (
        <Link
          href="/quick"
          prefetch={true}
          aria-label="記一筆"
          style={{ bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}
          className="fixed right-4 z-40 flex h-13 w-13 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-foreground)] shadow-lg transition-transform active:scale-95 sm:right-[max(1rem,calc(50%-20rem))]"
        >
          <Plus className="h-6 w-6" />
        </Link>
      )}

      {showNav && (
        <nav
          aria-label="主導覽列"
          className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md"
        >
        <div className="mx-auto grid max-w-2xl grid-cols-5 items-center px-1 pt-1.5 pb-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const currentPath = pendingHref ?? pathname;
            const active =
              href === "/"
                ? currentPath === "/" || currentPath === "/transactions"
                : currentPath.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                prefetch={true}
                onClick={() => {
                  if (href !== pathname) setPendingHref(href);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition-colors active:scale-95 ${
                  active
                    ? "text-[var(--accent)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span>{label}</span>
              </Link>
            );
          })}
          </div>
        </nav>
      )}
    </div>
  );
}
