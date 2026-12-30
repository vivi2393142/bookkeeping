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
  currency?: string;
  isArchived?: boolean;
  parentId?: string | null;
}

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  BANK: "銀行帳戶",
  E_WALLET: "電子貨幣",
  OTHER: "其他",
};

function sortPrimaryAccounts(list: AccountOption[]): AccountOption[] {
  const rank = (a: AccountOption) => {
    const isTwd = !a.currency || a.currency === "TWD";
    const subRank =
      a.subtype === "CASH"
        ? 0
        : a.subtype === "BANK"
          ? 1
          : a.subtype === "E_WALLET"
            ? 2
            : 3;
    return (isTwd ? 0 : 10) + subRank;
  };
  return [...list].sort((a, b) => rank(a) - rank(b));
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
  const [accounts, setAccounts] = React.useState<AccountOption[]>(
    () => sortPrimaryAccounts(assetAccounts)
  );
  const [expenseAccounts, setExpenseAccounts] = React.useState<AccountOption[]>([]);
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = React.useState("");
  const [targetAccountId, setTargetAccountId] = React.useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem("moneylog_ar_settle_account") ?? "";
    } catch {
      return "";
    }
  });
  const [selfShareStr, setSelfShareStr] = React.useState("");
  const [selfExpenseId, setSelfExpenseId] = React.useState("");
  const [message, setMessage] = React.useState<string | null>(null);
  const hasHydrated = React.useRef(Boolean(initialGroups));

  const load = React.useCallback(async () => {
    const cached = readClientCache<{
      groups: ArGroupDTO[];
      payableGroups: ArGroupDTO[];
      accounts: AccountOption[];
      expenseAccounts?: AccountOption[];
    }>("receivables");
    if (cached) {
      setArGroups(cached.groups);
      setApGroups(cached.payableGroups);
      const sortedCached = sortPrimaryAccounts(cached.accounts);
      setAccounts(sortedCached);
      if (cached.expenseAccounts) {
        setExpenseAccounts(cached.expenseAccounts);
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

    const allRaw = (accData.accounts ?? []) as AccountOption[];
    const accs = sortPrimaryAccounts(
      allRaw.filter(
        (a) =>
          !a.isArchived &&
          a.type === "ASSET" &&
          a.subtype !== "RECEIVABLE" &&
          a.subtype !== "INVESTMENT"
      )
    );
    const exps = allRaw.filter((a) => !a.isArchived && a.type === "EXPENSE");
    setAccounts(accs);
    setExpenseAccounts(exps);
    writeClientCache("receivables", {
      groups: nextGroups,
      payableGroups: nextPayables,
      accounts: accs,
      expenseAccounts: exps,
    });
  }, []);

  React.useLayoutEffect(() => {
    const cached = readClientCache<{
      groups: ArGroupDTO[];
      payableGroups: ArGroupDTO[];
      accounts: AccountOption[];
      expenseAccounts?: AccountOption[];
    }>("receivables");
    if (cached) {
      setArGroups(cached.groups);
      setApGroups(cached.payableGroups);
      const sortedCached = sortPrimaryAccounts(cached.accounts);
      setAccounts(sortedCached);
      if (cached.expenseAccounts) {
        setExpenseAccounts(cached.expenseAccounts);
      }
    }
  }, []);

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

  const selfShareNum =
    tab === "RECEIVABLE" && selfShareStr.trim()
      ? Math.max(0, Math.round(Number(selfShareStr) || 0))
      : 0;
  const actualReceiveAmount = Math.max(0, selectedTotal - selfShareNum);

  async function settleSelected() {
    if (selectedIds.size === 0 || !targetAccountId) return;
    if (selfShareNum > selectedTotal) {
      setMessage("自己分攤金額不可超過待收總額");
      return;
    }
    if (selfShareNum > 0 && !selfExpenseId) {
      setMessage("請選擇自己分攤費用的支出類別");
      return;
    }
    setMessage(null);
    const idsToSettle = new Set(selectedIds);
    const settleCount = idsToSettle.size;
    const settleTotal = selectedTotal;
    const shareAmt = selfShareNum;
    const recvAmt = actualReceiveAmount;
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
    setSelfShareStr("");
    setMessage(
      shareAmt > 0
        ? `已結清 ${settleCount} 筆（實收 ${recvAmt.toLocaleString()} ＋ 自付 ${shareAmt.toLocaleString()} 元）`
        : `已${tab === "PAYABLE" ? "還款" : "收款"}結清 ${settleCount} 筆，共 ${settleTotal.toLocaleString()} 元`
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
          ...(shareAmt > 0
            ? { selfShareAmount: shareAmt, selfExpenseAccountId: selfExpenseId }
            : {}),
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

  const totalReceivable = arGroups.reduce((s, g) => s + g.totalOpenAmount, 0);
  const totalPayable = apGroups.reduce((s, g) => s + g.totalOpenAmount, 0);

  return (
    <AppShell title="應收應付">
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 text-center">
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
              待收總額
            </p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-success)]">
              {totalReceivable.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
              待還總額
            </p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-alert)]">
              {totalPayable.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">
              淨額
            </p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--text-primary)]">
              {(totalReceivable - totalPayable).toLocaleString()}
            </p>
          </div>
        </div>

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
          <div className="sticky bottom-20 flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 shadow-lg">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="shrink-0 text-[var(--text-secondary)]">
                {tab === "PAYABLE" ? "從哪個帳戶付款" : "收款進哪個帳戶"}
              </span>
              <select
                aria-label={tab === "PAYABLE" ? "從哪個帳戶付款" : "收款進哪個帳戶"}
                value={targetAccountId}
                onChange={(e) => {
                  const next = e.target.value;
                  setTargetAccountId(next);
                  try {
                    if (next) {
                      window.localStorage.setItem("moneylog_ar_settle_account", next);
                    }
                  } catch {}
                }}
                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
              >
                <option value="">請選擇帳戶...</option>
                {Array.from(
                  accounts.reduce((map, acc) => {
                    const key = acc.subtype ?? "OTHER";
                    const list = map.get(key) ?? [];
                    list.push(acc);
                    map.set(key, list);
                    return map;
                  }, new Map<string, AccountOption[]>())
                ).map(([subKey, list]) => (
                  <optgroup key={subKey} label={SUBTYPE_LABELS[subKey] ?? subKey}>
                    {list.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {tab === "RECEIVABLE" && (
              <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-secondary)]">
                    自己分攤金額（AA 自付額，沒有填 0）
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={selectedTotal}
                    placeholder="0"
                    value={selfShareStr}
                    onChange={(e) => setSelfShareStr(e.target.value)}
                    className="tabular-nums w-24 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-right text-xs"
                  />
                </div>
                {selfShareNum > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                      自付額記為支出分類
                    </span>
                    <select
                      aria-label="自付額支出分類"
                      value={selfExpenseId}
                      onChange={(e) => setSelfExpenseId(e.target.value)}
                      className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text-primary)]"
                    >
                      <option value="">請選擇支出分類...</option>
                      {expenseAccounts
                        .filter((e) => !e.parentId)
                        .map((parent) => {
                          const children = expenseAccounts.filter(
                            (c) => c.parentId === parent.id
                          );
                          return children.length > 0 ? (
                            <optgroup key={parent.id} label={parent.name}>
                              <option value={parent.id}>{parent.name}（主類）</option>
                              {children.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {parent.name} / {c.name}
                                </option>
                              ))}
                            </optgroup>
                          ) : (
                            <option key={parent.id} value={parent.id}>
                              {parent.name}
                            </option>
                          );
                        })}
                    </select>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={!targetAccountId || (selfShareNum > 0 && !selfExpenseId)}
              onClick={settleSelected}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {tab === "PAYABLE"
                ? `標記已還款（${selectedTotal.toLocaleString()}）`
                : selfShareNum > 0
                  ? `確認結清（實收 ${actualReceiveAmount.toLocaleString()} ＋ 自付 ${selfShareNum.toLocaleString()}）`
                  : `標記已收款（${selectedTotal.toLocaleString()}）`}
            </button>
          </div>
        )}
      </div>
    </AppShell>
  );
}
