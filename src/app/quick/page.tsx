import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { QuickEntryForm } from "@/components/quick-entry-form";

export default async function QuickEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const { id } = await searchParams;

  return (
    <AppShell
      title={id ? "編輯" : "記一筆"}
      showFab={false}
      showNav={false}
      headerRight={
        <Link
          href="/"
          className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
        >
          <ChevronLeft className="h-4 w-4" />
          取消
        </Link>
      }
    >
      <QuickEntryForm {...(id ? { editTransactionId: id } : {})} />
    </AppShell>
  );
}
