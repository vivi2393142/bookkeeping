import * as React from "react";
import { QuickEntryShell } from "@/components/quick-entry-shell";

export default function QuickEntryPage() {
  return (
    <React.Suspense fallback={null}>
      <QuickEntryShell />
    </React.Suspense>
  );
}
