import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { QuickEntryForm } from "@/components/quick-entry-form";

export default function QuickEntryPage() {
  return (
    <AppShell
      title="記一筆"
      showFab={false}
      headerRight={
        <Link
          href="/"
          className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
        >
          <ChevronLeft className="h-4 w-4" />
          明細
        </Link>
      }
    >
      <QuickEntryForm />
    </AppShell>
  );
}
