import { AppShell } from "@/components/app-shell";
import { QuickEntryForm } from "@/components/quick-entry-form";

export default function QuickEntryPage() {
  return (
    <AppShell title="快速記帳">
      <div className="flex flex-col gap-4">
        <p className="text-xs text-[var(--text-secondary)]">
          可直接將此頁（<code className="rounded bg-[var(--surface-subtle)] px-1">/quick</code>）加入 iPhone 主畫面或鎖屏捷徑，點開立即輸入金額。
        </p>
        <QuickEntryForm />
      </div>
    </AppShell>
  );
}
