"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Search, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { readClientCache, writeClientCache } from "@/lib/client-cache";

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
  initialGroups?: ArGroupDTO[];
  initialPayableGroups?: ArGroupDTO[];
  initialAccounts?: AccountOption[];
} = {}) {
  const router = useRouter();
  const assetAccounts = (initialAccounts ?? []).filter(
    (a) =>
      a.type === "ASSET" &&
      a.subtype !== "RECEIVABLE" &&
      a.subtype !== "INVESTMENT"
  );
  const [tab, setTab] = React.useState<"RECEIVABLE" | "PAYABLE">("RECEIVABLE");
  const [arGroups, setArGroups] = React.useState<ArGroupDTO[]>(initialGroups ?? []);
  const [apGroups, setApGroups] = React.useState<ArGroupDTO[]>(
    initialPayableGroups ?? []
  );
  const [accounts, setAccounts] = React.useState<AccountOption[]>(assetAccounts);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = React.useState("");
  const [targetAccountId, setTargetAccountId] = React.useState(
    () => assetAccounts[0]?.id ?? ""
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const hasHydrated = React.useRef(Boolean(initialGroups));

  const load = React.useCallback(async () => {
    const cached = readClientCache<{
      groups: ArGroupDTO[];
      payableGroups: ArGroupDTO[];
      accounts: AccountOption[];
    }>("receivables");
    if (cached) {
      setArGroups(cached.groups);
      setApGroups(cached.payableGroups);
      setAccounts(cached.accounts);
      if (!targetAccountId && cached.accounts[0]) {
        setTargetAccountId(cached.accounts[0].id);
      }
    }

    const [arRes, accRes] = await Promise.all([
      fetch("/api/v1/receivables"),
      fetch("/api/v1/accounts"),
    ]);
    const arData = await arRes.json();
    const accData = await accRes.json();
    const nextGroups = (arData.groups ?? []) as ArGroupDTO[];
    const nextPayables = (arData.payableGroups ?? []) as ArGroupDTO[];
    setArGroups(nextGroups);
    setApGroups(nextPayables);

    const accs = ((accData.accounts ?? []) as AccountOption[]).filter(
      (a) =>
        a.type === "ASSET" &&
        a.subtype !== "RECEIVABLE" &&
        a.subtype !== "INVESTMENT"
    );
    setAccounts(accs);
    if (!targetAccountId && accs[0]) setTargetAccountId(accs[0].id);
    writeClientCache("receivables", {
      groups: nextGroups,
      payableGroups: nextPayables,
      accounts: accs,
    });
  }, [targetAccountId]);

  React.useLayoutEffect(() => {
    const cached = readClientCache<{
      groups: ArGroupDTO[];
      payableGroups: ArGroupDTO[];
      accounts: AccountOption[];
    }>("receivables");
    if (cached) {
      setArGroups(cached.groups);
      setApGroups(cached.payableGroups);
      setAccounts(cached.accounts);
      if (!targetAccountId && cached.accounts[0]) {
        setTargetAccountId(cached.accounts[0].id);
      }
    }
  }, [targetAccountId]);

  React.useEffect(() => {
    const onSynced = () => {
      void load();
    };
    window.addEventListener("moneylog-tx-synced", onSynced);
    return () => window.removeEventListener("moneylog-tx-synced", onSynced);
  }, [load]);

  React.useEffect(() => {
    if (hasHydrated.current) {
      hasHydrated.current = false;
      return;
    }
    load();
  }, [load]);

  const rawGroups = tab === "RECEIVABLE" ? arGroups : apGroups;
  const trimmedQuery = searchQuery.trim().toLowerCase();
  const groups = React.useMemo(() => {
    if (!trimmedQuery) return rawGroups;
    return rawGroups
      .map((group) => {
        const counterpartyMatch = group.counterpartyName
          .toLowerCase()
          .includes(trimmedQuery);
        const filteredItems = counterpartyMatch
          ? group.items
          : group.items.filter(
              (item) =>
                item.description.toLowerCase().includes(trimmedQuery) ||
                item.postedAt.slice(0, 10).includes(trimmedQuery) ||
                String(item.originalAmount).includes(trimmedQuery)
            );
        if (filteredItems.length === 0) return null;
        return {
          ...group,
          items: filteredItems,
          totalOpenAmount: filteredItems.reduce(
            (sum, i) => sum + i.originalAmount,
            0
          ),
        };
      })
      .filter((g): g is ArGroupDTO => g !== null);
  }, [rawGroups, trimmedQuery]);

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
    const idsToSettle = new Set(selectedIds);
    const settleCount = idsToSettle.size;
    const settleTotal = selectedTotal;
    const prevRawGroups = rawGroups;
    const setActiveGroups = tab === "RECEIVABLE" ? setArGroups : setApGroups;
    const nextGroups = rawGroups
      .map((g) => {
        const remaining = g.items.filter((i) => !idsToSettle.has(i.arRecordId));
        if (remaining.length === 0) return null;
        return {
          ...g,
          items: remaining,
          totalOpenAmount: remaining.reduce((s, i) => s + i.originalAmount, 0),
        };
      })
      .filter((g): g is ArGroupDTO => g !== null);

    setActiveGroups(nextGroups);
    setSelectedIds(new Set());
    setMessage(
      `已${tab === "PAYABLE" ? "還款" : "收款"}結清 ${settleCount} 筆，共 ${settleTotal.toLocaleString()} 元`
    );
    const cached = readClientCache<{
      receivableGroups?: ArGroupDTO[];
      payableGroups?: ArGroupDTO[];
      accounts?: AccountOption[];
    }>("receivables");
    if (cached) {
      writeClientCache("receivables", {
        ...cached,
        ...(tab === "RECEIVABLE"
          ? { receivableGroups: nextGroups }
          : { payableGroups: nextGroups }),
      });
    }

    try {
      const res = await fetch("/api/v1/receivables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          arIds: Array.from(idsToSettle),
          targetAccountId,
          direction: tab,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActiveGroups(prevRawGroups);
        setSelectedIds(idsToSettle);
        if (cached) writeClientCache("receivables", cached);
        setMessage(data.error ?? "結清失敗，已還原");
        return;
      }
      void load();
      router.refresh();
    } catch {
      setActiveGroups(prevRawGroups);
      setSelectedIds(idsToSettle);
      if (cached) writeClientCache("receivables", cached);
      setMessage("網路錯誤，結清失敗已還原");
    }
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

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋對象、項目說明、日期或金額..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2 pl-8 pr-8 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:border-[var(--accent)] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="清除搜尋"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {message && (
          <div className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--status-success)]">
            {message}
          </div>
        )}

        {groups.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            {trimmedQuery
              ? `找不到符合「${searchQuery.trim()}」的紀錄`
              : tab === "RECEIVABLE"
                ? "目前沒有別人欠你的待收款"
                : "目前沒有我欠別人的待還款"}
          </div>
        ) : (
          groups.map((group) => (
            <section
              key={group.counterpartyId}
              className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5">
                <span className="text-xs">
                  {group.counterpartyName}
                </span>
                <span
                  className={`tabular-nums text-xs ${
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
                    className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(item.arRecordId)}
                        onChange={() => toggleItem(item.arRecordId)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                      <div>
                        <p>{item.description}</p>
                        <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                          {item.postedAt.slice(0, 10)}
                        </p>
                      </div>
                    </div>
                    <span className="tabular-nums">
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
