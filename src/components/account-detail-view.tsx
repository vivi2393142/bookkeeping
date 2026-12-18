"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { readClientCache, writeClientCache } from "@/lib/client-cache";

interface TxEntry {
  id: string;
  accountId: string;
  accountName: string;
  accountType: string;
  amount: number;
  currency: string;
  baseAmountMinor: number;
}

interface TxRow {
  id: string;
  postedAt: string;
  description: string;
  memo: string | null;
  status: string;
  entries: TxEntry[];
}

interface AccountRow {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  subtype: string | null;
  currency: string;
  includeInTotal: boolean;
  isArchived: boolean;
  balanceTwd: number;
  creditCardConfig: {
    creditLimit: number;
    statementClosingDay: number;
    paymentDueDay: number;
    autoDebitAccountId: string | null;
    autoDebitEnabled: boolean;
  } | null;
}

function getCycleRange(
  anchorMonthOffset: number,
  closingDay: number | null
): { from: string; to: string; label: string } {
  const now = new Date();
  if (!closingDay) {
    const target = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + anchorMonthOffset, 1)
    );
    const y = target.getUTCFullYear();
    const m = target.getUTCMonth();
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 0));
    return {
      from: start.toISOString().slice(0, 10),
      to: end.toISOString().slice(0, 10),
      label: `${y} 年 ${m + 1} 月`,
    };
  }

  // Determine current open cycle start/end based on closingDay
  const todayDay = now.getUTCDate();
  const baseMonthOffset = todayDay >= closingDay ? 0 : -1;
  const startMonth = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() + baseMonthOffset + anchorMonthOffset,
      1
    )
  );
  const startMaxDay = new Date(
    Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const startDate = new Date(
    Date.UTC(
      startMonth.getUTCFullYear(),
      startMonth.getUTCMonth(),
      Math.min(closingDay, startMaxDay)
    )
  );

  const nextMonth = new Date(
    Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + 1, 1)
  );
  const nextMaxDay = new Date(
    Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)
  ).getUTCDate();
  const endDate = new Date(
    Date.UTC(
      nextMonth.getUTCFullYear(),
      nextMonth.getUTCMonth(),
      Math.min(closingDay, nextMaxDay)
    )
  );
  endDate.setUTCDate(endDate.getUTCDate() - 1);

  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;

  return {
    from: startDate.toISOString().slice(0, 10),
    to: endDate.toISOString().slice(0, 10),
    label: `${fmt(startDate)} ~ ${fmt(endDate).slice(5)}`,
  };
}

export function AccountDetailView({ accountId }: { accountId: string }) {
  const router = useRouter();
  const [account, setAccount] = React.useState<AccountRow | null>(() => {
    const cached = readClientCache<AccountRow[]>("accounts");
    return cached?.find((a) => a.id === accountId) ?? null;
  });
  const [allAccounts, setAllAccounts] = React.useState<AccountRow[]>(
    () => readClientCache<AccountRow[]>("accounts") ?? []
  );
  const [offset, setOffset] = React.useState(0);
  const [items, setItems] = React.useState<TxRow[]>(() => {
    return readClientCache<TxRow[]>(`account_tx:${accountId}:0`) ?? [];
  });

  // Edit modal
  const [showEdit, setShowEdit] = React.useState(false);
  const [editName, setEditName] = React.useState("");
  const [editInclude, setEditInclude] = React.useState(true);
  const [editClosingDay, setEditClosingDay] = React.useState("27");
  const [editDueDay, setEditDueDay] = React.useState("13");
  const [editAutoDebitAcc, setEditAutoDebitAcc] = React.useState("");
  const [editAutoDebitOn, setEditAutoDebitOn] = React.useState(false);

  const closingDay =
    account?.subtype === "CREDIT_CARD"
      ? (account.creditCardConfig?.statementClosingDay ?? null)
      : null;

  const range = React.useMemo(
    () => getCycleRange(offset, closingDay),
    [offset, closingDay]
  );

  const load = React.useCallback(async () => {
    const cacheKey = `account_tx:${accountId}:${offset}`;
    const cachedTx = readClientCache<TxRow[]>(cacheKey);
    if (cachedTx) setItems(cachedTx);

    const [accRes, txRes] = await Promise.all([
      fetch("/api/v1/accounts"),
      fetch(
        `/api/v1/transactions?accountId=${encodeURIComponent(accountId)}&from=${range.from}&to=${range.to}&limit=300`
      ),
    ]);
    const accData = await accRes.json();
    const txData = await txRes.json();
    const accList = ((accData.accounts ?? []) as AccountRow[]).filter(
      (a) => a.type === "ASSET" || a.type === "LIABILITY"
    );
    setAllAccounts(accList);
    writeClientCache("accounts", accList);
    const found = accList.find((a) => a.id === accountId) ?? null;
    setAccount(found);

    const nextTx = (txData.transactions ?? []) as TxRow[];
    setItems(nextTx);
    writeClientCache(cacheKey, nextTx);
  }, [accountId, offset, range.from, range.to]);

  React.useEffect(() => {
    load();
  }, [load]);

  function openEdit() {
    if (!account) return;
    setEditName(account.name);
    setEditInclude(account.includeInTotal);
    setEditClosingDay(
      String(account.creditCardConfig?.statementClosingDay ?? 27)
    );
    setEditDueDay(String(account.creditCardConfig?.paymentDueDay ?? 13));
    setEditAutoDebitAcc(account.creditCardConfig?.autoDebitAccountId ?? "");
    setEditAutoDebitOn(account.creditCardConfig?.autoDebitEnabled ?? false);
    setShowEdit(true);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) return;
    const res = await fetch(`/api/v1/accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName.trim(),
        includeInTotal: editInclude,
        ...(account.subtype === "CREDIT_CARD" && {
          creditCardConfig: {
            creditLimit: account.creditCardConfig?.creditLimit ?? 0,
            statementClosingDay: Number(editClosingDay) || 27,
            paymentDueDay: Number(editDueDay) || 13,
            autoDebitAccountId: editAutoDebitAcc || null,
            autoDebitEnabled: editAutoDebitOn,
          },
        }),
      }),
    });
    if (res.ok) {
      setShowEdit(false);
      await load();
      router.refresh();
    }
  }

  let deposit = 0;
  let withdraw = 0;
  const grouped = new Map<string, TxRow[]>();

  for (const tx of items) {
    if (tx.status !== "POSTED") continue;
    const dayKey = tx.postedAt.slice(0, 10);
    const list = grouped.get(dayKey) ?? [];
    list.push(tx);
    grouped.set(dayKey, list);

    for (const e of tx.entries) {
      if (e.accountId !== accountId) continue;
      if (e.baseAmountMinor > 0) deposit += e.baseAmountMinor;
      else if (e.baseAmountMinor < 0) withdraw += -e.baseAmountMinor;
    }
  }

  const netPeriod = deposit - withdraw;
  const currentBalance = Number(account?.balanceTwd ?? 0);
  const canPay =
    account?.subtype === "CREDIT_CARD" || account?.subtype === "LOAN";
  const payHref = `/quick?kind=TRANSFER&to=${encodeURIComponent(accountId)}${
    account?.creditCardConfig?.autoDebitAccountId
      ? `&from=${encodeURIComponent(account.creditCardConfig.autoDebitAccountId)}`
      : ""
  }&desc=${encodeURIComponent("結算")}`;

  const bankAccounts = allAccounts.filter(
    (a) =>
      a.type === "ASSET" &&
      (a.subtype === "BANK" || a.subtype === "CASH") &&
      !a.isArchived
  );

  return (
    <AppShell
      title={account?.name ?? "帳戶明細"}
      headerLeft={
        <Link
          href="/accounts"
          className="-ml-2 inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-5 w-5" />
          資產
        </Link>
      }
      headerRight={
        account ? (
          <button
            type="button"
            onClick={openEdit}
            aria-label="編輯帳戶設定"
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Pencil className="h-4.5 w-4.5" />
          </button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        {/* Period selector */}
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
          <button
            type="button"
            onClick={() => setOffset((o) => o - 1)}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="上一期"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tabular-nums text-sm font-semibold">
            {range.label}
          </span>
          <button
            type="button"
            onClick={() => setOffset((o) => o + 1)}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="下一期"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* 4-column summary */}
        <div className="grid grid-cols-4 divide-x divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-center">
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">存入</p>
            <p className="tabular-nums mt-0.5 text-xs font-semibold text-[var(--status-success)]">
              {deposit.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">提款</p>
            <p className="tabular-nums mt-0.5 text-xs font-semibold text-[var(--status-alert)]">
              {withdraw.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">合計</p>
            <p className="tabular-nums mt-0.5 text-xs font-semibold">
              {netPeriod.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--text-secondary)]">結餘</p>
            <p className="tabular-nums mt-0.5 text-xs font-semibold">
              {currentBalance.toLocaleString()}
            </p>
          </div>
        </div>

        {canPay && (
          <Link
            href={payHref}
            className="flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--surface-subtle)]"
          >
            支付（轉帳還款至 {account?.name}）
          </Link>
        )}

        {grouped.size === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            此期間尚無交易紀錄
          </div>
        ) : (
          Array.from(grouped.entries()).map(([day, dayTxs]) => {
            let dayIn = 0;
            let dayOut = 0;
            for (const t of dayTxs) {
              for (const e of t.entries) {
                if (e.accountId !== accountId) continue;
                if (e.baseAmountMinor > 0) dayIn += e.baseAmountMinor;
                else dayOut += -e.baseAmountMinor;
              }
            }
            return (
              <section
                key={day}
                className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]"
              >
                <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1 text-[11px]">
                  <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                    {day}
                  </span>
                  <div className="tabular-nums flex items-center gap-3">
                    {dayIn > 0 && (
                      <span className="text-[var(--status-success)]">
                        $ {dayIn.toLocaleString()}
                      </span>
                    )}
                    {dayOut > 0 && (
                      <span className="text-[var(--status-alert)]">
                        $ {dayOut.toLocaleString()}
                      </span>
                    )}
                  </div>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {dayTxs.map((tx) => {
                    const selfLeg = tx.entries.find(
                      (e) => e.accountId === accountId
                    );
                    const otherLeg = tx.entries.find(
                      (e) => e.accountId !== accountId
                    );
                    const delta = selfLeg?.baseAmountMinor ?? 0;
                    return (
                      <button
                        key={tx.id}
                        type="button"
                        onClick={() => router.push(`/quick?id=${tx.id}`)}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="truncate text-[13px] font-medium leading-snug">
                            {tx.description}
                          </p>
                          <p className="truncate text-[11px] leading-snug text-[var(--text-secondary)]">
                            {otherLeg?.accountName ?? ""}
                            {tx.memo ? ` · ${tx.memo}` : ""}
                          </p>
                        </div>
                        <span
                          className={`tabular-nums shrink-0 text-xs font-semibold ${
                            delta > 0
                              ? "text-[var(--status-success)]"
                              : delta < 0
                                ? "text-[var(--status-alert)]"
                                : ""
                          }`}
                        >
                          $ {Math.abs(delta).toLocaleString()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>

      {showEdit && account && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center">
          <form
            onSubmit={saveEdit}
            className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5"
          >
            <h2 className="text-base font-semibold">編輯 {account.name}</h2>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
            />
            {account.subtype === "CREDIT_CARD" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-[var(--text-secondary)]">
                    結帳日
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editClosingDay}
                    onChange={(e) => setEditClosingDay(e.target.value)}
                    className="tabular-nums mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-[var(--text-secondary)]">
                    繳款日
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={editDueDay}
                    onChange={(e) => setEditDueDay(e.target.value)}
                    className="tabular-nums mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="text-xs text-[var(--text-secondary)]">
                    自動扣款銀行帳戶
                  </label>
                  <select
                    value={editAutoDebitAcc}
                    onChange={(e) => setEditAutoDebitAcc(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
                  >
                    <option value="">不設定自動扣款</option>
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="col-span-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={editAutoDebitOn}
                    onChange={(e) => setEditAutoDebitOn(e.target.checked)}
                  />
                  <span>開啟自動扣款標記</span>
                </label>
              </div>
            )}
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={editInclude}
                onChange={(e) => setEditInclude(e.target.checked)}
              />
              <span>計入資產淨總額</span>
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await fetch(`/api/v1/accounts/${account.id}`, {
                    method: "DELETE",
                  });
                  const data = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    window.alert((data as { error?: string }).error ?? "無法刪除帳戶");
                    return;
                  }
                  try {
                    window.localStorage.removeItem("moneylog_swr_v1:accounts");
                    window.localStorage.removeItem("moneylog_swr_v1:all_accounts");
                  } catch {}
                  setShowEdit(false);
                  router.push("/accounts");
                }}
                className="rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-sm font-medium text-[var(--status-alert)]"
              >
                刪除
              </button>
              <button
                type="button"
                onClick={() => setShowEdit(false)}
                className="flex-1 rounded-xl border border-[var(--border)] py-2.5 text-sm font-medium"
              >
                取消
              </button>
              <button
                type="submit"
                className="flex-1 rounded-xl bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--accent-foreground)]"
              >
                儲存
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
