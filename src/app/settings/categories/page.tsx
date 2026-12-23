"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Minus,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface CategoryRow {
  id: string;
  parentId: string | null;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  isArchived: boolean;
}

export default function SettingsCategoriesPage() {
  const router = useRouter();
  const [catType, setCatType] = React.useState<"EXPENSE" | "INCOME">("EXPENSE");
  const [selectedParentId, setSelectedParentId] = React.useState<string | null>(
    null
  );
  const [rows, setRows] = React.useState<CategoryRow[]>([]);
  const [newName, setNewName] = React.useState("");
  const [editMode, setEditMode] = React.useState(false);
  const [draggedId, setDraggedId] = React.useState<string | null>(null);
  const rowsRef = React.useRef<CategoryRow[]>(rows);
  React.useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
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
    const trimmedName = newName.trim();
    const prevRows = rows;
    const tempRow: CategoryRow = {
      id: `opt-${Date.now()}`,
      parentId: selectedParent ? selectedParent.id : null,
      name: trimmedName,
      type: catType,
      isArchived: false,
    };
    setRows([...rows, tempRow]);
    setNewName("");
    setMsg("已新增類別");

    try {
      const res = await fetch("/api/v1/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          type: catType,
          parentId: selectedParent ? selectedParent.id : null,
        }),
      });
      if (!res.ok) {
        setRows(prevRows);
        setMsg("新增類別失敗，已還原");
        return;
      }
      try {
        window.localStorage.removeItem("moneylog_swr_v1:all_accounts");
      } catch {}
      void load();
    } catch {
      setRows(prevRows);
      setMsg("網路錯誤，新增類別已還原");
    }
  }

  async function handleDelete(item: CategoryRow) {
    setMsg(null);
    const prevRows = rows;
    setRows(rows.filter((r) => r.id !== item.id));
    setMsg(`已刪除「${item.name}」`);

    try {
      const res = await fetch(`/api/v1/accounts/${item.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRows(prevRows);
        setMsg(data.error ?? "無法刪除類別，已還原");
        return;
      }
      setMsg(data.message ?? (data.deleted ? "已刪除類別" : "已封存類別"));
      try {
        window.localStorage.removeItem("moneylog_swr_v1:all_accounts");
      } catch {}
      void load();
    } catch {
      setRows(prevRows);
      setMsg("網路錯誤，刪除類別已還原");
    }
  }

  async function persistVisibleOrder(nextVisible: CategoryRow[]) {
    const visibleIds = new Set(nextVisible.map((x) => x.id));
    const others = rows.filter((r) => !visibleIds.has(r.id));
    setRows([...nextVisible, ...others]);

    await fetch("/api/v1/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orderedIds: nextVisible.map((x) => x.id) }),
    });
    router.refresh();
  }

  function swapItemsLive(sourceId: string, targetId: string) {
    if (sourceId === targetId) return;
    setRows((prev) => {
      const fromIdx = prev.findIndex((x) => x.id === sourceId);
      const toIdx = prev.findIndex((x) => x.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved!);
      rowsRef.current = next;
      return next;
    });
  }

  async function finishDrag() {
    if (!draggedId) return;
    setDraggedId(null);
    const currentVisible = rowsRef.current.filter((r) =>
      selectedParent
        ? r.type === catType && r.parentId === selectedParent.id
        : r.type === catType && !r.parentId
    );
    await persistVisibleOrder(currentVisible);
  }

  return (
    <AppShell
      title={selectedParent ? selectedParent.name : "收支類別"}
      headerLeft={
        selectedParent ? (
          <button
            type="button"
            onClick={() => setSelectedParentId(null)}
            className="-ml-2 inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-5 w-5" />
            上層
          </button>
        ) : (
          <Link
            href="/settings"
            className="-ml-2 inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-5 w-5" />
            設定
          </Link>
        )
      }
      headerRight={
        <button
          type="button"
          onClick={() => setEditMode((v) => !v)}
          aria-label={editMode ? "完成排序" : "編輯排序"}
          className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {editMode ? (
            <X className="h-4.5 w-4.5" />
          ) : (
            <Pencil className="h-4 w-4" />
          )}
        </button>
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

        {msg && <p className="text-xs text-[var(--text-secondary)]">{msg}</p>}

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

                if (editMode) {
                  return (
                    <div
                      key={item.id}
                      data-sort-id={item.id}
                      className={`flex items-center justify-between px-3 py-2 text-xs transition-colors ${
                        draggedId === item.id
                          ? "bg-[var(--surface-subtle)]"
                          : ""
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          aria-label={`刪除 ${item.name}`}
                          className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-alert)] text-white"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span>{item.name}</span>
                      </div>
                      <div
                        role="button"
                        aria-label="拖曳排序"
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          setDraggedId(item.id);
                        }}
                        onPointerMove={(e) => {
                          if (draggedId !== item.id) return;
                          const el = document
                            .elementFromPoint(e.clientX, e.clientY)
                            ?.closest("[data-sort-id]");
                          const overId = el?.getAttribute("data-sort-id");
                          if (overId && overId !== item.id) {
                            swapItemsLive(item.id, overId);
                          }
                        }}
                        onPointerUp={finishDrag}
                        onPointerCancel={finishDrag}
                        className="touch-none cursor-grab p-1 text-[var(--text-secondary)] active:cursor-grabbing"
                      >
                        <GripVertical className="h-4.5 w-4.5" />
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-3 py-2"
                  >
                    <button
                      type="button"
                      disabled={Boolean(selectedParent)}
                      onClick={() => setSelectedParentId(item.id)}
                      className="flex min-w-0 flex-1 flex-col text-left"
                    >
                      <span className="text-xs">
                        {item.name}
                        {!selectedParent && children.length > 0 && (
                          <span className="ml-1.5 text-[11px] text-[var(--text-secondary)]">
                            ({children.length})
                          </span>
                        )}
                      </span>
                      {!selectedParent && children.length > 0 && (
                        <span className="truncate text-[11px] text-[var(--text-secondary)]">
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
