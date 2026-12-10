"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface OpenArItem {
  arRecordId: string;
  description: string;
  postedAt: string;
  originalAmount: number;
}

export interface ArGroupDTO {
  counterpartyId: string;
  counterpartyName: string;
  totalOpenAmount: number;
  items: OpenArItem[];
}

interface AccountOption {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
}

export function ReceivablesView({
  initialGroups,
  initialPayableGroups,
  initialAccounts,
}: {
  initialGroups: ArGroupDTO[];
  initialPayableGroups: ArGroupDTO[];
  initialAccounts: AccountOption[];
}) {
  const assetAccounts = initialAccounts.filter(
    (a) =>
      a.type === "ASSET" &&
      a.subtype !== "RECEIVABLE" &&
      a.subtype !== "INVESTMENT"
  );
  const [tab, setTab] = React.useState<"RECEIVABLE" | "PAYABLE">("RECEIVABLE");
  const [arGroups, setArGroups] = React.useState<ArGroupDTO[]>(initialGroups);
  const [apGroups, setApGroups] = React.useState<ArGroupDTO[]>(
    initialPayableGroups
  );
  const [accounts, setAccounts] = React.useState<AccountOption[]>(assetAccounts);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [targetAccountId, setTargetAccountId] = React.useState(
    () => assetAccounts[0]?.id ?? ""
  );
  const [message, setMessage] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [arRes, accRes] = await Promise.all([
      fetch("/api/v1/receivables"),
      fetch("/api/v1/accounts"),
    ]);
    const arData = await arRes.json();
    const accData = await accRes.json();
    setArGroups(arData.groups ?? []);
    setApGroups(arData.payableGroups ?? []);

    const accs = ((accData.accounts ?? []) as AccountOption[]).filter(
      (a) =>
        a.type === "ASSET" &&
        a.subtype !== "RECEIVABLE" &&
        a.subtype !== "INVESTMENT"
    );
    setAccounts(accs);
    if (!targetAccountId && accs[0]) setTargetAccountId(accs[0].id);
  }, [targetAccountId]);

  const groups = tab === "RECEIVABLE" ? arGroups : apGroups;

  function toggleItem(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  }

  const selectedTotal = groups
    .flatMap((g) => g.items)
    .filter((i) => selectedIds.has(i.arRecordId))
    .reduce((s, i) => s + i.originalAmount, 0);

  async function settleSelected() {
    if (selectedIds.size === 0 || !targetAccountId) return;
    setMessage(null);
    const res = await fetch("/api/v1/receivables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        arIds: Array.from(selectedIds),
        targetAccountId,
        direction: tab,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error ?? "結清失敗");
      return;
    }
    setSelectedIds(new Set());
    setMessage(
      `已${tab === "PAYABLE" ? "還款" : "收款"}結清 ${data.settledCount} 筆，共 ${data.totalAmount.toLocaleString()} 元`
    );
    load();
  }

  return (
    <AppShell title="應收應付">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">
          <button
            type="button"
            onClick={() => {
              setTab("RECEIVABLE");
              setSelectedIds(new Set());
            }}
            className={`rounded-lg py-2 text-xs font-medium ${
              tab === "RECEIVABLE"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)]"
            }`}
          >
            別人欠我（應收）
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("PAYABLE");
              setSelectedIds(new Set());
            }}
            className={`rounded-lg py-2 text-xs font-medium ${
              tab === "PAYABLE"
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)]"
            }`}
          >
            我欠別人（應付）
          </button>
        </div>

        {message && (
          <div className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--status-success)]">
            {message}
          </div>
        )}

        {groups.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            {tab === "RECEIVABLE"
              ? "目前沒有別人欠你的待收款"
              : "目前沒有我欠別人的待還款"}
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.counterpartyId}
              className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2">
                <span className="text-sm font-semibold">
                  {group.counterpartyName}
                </span>
                <span
                  className={`tabular-nums text-xs font-semibold ${
                    tab === "PAYABLE"
                      ? "text-[var(--status-alert)]"
                      : "text-[var(--status-warning)]"
                  }`}
                >
                  {tab === "PAYABLE" ? "待還" : "待收"}{" "}
                  {group.totalOpenAmount.toLocaleString()}
                </span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {group.items.map((item) => (
                  <label
                    key={item.arRecordId}
                    className="flex cursor-pointer items-center justify-between px-3.5 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(item.arRecordId)}
                        onChange={() => toggleItem(item.arRecordId)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <div>
                        <p className="font-medium">{item.description}</p>
                        <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                          {item.postedAt.slice(0, 10)}
                        </p>
                      </div>
                    </div>
                    <span className="tabular-nums font-medium">
                      {item.originalAmount.toLocaleString()}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ))
        )}

        {selectedIds.size > 0 && (
          <div className="sticky bottom-20 flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg">
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setTargetAccountId(a.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs ${
                    targetAccountId === a.id
                      ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--text-secondary)]"
                  }`}
                >
                  {a.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={settleSelected}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
            >
              <CheckCircle2 className="h-4 w-4" />
              {tab === "PAYABLE" ? "標記已還款" : "標記已收款"}（
              {selectedTotal.toLocaleString()}）
            </button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
