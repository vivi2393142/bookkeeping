"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface CategoryRow {
  id: string;
  parentId: string | null;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  isArchived: boolean;
}

export default function SettingsCategoriesPage() {
  const [catType, setCatType] = React.useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [selectedParentId, setSelectedParentId] = React.useState<string | null>(
    null
  );
  const [rows, setRows] = React.useState<CategoryRow[]>([]);
  const [newName, setNewName] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/v1/accounts");
    const data = await res.json();
    setRows(
      ((data.accounts ?? []) as CategoryRow[]).filter(
        (a) => (a.type === "EXPENSE" || a.type === "INCOME") && !a.isArchived
      )
    );
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const activeRows = rows.filter((r) => r.type === catType);
  const parents = activeRows.filter((r) => !r.parentId);
  const selectedParent = parents.find((p) => p.id === selectedParentId) ?? null;

  const visibleList = selectedParent
    ? activeRows.filter((r) => r.parentId === selectedParent.id)
    : parents;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setMsg(null);
    const res = await fetch("/api/v1/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        type: catType,
        parentId: selectedParent ? selectedParent.id : null,
      }),
    });
    if (res.ok) {
      setNewName("");
      setMsg("已新增類別");
      load();
    }
  }

  async function handleDelete(item: CategoryRow) {
    setMsg(null);
    const res = await fetch(`/api/v1/accounts/${item.id}`, {
      method: "DELETE",
    });
    const data = await res.json();
    setMsg(data.message ?? (data.deleted ? "已刪除類別" : "已封存類別"));
    load();
  }

  return (
    <AppShell
      title={selectedParent ? selectedParent.name : "收支類別"}
      headerRight={
        selectedParent ? (
          <button
            type="button"
            onClick={() => setSelectedParentId(null)}
            className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
          >
            <ChevronLeft className="h-4 w-4" />
            返回上層
          </button>
        ) : (
          <Link
            href="/settings"
            className="inline-flex items-center gap-0.5 text-xs text-[var(--text-secondary)]"
          >
            <ChevronLeft className="h-4 w-4" />
            設定
          </Link>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {!selectedParent && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">
            {(
              [
                ["EXPENSE", "支出類別"],
                ["INCOME", "收入類別"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setCatType(val);
                  setSelectedParentId(null);
                }}
                className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                  catType === val
                    ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleAdd} className="flex gap-2">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={
              selectedParent
                ? `新增「${selectedParent.name}」的子類別...`
                : "新增主類別名稱..."
            }
            className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-[var(--accent-foreground)]"
          >
            <Plus className="h-4 w-4" />
            新增
          </button>
        </form>

        {msg && (
          <p className="text-xs text-[var(--text-secondary)]">{msg}</p>
        )}

        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {visibleList.length === 0 ? (
            <p className="p-6 text-center text-xs text-[var(--text-secondary)]">
              尚無類別
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {visibleList.map((item) => {
                const children = activeRows.filter(
                  (c) => c.parentId === item.id
                );
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3.5 py-2.5"
                  >
                    <button
                      type="button"
                      disabled={Boolean(selectedParent)}
                      onClick={() => setSelectedParentId(item.id)}
                      className="flex min-w-0 flex-1 flex-col text-left"
                    >
                      <span className="text-sm font-medium">
                        {item.name}
                        {!selectedParent && children.length > 0 && (
                          <span className="ml-1.5 text-xs text-[var(--text-secondary)]">
                            ({children.length})
                          </span>
                        )}
                      </span>
                      {!selectedParent && children.length > 0 && (
                        <span className="truncate text-xs text-[var(--text-secondary)]">
                          {children.map((c) => c.name).join(", ")}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDelete(item)}
                        aria-label={`刪除 ${item.name}`}
                        className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      {!selectedParent && (
                        <button
                          type="button"
                          onClick={() => setSelectedParentId(item.id)}
                          aria-label={`管理 ${item.name} 子類別`}
                          className="rounded-lg p-1 text-[var(--text-secondary)]"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
