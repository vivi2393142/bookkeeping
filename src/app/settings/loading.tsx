import { AppShell } from "@/components/app-shell";

export default function Loading() {
  return (
    <AppShell title="設定">
      <div className="flex flex-col gap-3">
        <div className="h-14 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-48 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
    </AppShell>
  );
}
