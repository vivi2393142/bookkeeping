"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Play, Plus, Trash2 } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface RecurringRuleRow {
  id: string;
  name: string;
  frequency: string;
  dayOfMonth: number | null;
  templatePayload: string;
  lastRunAt: string | null;
}

interface AccountOption {
  id: string;
  name: string;
  type: string;
  parentId?: string | null;
  isArchived?: boolean;
}

export default function SettingsRecurringPage() {
  const [rules, setRules] = React.useState<RecurringRuleRow[]>([]);
  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [showAdd, setShowAdd] = React.useState(false);

  const [name, setName] = React.useState("");
  const [dayOfMonth, setDayOfMonth] = React.useState("28");
  const [kind, setKind] = React.useState<"EXPENSE" | "INCOME" | "TRANSFER">("EXPENSE");
  const [amount, setAmount] = React.useState("");
  const [fromId, setFromId] = React.useState("");
  const [toId, setToId] = React.useState("");
  const [msg, setMsg] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const [rRes, aRes] = await Promise.all([
      fetch("/api/v1/recurring"),
      fetch("/api/v1/accounts"),
    ]);
    const rData = await rRes.json();
    const aData = await aRes.json();
    setRules(rData.rules ?? []);
    const active = ((aData.accounts ?? []) as AccountOption[]).filter(
      (a) => !a.isArchived
    );
    setAccounts(active);
    const assetLiab = active.filter(
      (a) => a.type === "ASSET" || a.type === "LIABILITY"
    );
    const exp = active.filter((a) => a.type === "EXPENSE");
    if (assetLiab[0] && !fromId) setFromId(assetLiab[0].id);
    if (exp[0] && !toId) setToId(exp[0].id);
  }, [fromId, toId]);

  React.useEffect(() => {
    load();
  }, [load]);

  const assetLiab = accounts.filter(
    (a) => a.type === "ASSET" || a.type === "LIABILITY"
  );
  const expenseAccs = accounts.filter((a) => a.type === "EXPENSE");
  const incomeAccs = accounts.filter((a) => a.type === "INCOME");
  const fromOptions = kind === "INCOME" ? incomeAccs : assetLiab;
  const toOptions =
    kind === "TRANSFER" || kind === "INCOME" ? assetLiab : expenseAccs;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !amount || !fromId || !toId) return;
    const res = await fetch("/api/v1/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        frequency: "MONTHLY",
        dayOfMonth: Math.min(31, Math.max(1, Math.round(Number(dayOfMonth)))),
        kind,
        amount: Math.round(Number(amount)),
        fromAccountId: fromId,
        toAccountId: toId,
      }),
    });
    if (res.ok) {
      setShowAdd(false);
      setName("");
      setAmount("");
      setMsg("已新增重複項目");
      load();
    }
  }

  async function handleRunNow(ruleId: string) {
    const res = await fetch("/api/v1/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_now", ruleId }),
    });
    if (res.ok) {
      setMsg("已立即入帳一筆");
      load();
    }
  }

  async function handleDelete(id: string) {
    await fetch(`/api/v1/recurring?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    load();
  }

  return (
    <AppShell
      title="重複設定"
      headerRight={
        <div className="flex items-center gap-2">
          <Link
            href="/settings"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-4.5 w-4.5" />
            設定
          </Link>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="rounded-lg p-1 text-[var(--text-secondary)]"
            aria-label="新增重複規則"
          >
            <Plus className="h-5 w-5" />
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {msg && (
          <div className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--status-success)]">
            {msg}
          </div>
        )}

        {showAdd && (
          <form
            onSubmit={handleCreate}
            className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-subtle)] p-1">
              {(
                [
                  ["EXPENSE", "每月支出"],
                  ["INCOME", "每月收入"],
                  ["TRANSFER", "每月轉帳"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setKind(val);
                    if (val === "INCOME") {
                      if (incomeAccs[0]) setFromId(incomeAccs[0].id);
                      if (assetLiab[0]) setToId(assetLiab[0].id);
                    } else if (val === "TRANSFER") {
                      if (assetLiab[0]) setFromId(assetLiab[0].id);
                      if (assetLiab[1]) setToId(assetLiab[1].id);
                    } else {
                      if (assetLiab[0]) setFromId(assetLiab[0].id);
                      if (expenseAccs[0]) setToId(expenseAccs[0].id);
                    }
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium ${
                    kind === val
                      ? "bg-[var(--surface)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              placeholder="項目名稱（如：還留學貸本金、006208）"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
            />

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-[var(--text-secondary)]">
                  金額
                </label>
                <input
                  type="number"
                  required
                  inputMode="numeric"
                  placeholder="金額"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-[var(--text-secondary)]">
                  每月執行日（1～31）
                </label>
                <input
                  type="number"
                  min={1}
                  max={31}
                  placeholder="28"
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  className="tabular-nums rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs text-[var(--text-secondary)]">
                {kind === "INCOME" ? "收入分類" : "付款／轉出帳戶"}
              </label>
              <select
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
              >
                {fromOptions.map((a) => {
                  const parentName = a.parentId
                    ? accounts.find((p) => p.id === a.parentId)?.name
                    : null;
                  return (
                    <option key={a.id} value={a.id}>
                      {parentName ? `${parentName} / ${a.name}` : a.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs text-[var(--text-secondary)]">
                {kind === "INCOME"
                  ? "入帳帳戶"
                  : kind === "TRANSFER"
                    ? "轉入帳戶"
                    : "費用分類"}
              </label>
              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
              >
                {toOptions.map((a) => {
                  const parentName = a.parentId
                    ? accounts.find((p) => p.id === a.parentId)?.name
                    : null;
                  return (
                    <option key={a.id} value={a.id}>
                      {parentName ? `${parentName} / ${a.name}` : a.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <button
              type="submit"
              className="rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)]"
            >
              儲存規則
            </button>
          </form>
        )}

        <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {rules.length === 0 ? (
            <p className="p-8 text-center text-xs text-[var(--text-secondary)]">
              尚無重複設定，點右上角 + 新增每月固定扣款或定期定額
            </p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {rules.map((r) => {
                const tpl = JSON.parse(r.templatePayload) as {
                  amount: number;
                  kind: string;
                };
                return (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-3.5 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{r.name}</p>
                      <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                        每月 {r.dayOfMonth ?? 1} 日 ·{" "}
                        {tpl.kind === "TRANSFER" ? "轉帳" : "支出"} $
                        {tpl.amount.toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleRunNow(r.id)}
                        title="立即執行一筆"
                        className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Play className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(r.id)}
                        className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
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
