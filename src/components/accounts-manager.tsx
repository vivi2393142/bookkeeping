"use client";

import * as React from "react";
import Link from "next/link";
import {
  ChevronLeft,
  Eye,
  EyeOff,
  GripVertical,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  readClientCache,
  usePrivacyMask,
  writeClientCache,
} from "@/lib/client-cache";

interface CreditCardConfigRow {
  creditLimit: number;
  statementClosingDay: number;
  paymentDueDay: number;
  autoDebitAccountId: string | null;
  autoDebitEnabled: boolean;
}

interface AccountRow {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  subtype:
    | "CASH"
    | "BANK"
    | "E_WALLET"
    | "CREDIT_CARD"
    | "LOAN"
    | "RECEIVABLE"
    | "INVESTMENT"
    | "TIME_DEPOSIT"
    | "OTHER"
    | null;
  currency: string;
  includeInTotal: boolean;
  isArchived: boolean;
  balanceTwd: number;
  creditCardConfig: CreditCardConfigRow | null;
  cycleSummary: {
    thisCycleSpent: number;
    nextCycleSpent: number;
    thisMonthKey: string;
  } | null;
}

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  CREDIT_CARD: "信用卡",
  BANK: "銀行帳戶",
  E_WALLET: "電子貨幣",
  INVESTMENT: "投資帳戶",
  LOAN: "貸款",
  TIME_DEPOSIT: "定期存款",
  RECEIVABLE: "應收應付款",
  OTHER: "其他",
};

const SUBTYPE_ORDER: Record<string, number> = {
  CASH: 1,
  RECEIVABLE: 2,
  CREDIT_CARD: 3,
  BANK: 4,
  E_WALLET: 5,
  INVESTMENT: 6,
  TIME_DEPOSIT: 7,
  LOAN: 8,
  OTHER: 9,
};

const SUBTYPE_OPTIONS = [
  { value: "CASH", label: "現金", type: "ASSET" },
  { value: "CREDIT_CARD", label: "信用卡", type: "LIABILITY" },
  { value: "BANK", label: "銀行帳戶", type: "ASSET" },
  { value: "E_WALLET", label: "電子貨幣", type: "ASSET" },
  { value: "INVESTMENT", label: "投資帳戶", type: "ASSET" },
  { value: "LOAN", label: "貸款", type: "LIABILITY" },
  { value: "TIME_DEPOSIT", label: "定期存款", type: "ASSET" },
  { value: "RECEIVABLE", label: "應收應付款", type: "ASSET" },
  { value: "OTHER", label: "其他", type: "ASSET" },
] as const;

const CURRENCIES = ["TWD", "USD", "JPY", "GBP", "EUR", "HKD"] as const;

export function AccountsManager({
  initialAccounts,
}: {
  initialAccounts?: AccountRow[];
} = {}) {
  const allInit = (initialAccounts ?? []).filter(
    (a) => a.type === "ASSET" || a.type === "LIABILITY"
  );
  const [allAccounts, setAllAccounts] = React.useState<AccountRow[]>(allInit);
  const accounts = React.useMemo(
    () => allAccounts.filter((a) => !a.isArchived),
    [allAccounts]
  );
  const [editMode, setEditMode] = React.useState(false);
  const [fromQuick, setFromQuick] = React.useState(false);
  const [hasLoaded, setHasLoaded] = React.useState(() =>
    Boolean(initialAccounts)
  );
  const [hideAmounts, toggleHideAmounts] = usePrivacyMask();
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
  const accountsRef = React.useRef<AccountRow[]>(allAccounts);
  const pendingToggleOpsRef = React.useRef(0);
  React.useEffect(() => {
    accountsRef.current = allAccounts;
  }, [allAccounts]);
  const hasHydrated = React.useRef(Boolean(initialAccounts));
  const [message, setMessage] = React.useState<string | null>(null);

  // Add modal state
  const [showAdd, setShowAdd] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newSubtype, setNewSubtype] =
    React.useState<(typeof SUBTYPE_OPTIONS)[number]["value"]>("BANK");
  const [newCurrency, setNewCurrency] = React.useState<string>("TWD");
  const [newOpeningBalance, setNewOpeningBalance] = React.useState("");
  const [newInclude, setNewInclude] = React.useState(true);
  const [newClosingDay, setNewClosingDay] = React.useState("27");
  const [newDueDay, setNewDueDay] = React.useState("13");
  const [newLimit, setNewLimit] = React.useState("100000");
  const [newAutoDebitAcc, setNewAutoDebitAcc] = React.useState("");
  const [newAutoDebitOn, setNewAutoDebitOn] = React.useState(false);
  const [pickingSubtype, setPickingSubtype] = React.useState(false);

  // Edit modal state
  const [editing, setEditing] = React.useState<AccountRow | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editInclude, setEditInclude] = React.useState(true);
  const [editClosingDay, setEditClosingDay] = React.useState("27");
  const [editDueDay, setEditDueDay] = React.useState("13");
  const [editLimit, setEditLimit] = React.useState("100000");
  const [editAutoDebitAcc, setEditAutoDebitAcc] = React.useState("");
  const [editAutoDebitOn, setEditAutoDebitOn] = React.useState(false);

  function openEditModal(acc: AccountRow) {
    setEditing(acc);
    setEditName(acc.name);
    setEditInclude(acc.includeInTotal);
    setEditClosingDay(String(acc.creditCardConfig?.statementClosingDay ?? 27));
    setEditDueDay(String(acc.creditCardConfig?.paymentDueDay ?? 13));
    setEditLimit(String(acc.creditCardConfig?.creditLimit ?? 100000));
    setEditAutoDebitAcc(acc.creditCardConfig?.autoDebitAccountId ?? "");
    setEditAutoDebitOn(acc.creditCardConfig?.autoDebitEnabled ?? false);
  }

  const load = React.useCallback(async () => {
    if (pendingToggleOpsRef.current === 0) {
      const cached = readClientCache<AccountRow[]>("accounts");
      if (cached) {
        setAllAccounts(cached);
        setHasLoaded(true);
      }
    }
    const res = await fetch("/api/v1/accounts", { cache: "no-store" });
    const data = await res.json();
    if (pendingToggleOpsRef.current > 0) return;
    const allAssetLiab = ((data.accounts ?? []) as AccountRow[]).filter(
      (a) => a.type === "ASSET" || a.type === "LIABILITY"
    );
    setAllAccounts(allAssetLiab);
    setHasLoaded(true);
    writeClientCache("accounts", allAssetLiab);
  }, []);

  React.useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("edit") === "1") {
      setEditMode(true);
    }
    if (params.get("from") === "quick") {
      setFromQuick(true);
    }
    const cached = readClientCache<AccountRow[]>("accounts");
    if (cached) {
      setAllAccounts(cached);
      setHasLoaded(true);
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

  const bankAccounts = accounts.filter(
    (a) => a.type === "ASSET" && (a.subtype === "BANK" || a.subtype === "CASH")
  );

  let totalAssets = 0;
  let totalLiabilities = 0;
  for (const a of allAccounts) {
    if (!a.includeInTotal) continue;
    const bal = Number(a.balanceTwd);
    if (a.type === "ASSET") totalAssets += bal;
    else if (a.type === "LIABILITY") totalLiabilities += -bal;
  }

  const grouped = new Map<string, AccountRow[]>();
  for (const row of allAccounts) {
    const key =
      row.subtype ?? (row.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  const orderedGroups = Array.from(grouped.entries()).sort(
    ([a], [b]) => (SUBTYPE_ORDER[a] ?? 99) - (SUBTYPE_ORDER[b] ?? 99)
  );

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const opt = SUBTYPE_OPTIONS.find((o) => o.value === newSubtype)!;
    const opening = newOpeningBalance.trim()
      ? Math.round(Number(newOpeningBalance))
      : undefined;
    const trimmedName = newName.trim();
    const ccConfig =
      opt.value === "CREDIT_CARD"
        ? {
            creditLimit: Math.max(0, Math.round(Number(newLimit) || 0)),
            statementClosingDay: Math.min(
              31,
              Math.max(1, Math.round(Number(newClosingDay) || 27))
            ),
            paymentDueDay: Math.min(
              31,
              Math.max(1, Math.round(Number(newDueDay) || 13))
            ),
            autoDebitAccountId: newAutoDebitAcc || null,
            autoDebitEnabled: newAutoDebitOn,
          }
        : undefined;

    const prevAccounts = allAccounts;
    const tempRow: AccountRow = {
      id: `opt-${Date.now()}`,
      name: trimmedName,
      type: opt.type,
      subtype: opt.value,
      currency: newCurrency,
      includeInTotal: newInclude,
      isArchived: false,
      balanceTwd: opening !== undefined && Number.isFinite(opening) ? opening : 0,
      creditCardConfig: ccConfig ?? null,
      cycleSummary: null,
    };
    const nextList = [...allAccounts, tempRow];
    setAllAccounts(nextList);
    writeClientCache("accounts", nextList);
    setShowAdd(false);
    setNewName("");
    setNewOpeningBalance("");
    setNewInclude(true);
    setMessage("已新增帳戶");

    try {
      const res = await fetch("/api/v1/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          type: opt.type,
          subtype: opt.value,
          currency: newCurrency,
          includeInTotal: newInclude,
          openingBalance:
            opening !== undefined && Number.isFinite(opening) ? opening : undefined,
          creditCardConfig: ccConfig,
        }),
      });
      if (!res.ok) {
        setAllAccounts(prevAccounts);
        writeClientCache("accounts", prevAccounts);
        setMessage("新增帳戶失敗，已還原");
        return;
      }
      void load();
    } catch {
      setAllAccounts(prevAccounts);
      writeClientCache("accounts", prevAccounts);
      setMessage("網路錯誤，新增帳戶已還原");
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    const targetId = editing.id;
    const trimmedName = editName.trim();
    const ccConfig =
      editing.subtype === "CREDIT_CARD"
        ? {
            creditLimit: Math.max(0, Math.round(Number(editLimit) || 0)),
            statementClosingDay: Math.min(
              31,
              Math.max(1, Math.round(Number(editClosingDay) || 27))
            ),
            paymentDueDay: Math.min(
              31,
              Math.max(1, Math.round(Number(editDueDay) || 13))
            ),
            autoDebitAccountId: editAutoDebitAcc || null,
            autoDebitEnabled: editAutoDebitOn,
          }
        : undefined;

    const prevAccounts = allAccounts;
    const nextList = allAccounts.map((a) =>
      a.id === targetId
        ? {
            ...a,
            name: trimmedName,
            includeInTotal: editInclude,
            ...(ccConfig ? { creditCardConfig: ccConfig } : {}),
          }
        : a
    );
    setAllAccounts(nextList);
    writeClientCache("accounts", nextList);
    setEditing(null);
    setMessage("已更新帳戶");

    try {
      const res = await fetch(`/api/v1/accounts/${targetId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          includeInTotal: editInclude,
          creditCardConfig: ccConfig,
        }),
      });
      if (!res.ok) {
        setAllAccounts(prevAccounts);
        writeClientCache("accounts", prevAccounts);
        setMessage("更新帳戶失敗，已還原");
        return;
      }
      void load();
    } catch {
      setAllAccounts(prevAccounts);
      writeClientCache("accounts", prevAccounts);
      setMessage("網路錯誤，更新帳戶已還原");
    }
  }

  async function handleDelete(acc: AccountRow) {
    const prevAccounts = allAccounts;
    const nextList = allAccounts.filter((a) => a.id !== acc.id);
    setAllAccounts(nextList);
    writeClientCache("accounts", nextList);
    setEditing(null);
    setMessage(`已刪除「${acc.name}」`);

    try {
      const res = await fetch(`/api/v1/accounts/${acc.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAllAccounts(prevAccounts);
        writeClientCache("accounts", prevAccounts);
        setMessage(data.error ?? "無法刪除帳戶，已還原");
        return;
      }
      setMessage(data.message ?? (data.deleted ? "已刪除帳戶" : "已封存帳戶"));
      void load();
    } catch {
      setAllAccounts(prevAccounts);
      writeClientCache("accounts", prevAccounts);
      setMessage("網路錯誤，刪除帳戶已還原");
    }
  }

  async function handleRestore(acc: AccountRow) {
    const prevAccounts = allAccounts;
    const nextList = allAccounts.map((a) =>
      a.id === acc.id ? { ...a, isArchived: false } : a
    );
    setAllAccounts(nextList);
    writeClientCache("accounts", nextList);
    setMessage(`已恢復帳戶「${acc.name}」`);

    try {
      const res = await fetch(`/api/v1/accounts/${acc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: false }),
      });
      if (!res.ok) {
        setAllAccounts(prevAccounts);
        writeClientCache("accounts", prevAccounts);
        setMessage("恢復帳戶失敗，已還原");
        return;
      }
      void load();
    } catch {
      setAllAccounts(prevAccounts);
      writeClientCache("accounts", prevAccounts);
      setMessage("網路錯誤，恢復帳戶已還原");
    }
  }

  async function toggleVisibility(acc: AccountRow) {
    const nextArchived = !acc.isArchived;
    pendingToggleOpsRef.current += 1;

    setAllAccounts((prev) => {
      const next = prev.map((a) =>
        a.id === acc.id ? { ...a, isArchived: nextArchived } : a
      );
      writeClientCache("accounts", next);
      return next;
    });
    try {
      window.localStorage.removeItem("moneylog_swr_v1:all_accounts");
    } catch {}

    try {
      const res = await fetch(`/api/v1/accounts/${acc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      if (!res.ok) {
        setAllAccounts((prev) => {
          const reverted = prev.map((a) =>
            a.id === acc.id ? { ...a, isArchived: acc.isArchived } : a
          );
          writeClientCache("accounts", reverted);
          return reverted;
        });
        const data = await res.json().catch(() => ({}));
        setMessage((data as { error?: string }).error ?? "無法切換顯示狀態");
      }
    } finally {
      pendingToggleOpsRef.current = Math.max(0, pendingToggleOpsRef.current - 1);
      if (pendingToggleOpsRef.current === 0) {
        void load();
      }
    }
  }

  async function persistOrder(nextList: AccountRow[]) {
    setAllAccounts(nextList);
    writeClientCache("accounts", nextList);
    try {
      window.localStorage.removeItem("moneylog_swr_v1:all_accounts");
    } catch {}
    await fetch("/api/v1/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: nextList.map((a) => a.id) }),
    });
  }

  function swapAccountsLive(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    setAllAccounts((prev) => {
      const fromIdx = prev.findIndex((a) => a.id === sourceId);
      const toIdx = prev.findIndex((a) => a.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved!);
      accountsRef.current = next;
      return next;
    });
  }

  async function finishDrag() {
    if (!draggedId) return;
    setDraggedId(null);
    await persistOrder(accountsRef.current);
  }

  return (
    <AppShell
      title={editMode ? "編輯" : "資產"}
      headerLeft={
        fromQuick ? (
          <Link
            href="/quick"
            className="-ml-1 inline-flex items-center gap-0.5 rounded-lg py-1 pr-2 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="返回記一筆"
          >
            <ChevronLeft className="h-5 w-5" />
            <span>返回</span>
          </Link>
        ) : undefined
      }
      headerRight={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleHideAmounts}
            aria-label={hideAmounts ? "顯示金額" : "隱藏金額"}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {hideAmounts ? (
              <EyeOff className="h-4 w-4" />
            ) : (
              <Eye className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            aria-label={editMode ? "完成編輯" : "編輯排序與顯示"}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {editMode ? (
              <X className="h-5 w-5" />
            ) : (
              <Pencil className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAdd(true);
              setPickingSubtype(false);
            }}
            aria-label="新增帳戶"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {message && (
          <div className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
            {message}
          </div>
        )}

        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-1.5 text-center">
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">資產</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-success)]">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : totalAssets.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">負債</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight text-[var(--status-alert)]">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : totalLiabilities.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] leading-tight text-[var(--text-secondary)]">淨總額</p>
            <p className="tabular-nums mt-0.5 text-[11px] leading-tight">
              {!hasLoaded
                ? "…"
                : hideAmounts
                  ? "••••"
                  : (totalAssets - totalLiabilities).toLocaleString()}
            </p>
          </div>
        </div>

        {!hasLoaded && (
          <div className="flex flex-col gap-3">
            <div className="h-28 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
            <div className="h-36 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--surface)]" />
          </div>
        )}

        {orderedGroups.map(([subtype, list]) => {
            const isCardGroup = subtype === "CREDIT_CARD";
            const isLiabGroup =
              list[0]?.type === "LIABILITY" ||
              subtype === "CREDIT_CARD" ||
              subtype === "LOAN";
            const includedSum = list
              .filter((a) => a.includeInTotal)
              .reduce((s, a) => s + Number(a.balanceTwd), 0);
            const excludedSum = list
              .filter((a) => !a.includeInTotal)
              .reduce((s, a) => s + Number(a.balanceTwd), 0);
            const hasExcluded = list.some((a) => !a.includeInTotal);

            const formatGroupSum = (val: number) =>
              hideAmounts
                ? "••••"
                : `$ ${Math.abs(val).toLocaleString()}`;

            const visibleList = editMode
              ? list
              : list.filter((a) => !a.isArchived);

            return (
              <section
                key={subtype}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <div
                  className={`flex items-center justify-between bg-[var(--surface-subtle)] px-3.5 py-1.5 ${
                    visibleList.length > 0 ? "border-b border-[var(--border)]" : ""
                  }`}
                >
                  <span className="text-xs text-[var(--text-secondary)]">
                    {SUBTYPE_LABELS[subtype] ?? subtype}
                  </span>
                  {!editMode && (
                    <div className="tabular-nums flex items-center gap-3 text-xs">
                      {hasExcluded && (
                        <span className="text-[var(--text-secondary)]">
                          {formatGroupSum(excludedSum)}
                        </span>
                      )}
                      <span
                        className={
                          isLiabGroup || includedSum < 0
                            ? includedSum === 0
                              ? "text-[var(--text-secondary)]"
                              : "text-[var(--status-alert)]"
                            : "text-[var(--status-success)]"
                        }
                      >
                        {formatGroupSum(includedSum)}
                      </span>
                    </div>
                  )}
                </div>
                {visibleList.length > 0 && (
                  <div className="divide-y divide-[var(--border)]">
                    {visibleList.map((acc) => {
                    const bal = Number(acc.balanceTwd);
                    if (editMode) {
                      return (
                        <div
                          key={acc.id}
                          data-sort-id={acc.id}
                          className={`flex items-center justify-between px-3.5 py-2.5 text-xs transition-colors ${
                            draggedId === acc.id
                              ? "bg-[var(--surface-subtle)]"
                              : ""
                          } ${acc.isArchived ? "opacity-45" : ""}`}
                        >
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => handleDelete(acc)}
                              aria-label={`刪除 ${acc.name}`}
                              className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-alert)] text-white"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(acc)}
                              className="text-left hover:text-[var(--accent)]"
                            >
                              {acc.name}
                            </button>
                          </div>

                          <div className="flex items-center gap-3 text-[var(--text-secondary)]">
                            <button
                              type="button"
                              onClick={() => toggleVisibility(acc)}
                              aria-label={acc.isArchived ? "顯示" : "隱藏"}
                              className="rounded-lg p-2 active:bg-[var(--border)]/60 hover:text-[var(--text-primary)]"
                            >
                              {acc.isArchived ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                            <div
                              role="button"
                              aria-label="拖曳排序"
                              onPointerDown={(e) => {
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setDraggedId(acc.id);
                              }}
                              onPointerMove={(e) => {
                                if (draggedId !== acc.id) return;
                                const el = document
                                  .elementFromPoint(e.clientX, e.clientY)
                                  ?.closest("[data-sort-id]");
                                const overId = el?.getAttribute("data-sort-id");
                                if (overId && overId !== acc.id) {
                                  swapAccountsLive(acc.id, overId);
                                }
                              }}
                              onPointerUp={finishDrag}
                              onPointerCancel={finishDrag}
                              className="touch-none cursor-grab p-1 active:cursor-grabbing"
                            >
                              <GripVertical className="h-4.5 w-4.5" />
                            </div>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <Link
                        key={acc.id}
                        href={`/accounts/${encodeURIComponent(acc.id)}`}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-[var(--surface-subtle)]"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-2">
                            <span className="truncate">{acc.name}</span>
                            {!acc.includeInTotal && (
                              <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                                不計總額
                              </span>
                            )}
                          </div>
                          {isCardGroup && acc.creditCardConfig ? (
                            <p className="text-xs text-[var(--text-secondary)]">
                              結帳 {acc.creditCardConfig.statementClosingDay} 日 ·
                              繳款 {acc.creditCardConfig.paymentDueDay} 日
                            </p>
                          ) : isCardGroup ? (
                            <p className="text-xs text-[var(--text-secondary)]">
                              點擊設定結帳日以切分本期／下期
                            </p>
                          ) : null}
                        </div>

                        {isCardGroup && acc.cycleSummary ? (
                          <div className="flex shrink-0 items-center gap-4">
                            <div className="tabular-nums flex flex-col items-end text-xs leading-tight">
                              <span className="text-[var(--status-alert)]">
                                {hideAmounts
                                  ? "••••"
                                  : `$ ${acc.cycleSummary.thisCycleSpent.toLocaleString()}`}
                              </span>
                              <span className="text-xs text-[var(--text-secondary)]">
                                {hideAmounts
                                  ? "••••"
                                  : `$ ${acc.cycleSummary.nextCycleSpent.toLocaleString()}`}
                              </span>
                            </div>
                            <span
                              className={`tabular-nums min-w-[4.5rem] text-right text-xs ${
                                !acc.includeInTotal
                                  ? "text-[var(--text-secondary)]"
                                  : bal < 0
                                    ? "text-[var(--status-alert)]"
                                    : ""
                              }`}
                            >
                              {hideAmounts ? "••••" : `$ ${Math.abs(bal).toLocaleString()}`}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`tabular-nums text-xs ${
                              !acc.includeInTotal
                                ? "text-[var(--text-secondary)]"
                                : acc.type === "LIABILITY" && bal < 0
                                  ? "text-[var(--status-alert)]"
                                  : ""
                            }`}
                          >
                            {hideAmounts ? "••••" : `$ ${Math.abs(bal).toLocaleString()}`}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                  </div>
                )}
              </section>
            );
          })}

        {/* Add Account Modal (Zero native <select>) */}
        {showAdd && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
            <form
              onSubmit={handleCreate}
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:rounded-2xl"
            >
              <h3 className="text-base font-semibold">新增帳戶</h3>
              <div className="mt-4 flex flex-col gap-3">
                {/* Custom Group Picker */}
                <div className="flex items-center justify-between border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-20 text-xs text-[var(--text-secondary)]">
                    群組
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickingSubtype((v) => !v)}
                    className="flex-1 text-left font-medium text-[var(--accent)]"
                  >
                    {SUBTYPE_OPTIONS.find((o) => o.value === newSubtype)?.label}
                  </button>
                </div>

                {pickingSubtype && (
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-2">
                    {SUBTYPE_OPTIONS.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => {
                          setNewSubtype(o.value);
                          setPickingSubtype(false);
                        }}
                        className={`rounded-lg py-2 text-xs font-medium ${
                          newSubtype === o.value
                            ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                            : "bg-[var(--surface)] text-[var(--text-primary)]"
                        }`}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-20 text-xs text-[var(--text-secondary)]">
                    名稱
                  </span>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例如：國泰 CUBE、玉山活存"
                    className="flex-1 bg-transparent outline-none"
                  />
                </div>

                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-20 text-xs text-[var(--text-secondary)]">
                    起始金額
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={newOpeningBalance}
                    onChange={(e) => setNewOpeningBalance(e.target.value)}
                    placeholder="0（負債／貸款請填負數）"
                    className="tabular-nums flex-1 bg-transparent outline-none"
                  />
                </div>

                {/* Currency Pills */}
                <div className="flex items-center gap-2 border-b border-[var(--border)] py-2">
                  <span className="w-20 shrink-0 text-xs text-[var(--text-secondary)]">
                    貨幣
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CURRENCIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewCurrency(c)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                          newCurrency === c
                            ? "border-[var(--accent)] text-[var(--accent)]"
                            : "border-[var(--border)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Credit Card specific fields */}
                {newSubtype === "CREDIT_CARD" && (
                  <div className="flex flex-col gap-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          結帳日 (日)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={newClosingDay}
                          onChange={(e) => setNewClosingDay(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          繳款日 (日)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={newDueDay}
                          onChange={(e) => setNewDueDay(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          信用額度
                        </span>
                        <input
                          type="number"
                          value={newLimit}
                          onChange={(e) => setNewLimit(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-[var(--text-secondary)]">
                        扣款銀行帳戶
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {bankAccounts.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() =>
                              setNewAutoDebitAcc(
                                newAutoDebitAcc === b.id ? "" : b.id
                              )
                            }
                            className={`rounded-md border px-2 py-1 ${
                              newAutoDebitAcc === b.id
                                ? "border-[var(--accent)] bg-[var(--surface)] font-semibold text-[var(--accent)]"
                                : "border-[var(--border)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {b.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center justify-between">
                      <span>到期自動產生待確認扣款</span>
                      <input
                        type="checkbox"
                        checked={newAutoDebitOn}
                        onChange={(e) => setNewAutoDebitOn(e.target.checked)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                )}

                <label className="flex items-center justify-between py-1 text-xs text-[var(--text-secondary)]">
                  <span>包括在總額內</span>
                  <input
                    type="checkbox"
                    checked={newInclude}
                    onChange={(e) => setNewInclude(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAdd(false)}
                    className="rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                  >
                    儲存
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Edit / Delete Account Modal */}
        {editing && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
            <form
              onSubmit={handleUpdate}
              className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:rounded-2xl"
            >
              <h3 className="text-base font-semibold">編輯帳戶</h3>
              <div className="mt-4 flex flex-col gap-3">
                <div className="flex items-center border-b border-[var(--border)] py-2 text-sm">
                  <span className="w-20 text-xs text-[var(--text-secondary)]">
                    名稱
                  </span>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="flex-1 bg-transparent outline-none"
                  />
                </div>

                {editing.subtype === "CREDIT_CARD" && (
                  <div className="flex flex-col gap-2.5 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          結帳日 (日)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={editClosingDay}
                          onChange={(e) => setEditClosingDay(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          繳款日 (日)
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={editDueDay}
                          onChange={(e) => setEditDueDay(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[var(--text-secondary)]">
                          信用額度
                        </span>
                        <input
                          type="number"
                          value={editLimit}
                          onChange={(e) => setEditLimit(e.target.value)}
                          className="tabular-nums rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5"
                        />
                      </label>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-[var(--text-secondary)]">
                        扣款銀行帳戶
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {bankAccounts.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() =>
                              setEditAutoDebitAcc(
                                editAutoDebitAcc === b.id ? "" : b.id
                              )
                            }
                            className={`rounded-md border px-2 py-1 ${
                              editAutoDebitAcc === b.id
                                ? "border-[var(--accent)] bg-[var(--surface)] font-semibold text-[var(--accent)]"
                                : "border-[var(--border)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {b.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center justify-between">
                      <span>自動付款</span>
                      <input
                        type="checkbox"
                        checked={editAutoDebitOn}
                        onChange={(e) => setEditAutoDebitOn(e.target.checked)}
                        className="h-4 w-4 accent-[var(--accent)]"
                      />
                    </label>
                  </div>
                )}

                <label className="flex items-center justify-between py-1 text-xs text-[var(--text-secondary)]">
                  <span>包括在總額內</span>
                  <input
                    type="checkbox"
                    checked={editInclude}
                    onChange={(e) => setEditInclude(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>

                <div className="mt-2 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleDelete(editing)}
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-[var(--status-alert)] hover:bg-[var(--surface-subtle)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    刪除／封存
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-[var(--accent)] px-5 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                    >
                      儲存
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </div>
        )}
      </div>
    </AppShell>
  );
}
