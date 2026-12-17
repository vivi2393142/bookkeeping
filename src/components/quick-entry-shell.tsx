"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { QuickEntryForm } from "@/components/quick-entry-form";

export function QuickEntryShell() {
  const searchParams = useSearchParams();
  const id = searchParams.get("id") ?? undefined;
  const copyFrom = searchParams.get("copyFrom") ?? undefined;
  const dateMode = searchParams.get("dateMode") ?? undefined;
  const formKey = id
    ? `edit:${id}`
    : copyFrom
      ? `copy:${copyFrom}:${dateMode ?? "now"}`
      : "new";

  return (
    <AppShell
      title={id ? "編輯" : "記一筆"}
      showFab={false}
      showNav={false}
      headerLeft={
        <Link
          href="/"
          className="-ml-1 inline-flex items-center gap-0.5 rounded-lg py-1 pr-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          aria-label="返回"
        >
          <ChevronLeft className="h-5 w-5" />
          <span>返回</span>
        </Link>
      }
    >
      <QuickEntryForm key={formKey} {...(id ? { editTransactionId: id } : {})} />
    </AppShell>
  );
}
