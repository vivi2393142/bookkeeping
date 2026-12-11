import { AppShell } from "@/components/app-shell";

export default function Loading() {
  return (
    <AppShell title="載入中">
      <div className="flex flex-col gap-3">
        <div className="h-10 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-20 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-44 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
    </AppShell>
  );
}
