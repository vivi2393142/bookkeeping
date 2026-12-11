import { AppShell } from "@/components/app-shell";

export default function Loading() {
  return (
    <AppShell title="應收應付">
      <div className="flex flex-col gap-3">
        <div className="h-10 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
        <div className="h-36 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
      </div>
    </AppShell>
  );
}
