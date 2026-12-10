"use client";

import * as React from "react";
import { Eye, EyeOff, Plus, RotateCcw, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface AccountRow {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  subtype: "CASH" | "BANK" | "CREDIT_CARD" | "LOAN" | "RECEIVABLE" | "INVESTMENT" | null;
  currency: string;
  includeInTotal: boolean;
  isArchived: boolean;
  balanceTwd: number;
}

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  BANK: "銀行帳戶",
  CREDIT_CARD: "信用卡",
  RECEIVABLE: "應收代墊款",
  INVESTMENT: "投資帳戶",
  LOAN: "貸款",
};

const SUBTYPE_OPTIONS = [
  { value: "CASH", label: "現金", type: "ASSET" },
  { value: "BANK", label: "銀行帳戶", type: "ASSET" },
  { value: "CREDIT_CARD", label: "信用卡", type: "LIABILITY" },
  { value: "RECEIVABLE", label: "應收代墊款", type: "ASSET" },
  { value: "INVESTMENT", label: "投資帳戶", type: "ASSET" },
  { value: "LOAN", label: "貸款", type: "LIABILITY" },
] as const;

export function AccountsManager() {
  const [accounts, setAccounts] = React.useState<AccountRow[]>([]);
  const [archivedAccounts, setArchivedAccounts] = React.useState<AccountRow[]>([]);
  const [showArchived, setShowArchived] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [message, setMessage] = React.useState<string | null>(null);

  const [showAdd, setShowAdd] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newSubtype, setNewSubtype] =
    React.useState<(typeof SUBTYPE_OPTIONS)[number]["value"]>("BANK");
  const [newCurrency, setNewCurrency] = React.useState("TWD");
  const [newInclude, setNewInclude] = React.useState(true);

  const [editing, setEditing] = React.useState<AccountRow | null>(null);
  const [editName, setEditName] = React.useState("");
  const [editInclude, setEditInclude] = React.useState(true);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/accounts");
      const data = await res.json();
      const allAssetLiab = ((data.accounts ?? []) as AccountRow[]).filter(
        (a) => a.type === "ASSET" || a.type === "LIABILITY"
      );
      setAccounts(allAssetLiab.filter((a) => !a.isArchived));
      setArchivedAccounts(allAssetLiab.filter((a) => a.isArchived));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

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
    const res = await fetch("/api/v1/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        type: opt.type,
        subtype: opt.value,
        currency: newCurrency,
        includeInTotal: newInclude,
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      setNewName("");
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

  return (
    <AppShell
      title="資產"
      headerRight={
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          aria-label="新增帳戶"
          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <Plus className="h-5 w-5" />
        </button>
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

        {loading ? (
          <p className="py-10 text-center text-xs text-[var(--text-secondary)]">
            載入中...
          </p>
        ) : (
          Array.from(grouped.entries()).map(([subtype, list]) => (
            <section
              key={subtype}
              className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
            >
              <div className="border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-1.5">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  {SUBTYPE_LABELS[subtype] ?? subtype}
                </span>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {list.map((acc) => {
                  const bal = Number(acc.balanceTwd);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => {
                        setEditing(acc);
                        setEditName(acc.name);
                        setEditInclude(acc.includeInTotal);
                      }}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm transition-colors hover:bg-[var(--surface-subtle)]"
                    >
                      <div className="flex items-center gap-2">
                        <span>{acc.name}</span>
                        {!acc.includeInTotal && (
                          <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                            不計總額
                          </span>
                        )}
                      </div>
                      <span
                        className={`tabular-nums font-medium ${
                          acc.type === "LIABILITY" && bal < 0
                            ? "text-[var(--status-alert)]"
                            : ""
                        }`}
                      >
                        {bal.toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}

        {/* Archived accounts toggle & restore */}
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

        {/* Add Account Modal */}
        {showAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={handleCreate}
              className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h3 className="text-base font-semibold">新增資產／負債帳戶</h3>
              <div className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  <span>帳戶名稱</span>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="例如：國泰 CUBE、玉山活存"
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                    <span>類型</span>
                    <select
                      value={newSubtype}
                      onChange={(e) =>
                        setNewSubtype(
                          e.target.value as (typeof SUBTYPE_OPTIONS)[number]["value"]
                        )
                      }
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {SUBTYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                    <span>幣別</span>
                    <select
                      value={newCurrency}
                      onChange={(e) => setNewCurrency(e.target.value)}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {["TWD", "USD", "JPY", "GBP", "EUR", "HKD"].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>計入淨總額（Include in Total）</span>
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
                    className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
                  >
                    新增
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}

        {/* Edit / Delete Account Modal */}
        {editing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={handleUpdate}
              className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
            >
              <h3 className="text-base font-semibold">編輯帳戶</h3>
              <div className="mt-4 flex flex-col gap-3">
                <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                  <span>帳戶名稱</span>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
                  />
                </label>

                <label className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>計入淨總額</span>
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
                      className="rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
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
