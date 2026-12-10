"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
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
    | "CREDIT_CARD"
    | "LOAN"
    | "RECEIVABLE"
    | "INVESTMENT"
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
  BANK: "銀行帳戶",
  CREDIT_CARD: "信用卡",
  RECEIVABLE: "應收應付款",
  INVESTMENT: "投資帳戶",
  LOAN: "貸款",
};

const SUBTYPE_OPTIONS = [
  { value: "CASH", label: "現金", type: "ASSET" },
  { value: "BANK", label: "銀行帳戶", type: "ASSET" },
  { value: "CREDIT_CARD", label: "信用卡", type: "LIABILITY" },
  { value: "RECEIVABLE", label: "應收應付款", type: "ASSET" },
  { value: "INVESTMENT", label: "投資帳戶", type: "ASSET" },
  { value: "LOAN", label: "貸款", type: "LIABILITY" },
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
  const [accounts, setAccounts] = React.useState<AccountRow[]>(() =>
    allInit.filter((a) => !a.isArchived)
  );
  const [archivedAccounts, setArchivedAccounts] = React.useState<AccountRow[]>(
    () => allInit.filter((a) => a.isArchived)
  );
  const [showArchived, setShowArchived] = React.useState(false);
  const [editMode, setEditMode] = React.useState(false);
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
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

  const load = React.useCallback(async () => {
    const res = await fetch("/api/v1/accounts");
    const data = await res.json();
    const allAssetLiab = ((data.accounts ?? []) as AccountRow[]).filter(
      (a) => a.type === "ASSET" || a.type === "LIABILITY"
    );
    setAccounts(allAssetLiab.filter((a) => !a.isArchived));
    setArchivedAccounts(allAssetLiab.filter((a) => a.isArchived));
  }, []);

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
  for (const a of accounts) {
    if (!a.includeInTotal) continue;
    const bal = Number(a.balanceTwd);
    if (a.type === "ASSET") totalAssets += bal;
    else if (a.type === "LIABILITY") totalLiabilities += -bal;
  }

  const grouped = new Map<string, AccountRow[]>();
  for (const row of accounts) {
    const key =
      row.subtype ?? (row.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    const opt = SUBTYPE_OPTIONS.find((o) => o.value === newSubtype)!;
    const opening = newOpeningBalance.trim()
      ? Math.round(Number(newOpeningBalance))
      : undefined;

    const res = await fetch("/api/v1/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        type: opt.type,
        subtype: opt.value,
        currency: newCurrency,
        includeInTotal: newInclude,
        openingBalance:
          opening !== undefined && Number.isFinite(opening) ? opening : undefined,
        creditCardConfig:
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
            : undefined,
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      setNewName("");
      setNewOpeningBalance("");
      setNewInclude(true);
      setMessage("已新增帳戶");
      load();
    }
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !editName.trim()) return;
    const res = await fetch(`/api/v1/accounts/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName.trim(),
        includeInTotal: editInclude,
        creditCardConfig:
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
            : undefined,
      }),
    });
    if (res.ok) {
      setEditing(null);
      setMessage("已更新帳戶");
      load();
    }
  }

  async function handleDelete(acc: AccountRow) {
    const res = await fetch(`/api/v1/accounts/${acc.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    setEditing(null);
    setMessage(data.message ?? (data.deleted ? "已刪除帳戶" : "已封存帳戶"));
    load();
  }

  async function handleRestore(acc: AccountRow) {
    const res = await fetch(`/api/v1/accounts/${acc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isArchived: false }),
    });
    if (res.ok) {
      setMessage(`已恢復帳戶「${acc.name}」`);
      load();
    }
  }

  async function toggleVisibility(acc: AccountRow) {
    await fetch(`/api/v1/accounts/${acc.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isArchived: !acc.isArchived }),
    });
    load();
  }

  async function persistOrder(nextList: AccountRow[]) {
    setAccounts(nextList);
    await fetch("/api/v1/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: nextList.map((a) => a.id) }),
    });
  }

  function moveWithinGroup(accId: string, delta: -1 | 1) {
    const idx = accounts.findIndex((a) => a.id === accId);
    if (idx === -1) return;
    const targetAcc = accounts[idx]!;
    const groupKey =
      targetAcc.subtype ??
      (targetAcc.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
    const sameGroupIndices = accounts
      .map((a, i) => ({
        i,
        k: a.subtype ?? (a.type === "LIABILITY" ? "CREDIT_CARD" : "BANK"),
      }))
      .filter((x) => x.k === groupKey)
      .map((x) => x.i);

    const posInGroup = sameGroupIndices.indexOf(idx);
    const swapPos = posInGroup + delta;
    if (swapPos < 0 || swapPos >= sameGroupIndices.length) return;

    const swapIdx = sameGroupIndices[swapPos]!;
    const next = [...accounts];
    const tmp = next[idx]!;
    next[idx] = next[swapIdx]!;
    next[swapIdx] = tmp;
    persistOrder(next);
  }

  function dropOnAccount(targetId: string) {
    if (!draggedId || draggedId === targetId) return;
    const fromIdx = accounts.findIndex((a) => a.id === draggedId);
    const toIdx = accounts.findIndex((a) => a.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...accounts];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved!);
    setDraggedId(null);
    persistOrder(next);
  }

  return (
    <AppShell
      title={editMode ? "編輯" : "資產"}
      headerRight={
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            aria-label={editMode ? "完成編輯" : "編輯排序與顯示"}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {editMode ? (
              <X className="h-5 w-5" />
            ) : (
              <Pencil className="h-4.5 w-4.5" />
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

        <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-3 text-center">
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">資產</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-success)]">
              {totalAssets.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">負債</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold text-[var(--status-alert)]">
              {totalLiabilities.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">淨總額</p>
            <p className="tabular-nums mt-0.5 text-sm font-semibold">
              {(totalAssets - totalLiabilities).toLocaleString()}
            </p>
          </div>
        </div>

        {Array.from(grouped.entries()).map(([subtype, list]) => {
            const isCardGroup = subtype === "CREDIT_CARD";
            return (
              <section
                key={subtype}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
                  <span className="text-xs font-medium text-[var(--text-secondary)]">
                    {SUBTYPE_LABELS[subtype] ?? subtype}
                  </span>
                  {isCardGroup && (
                    <div className="grid w-40 grid-cols-2 text-right text-[11px] text-[var(--text-secondary)]">
                      <span>這月份</span>
                      <span>下月份</span>
                    </div>
                  )}
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {(editMode
                    ? [...list, ...archivedAccounts.filter((a) => (a.subtype ?? (a.type === "LIABILITY" ? "CREDIT_CARD" : "BANK")) === subtype)]
                    : list
                  ).map((acc) => {
                    const bal = Number(acc.balanceTwd);
                    if (editMode) {
                      return (
                        <div
                          key={acc.id}
                          draggable
                          onDragStart={() => setDraggedId(acc.id)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => dropOnAccount(acc.id)}
                          className={`flex items-center justify-between px-3.5 py-2.5 text-sm ${
                            acc.isArchived ? "opacity-45" : ""
                          }`}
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
                            <span className="font-medium">{acc.name}</span>
                          </div>

                          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                            <button
                              type="button"
                              onClick={() => toggleVisibility(acc)}
                              aria-label={acc.isArchived ? "顯示" : "隱藏"}
                              className="p-1 hover:text-[var(--text-primary)]"
                            >
                              {acc.isArchived ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => moveWithinGroup(acc.id, -1)}
                              aria-label="上移"
                              className="p-1 hover:text-[var(--text-primary)]"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveWithinGroup(acc.id, 1)}
                              aria-label="下移"
                              className="p-1 hover:text-[var(--text-primary)]"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <GripVertical className="h-4 w-4 cursor-grab" />
                          </div>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          setEditing(acc);
                          setEditName(acc.name);
                          setEditInclude(acc.includeInTotal);
                          setEditClosingDay(
                            String(
                              acc.creditCardConfig?.statementClosingDay ?? 27
                            )
                          );
                          setEditDueDay(
                            String(acc.creditCardConfig?.paymentDueDay ?? 13)
                          );
                          setEditLimit(
                            String(acc.creditCardConfig?.creditLimit ?? 100000)
                          );
                          setEditAutoDebitAcc(
                            acc.creditCardConfig?.autoDebitAccountId ?? ""
                          );
                          setEditAutoDebitOn(
                            acc.creditCardConfig?.autoDebitEnabled ?? false
                          );
                        }}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-[var(--surface-subtle)]"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="flex items-center gap-2">
                            <span className="truncate">{acc.name}</span>
                            {!acc.includeInTotal && (
                              <span className="shrink-0 rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                                不計總額
                              </span>
                            )}
                          </div>
                          {isCardGroup && acc.creditCardConfig && (
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              結帳 {acc.creditCardConfig.statementClosingDay} 日 ·
                              繳款 {acc.creditCardConfig.paymentDueDay} 日
                            </p>
                          )}
                        </div>

                        {isCardGroup && acc.cycleSummary ? (
                          <div className="tabular-nums grid w-40 grid-cols-2 text-right text-xs font-medium">
                            <span className="text-[var(--status-alert)]">
                              $ {acc.cycleSummary.thisCycleSpent.toLocaleString()}
                            </span>
                            <span className="text-[var(--text-secondary)]">
                              $ {acc.cycleSummary.nextCycleSpent.toLocaleString()}
                            </span>
                          </div>
                        ) : (
                          <span
                            className={`tabular-nums font-medium ${
                              acc.type === "LIABILITY" && bal < 0
                                ? "text-[var(--status-alert)]"
                                : ""
                            }`}
                          >
                            {bal.toLocaleString()}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

        {archivedAccounts.length > 0 && (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2 text-xs text-[var(--text-secondary)]"
            >
              {showArchived ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {showArchived
                ? "隱藏已封存帳戶"
                : `顯示已封存帳戶 (${archivedAccounts.length})`}
            </button>

            {showArchived && (
              <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] opacity-75">
                <div className="divide-y divide-[var(--border)]">
                  {archivedAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between px-3.5 py-2.5 text-sm"
                    >
                      <span className="text-[var(--text-secondary)]">
                        {acc.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRestore(acc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium"
                      >
                        <RotateCcw className="h-3 w-3" />
                        恢復
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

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
