"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronLeft, ChevronUp, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface AccountOption {
  id: string;
  name: string;
  type: string;
  subtype?: string | null;
  parentId?: string | null;
  isArchived?: boolean;
}

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  RECEIVABLE: "應收代墊款",
  CREDIT_CARD: "信用卡",
  BANK: "銀行帳戶",
  E_WALLET: "電子貨幣",
  INVESTMENT: "投資帳戶",
  TIME_DEPOSIT: "定期存款",
  LOAN: "貸款",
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

function formatLocalTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export interface ReviewItemDTO {
  id: string;
  postedAt: string;
  description: string;
  rawPayload: string | null;
  entries: Array<{
    id: string;
    accountId: string;
    accountName: string;
    baseAmountMinor: number;
  }>;
}

type ReviewEditState = {
  description: string;
  debitId: string;
  creditId: string;
  remember: boolean;
  mode: "EXPENSE" | "TRANSFER" | "AR";
  arDirection: "RECEIVABLE" | "PAYABLE";
  counterpartyName: string;
};

function buildInitialEdits(revItems: ReviewItemDTO[]) {
  const init: Record<string, ReviewEditState> = {};
  for (const item of revItems) {
    const d = item.entries.find((e) => e.baseAmountMinor > 0);
    const c = item.entries.find((e) => e.baseAmountMinor < 0);
    init[item.id] = {
      description: item.description,
      debitId: d?.accountId ?? "",
      creditId: c?.accountId ?? "",
      remember: true,
      mode: "EXPENSE",
      arDirection: "RECEIVABLE",
      counterpartyName: "",
    };
  }
  return init;
}

export function ReviewView({
  initialItems,
  initialAccounts,
}: {
  initialItems: ReviewItemDTO[];
  initialAccounts: AccountOption[];
}) {
  const [items, setItems] = React.useState<ReviewItemDTO[]>(initialItems);
  const [accounts, setAccounts] =
    React.useState<AccountOption[]>(initialAccounts);
  const [edits, setEdits] = React.useState(() =>
    buildInitialEdits(initialItems)
  );
  const [expandedRaw, setExpandedRaw] = React.useState<Record<string, boolean>>({});
  const swipeStartX = React.useRef<Record<string, number>>({});
  const pendingOpsRef = React.useRef(0);
  const dismissedIdsRef = React.useRef<Set<string>>(new Set());

  const load = React.useCallback(async () => {
    const [revRes, accRes] = await Promise.all([
      fetch("/api/v1/reviews"),
      fetch("/api/v1/accounts"),
    ]);
    if (pendingOpsRef.current > 0) return;
    const revData = await revRes.json();
    const accData = await accRes.json();
    const revItems = ((revData.items ?? []) as ReviewItemDTO[]).filter(
      (it) => !dismissedIdsRef.current.has(it.id)
    );
    setItems(revItems);
    setAccounts(accData.accounts ?? []);
    setEdits((prev) => {
      const fresh = buildInitialEdits(revItems);
      for (const id of Object.keys(fresh)) {
        if (prev[id]) fresh[id] = prev[id];
      }
      return fresh;
    });
  }, []);

  const accountNameMap = React.useMemo(
    () => new Map(accounts.map((a) => [a.id, a.name])),
    [accounts]
  );
  const expenseAccounts = accounts.filter(
    (a) => a.type === "EXPENSE" && !a.isArchived
  );
  const expenseGroups = React.useMemo(() => {
    const parents = expenseAccounts.filter((a) => !a.parentId);
    return parents.map((p) => ({
      parent: p,
      children: expenseAccounts.filter((c) => c.parentId === p.id),
    }));
  }, [expenseAccounts]);

  const paymentAccounts = accounts
    .filter(
      (a) =>
        (a.type === "ASSET" || a.type === "LIABILITY") &&
        !a.isArchived
    )
    .sort((a, b) => {
      const sa = SUBTYPE_ORDER[a.subtype ?? (a.type === "LIABILITY" ? "CREDIT_CARD" : "BANK")] ?? 99;
      const sb = SUBTYPE_ORDER[b.subtype ?? (b.type === "LIABILITY" ? "CREDIT_CARD" : "BANK")] ?? 99;
      return sa - sb;
    });
  const paymentGroups = React.useMemo(() => {
    const map = new Map<string, AccountOption[]>();
    for (const acc of paymentAccounts) {
      const k = acc.subtype ?? (acc.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
      const list = map.get(k) ?? [];
      list.push(acc);
      map.set(k, list);
    }
    return Array.from(map.entries());
  }, [paymentAccounts]);

  async function approve(item: ReviewItemDTO) {
    const edit = edits[item.id];
    const nextDesc = edit?.description.trim() || item.description;
    dismissedIdsRef.current.add(item.id);
    pendingOpsRef.current += 1;
    setItems((prev) => prev.filter((it) => it.id !== item.id));
    try {
      await fetch("/api/v1/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transactionId: item.id,
          description: nextDesc,
          debitAccountId: edit?.debitId || undefined,
          creditAccountId: edit?.creditId || undefined,
          rememberMerchantPattern:
            edit?.mode !== "AR" && edit?.remember ? nextDesc : undefined,
          mode: edit?.mode ?? "EXPENSE",
          arDirection: edit?.mode === "AR" ? edit.arDirection : undefined,
          counterpartyName:
            edit?.mode === "AR" ? edit.counterpartyName.trim() || undefined : undefined,
        }),
      });
      if (typeof window !== "undefined") {
        try {
          for (let i = window.localStorage.length - 1; i >= 0; i--) {
            const k = window.localStorage.key(i);
            if (
              k?.startsWith("moneylog_swr_v1:ledger:") ||
              k === "moneylog_swr_v1:receivables"
            ) {
              window.localStorage.removeItem(k);
            }
          }
          window.dispatchEvent(new Event("moneylog-tx-synced"));
        } catch {}
      }
    } finally {
      pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1);
      if (pendingOpsRef.current === 0) {
        void load();
      }
    }
  }

  async function removeItem(id: string) {
    dismissedIdsRef.current.add(id);
    pendingOpsRef.current += 1;
    setItems((prev) => prev.filter((it) => it.id !== id));
    try {
      await fetch(`/api/v1/transactions/${id}`, { method: "DELETE" });
    } finally {
      pendingOpsRef.current = Math.max(0, pendingOpsRef.current - 1);
      if (pendingOpsRef.current === 0) {
        void load();
      }
    }
  }

  return (
    <AppShell
      title="待審核區"
      headerLeft={
        <Link
          href="/settings"
          className="-ml-2 inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-5 w-5" />
          設定
        </Link>
      }
    >
      <div className="flex flex-col gap-3">
        {items.length > 0 && (
          <p className="text-xs text-[var(--text-secondary)]">
            提示：向右滑動卡片或點擊「確認入帳」即可記進帳本。
          </p>
        )}

        {items.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            目前沒有待審核的紀錄
          </div>
        ) : (
          items.map((item) => {
            const amount =
              item.entries.find((e) => e.baseAmountMinor > 0)
                ?.baseAmountMinor ?? 0;
            let meta: { raw_text?: string; reasoning?: string } = {};
            try {
              if (item.rawPayload) meta = JSON.parse(item.rawPayload);
            } catch {}

            const edit: ReviewEditState = edits[item.id] ?? {
              description: item.description,
              debitId: "",
              creditId: "",
              remember: true,
              mode: "EXPENSE",
              arDirection: "RECEIVABLE",
              counterpartyName: "",
            };

            return (
              <div
                key={item.id}
                onTouchStart={(e) => {
                  const x = e.touches[0]?.clientX;
                  if (x !== undefined) swipeStartX.current[item.id] = x;
                }}
                onTouchEnd={(e) => {
                  const start = swipeStartX.current[item.id];
                  const end = e.changedTouches[0]?.clientX;
                  if (
                    start !== undefined &&
                    end !== undefined &&
                    end - start > 90
                  ) {
                    approve(item);
                  }
                }}
                className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                {/* 1. Header: Editable Description + Amount + Local Time */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        value={edit.description}
                        onChange={(e) =>
                          setEdits({
                            ...edits,
                            [item.id]: { ...edit, description: e.target.value },
                          })
                        }
                        placeholder="輸入說明或商家名稱..."
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] py-1.5 pl-2.5 pr-7 text-sm font-medium text-[var(--text-primary)] placeholder:font-normal placeholder:text-[var(--text-secondary)]/50 focus:border-[var(--accent)] focus:outline-none"
                      />
                      {edit.description && (
                        <button
                          type="button"
                          onClick={() =>
                            setEdits({
                              ...edits,
                              [item.id]: { ...edit, description: "" },
                            })
                          }
                          aria-label="清除說明"
                          className="absolute right-1.5 rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="tabular-nums">
                        {formatLocalTimestamp(item.postedAt)}
                      </span>
                      {meta.raw_text && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedRaw((prev) => ({
                              ...prev,
                              [item.id]: !prev[item.id],
                            }))
                          }
                          className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] underline decoration-[var(--border)] underline-offset-2"
                        >
                          原文
                          {expandedRaw[item.id] ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <span className="tabular-nums shrink-0 text-sm font-semibold">
                    $ {amount.toLocaleString()}
                  </span>
                </div>

                {meta.raw_text && expandedRaw[item.id] && (
                  <p className="rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                    {meta.raw_text}
                  </p>
                )}

                {/* 2. Mode Switcher (Expense / Transfer / AR-AP) */}
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--surface-subtle)] p-0.5 text-[11px]">
                  {(
                    [
                      ["EXPENSE", "支出"],
                      ["TRANSFER", "轉帳"],
                      ["AR", "應收／應付"],
                    ] as const
                  ).map(([m, mLabel]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        const isDebitPayment = paymentAccounts.some(
                          (a) => a.id === edit.debitId
                        );
                        const nextDebitId =
                          m === "TRANSFER" && !isDebitPayment
                            ? (paymentAccounts[0]?.id ?? "")
                            : m === "EXPENSE" && isDebitPayment
                              ? (expenseAccounts[0]?.id ?? "")
                              : edit.debitId;
                        setEdits({
                          ...edits,
                          [item.id]: {
                            ...edit,
                            mode: m,
                            debitId: nextDebitId,
                          },
                        });
                      }}
                      className={`rounded-md py-1 font-medium transition-colors ${
                        edit.mode === m
                          ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                </div>

                {/* 3. Account / Category / AR Selectors */}
                {edit.mode === "AR" ? (
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-subtle)] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setEdits({
                            ...edits,
                            [item.id]: { ...edit, arDirection: "RECEIVABLE" },
                          })
                        }
                        className={`rounded-md py-1 ${
                          edit.arDirection === "RECEIVABLE"
                            ? "bg-[var(--surface)] text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        別人欠我（應收）
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEdits({
                            ...edits,
                            [item.id]: { ...edit, arDirection: "PAYABLE" },
                          })
                        }
                        className={`rounded-md py-1 ${
                          edit.arDirection === "PAYABLE"
                            ? "bg-[var(--surface)] text-[var(--text-primary)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        我欠別人（應付）
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={edit.counterpartyName}
                        onChange={(e) =>
                          setEdits({
                            ...edits,
                            [item.id]: {
                              ...edit,
                              counterpartyName: e.target.value,
                            },
                          })
                        }
                        placeholder="對象（留空取說明首詞）"
                        className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60 focus:border-[var(--accent)] focus:outline-none"
                      />
                      {edit.arDirection === "RECEIVABLE" ? (
                        <select
                          aria-label="選擇付款帳戶"
                          value={edit.creditId}
                          onChange={(e) =>
                            setEdits({
                              ...edits,
                              [item.id]: { ...edit, creditId: e.target.value },
                            })
                          }
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                        >
                          {paymentGroups.map(([subKey, list]) => (
                            <optgroup
                              key={subKey}
                              label={SUBTYPE_LABELS[subKey] ?? subKey}
                            >
                              {list.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      ) : (
                        <select
                          aria-label="選擇消費類別"
                          value={edit.debitId}
                          onChange={(e) =>
                            setEdits({
                              ...edits,
                              [item.id]: { ...edit, debitId: e.target.value },
                            })
                          }
                          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                        >
                          {expenseGroups.map(({ parent, children }) =>
                            children.length > 0 ? (
                              <optgroup key={parent.id} label={parent.name}>
                                <option value={parent.id}>
                                  {parent.name}（主類）
                                </option>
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
                            )
                          )}
                        </select>
                      )}
                    </div>
                  </div>
                ) : edit.mode === "TRANSFER" ? (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="由（轉出帳戶）"
                      value={edit.creditId}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, creditId: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                    >
                      {paymentGroups.map(([subKey, list]) => (
                        <optgroup
                          key={subKey}
                          label={SUBTYPE_LABELS[subKey] ?? subKey}
                        >
                          {list.map((a) => (
                            <option key={a.id} value={a.id}>
                              由：{a.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    <select
                      aria-label="至（轉入帳戶）"
                      value={edit.debitId}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, debitId: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                    >
                      {paymentGroups.map(([subKey, list]) => (
                        <optgroup
                          key={subKey}
                          label={SUBTYPE_LABELS[subKey] ?? subKey}
                        >
                          {list.map((a) => (
                            <option key={a.id} value={a.id}>
                              至：{a.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="選擇類別"
                      value={edit.debitId}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, debitId: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {expenseGroups.map(({ parent, children }) =>
                        children.length > 0 ? (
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
                        )
                      )}
                    </select>

                    <select
                      aria-label="選擇帳戶"
                      value={edit.creditId}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, creditId: e.target.value },
                        })
                      }
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)]"
                    >
                      {paymentGroups.map(([subKey, list]) => (
                        <optgroup
                          key={subKey}
                          label={SUBTYPE_LABELS[subKey] ?? subKey}
                        >
                          {list.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                )}

                {/* 3. Actions */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={edit.remember}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, remember: e.target.checked },
                        })
                      }
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    記住這家店
                  </label>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => removeItem(item.id)}
                      aria-label="刪除"
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      刪除
                    </button>
                    <button
                      type="button"
                      onClick={() => approve(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-foreground)]"
                    >
                      <Check className="h-3.5 w-3.5" />
                      確認入帳
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </AppShell>
  );
}
