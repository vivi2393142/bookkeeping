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

interface ArGroup {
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

export default function ReceivablesPage() {
  const [groups, setGroups] = React.useState<ArGroup[]>([]);
  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [targetAccountId, setTargetAccountId] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [arRes, accRes] = await Promise.all([
      fetch("/api/v1/receivables"),
      fetch("/api/v1/accounts"),
    ]);
    const arData = await arRes.json();
    const accData = await accRes.json();
    setGroups(arData.groups ?? []);

    const accs = ((accData.accounts ?? []) as AccountOption[]).filter(
      (a) =>
        a.type === "ASSET" &&
        a.subtype !== "RECEIVABLE" &&
        a.subtype !== "INVESTMENT"
    );
    setAccounts(accs);
    if (accs[0]) setTargetAccountId(accs[0].id);
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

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
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage(data.error ?? "沖銷失敗");
      return;
    }
    setSelectedIds(new Set());
    setMessage(`已成功沖銷 ${data.settledCount} 筆，共 NT$ ${data.totalAmount.toLocaleString()}`);
    load();
  }

  return (
    <AppShell title="AR 代墊沖銷看板">
      <div className="flex flex-col gap-4">
        {message && (
          <div className="rounded-xl bg-[var(--status-success)]/15 px-3 py-2 text-xs font-medium text-[var(--status-success)]">
            {message}
          </div>
        )}

        {groups.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            目前沒有未結清的代墊款紀錄。
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.counterpartyId}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold">
                  {group.counterpartyName}
                </h2>
                <span className="tabular-nums text-sm font-semibold text-[var(--status-warning)]">
                  未結 NT$ {group.totalOpenAmount.toLocaleString()}
                </span>
              </div>

              <div className="divide-y divide-[var(--border)]">
                {group.items.map((item) => (
                  <label
                    key={item.arRecordId}
                    className="flex cursor-pointer items-center justify-between py-2.5 text-sm"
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
                      NT$ {item.originalAmount.toLocaleString()}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ))
        )}

        {selectedIds.size > 0 && (
          <div className="sticky bottom-20 flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg sm:flex-row sm:items-center sm:justify-between">
            <select
              value={targetAccountId}
              onChange={(e) => setTargetAccountId(e.target.value)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  收款至：{a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={settleSelected}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--status-success)] px-4 py-2.5 text-xs font-semibold text-white"
            >
              <CheckCircle2 className="h-4 w-4" />
              確認收款沖銷（NT$ {selectedTotal.toLocaleString()}）
            </button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
