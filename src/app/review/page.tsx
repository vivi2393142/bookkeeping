"use client";

import * as React from "react";
import { Check } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface AccountOption {
  id: string;
  name: string;
  type: string;
}

interface ReviewItem {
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

export default function ReviewPage() {
  const [items, setItems] = React.useState<ReviewItem[]>([]);
  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [edits, setEdits] = React.useState<
    Record<string, { debitId: string; creditId: string; remember: boolean }>
  >({});

  const load = React.useCallback(async () => {
    const [revRes, accRes] = await Promise.all([
      fetch("/api/v1/reviews"),
      fetch("/api/v1/accounts"),
    ]);
    const revData = await revRes.json();
    const accData = await accRes.json();
    const revItems = (revData.items ?? []) as ReviewItem[];
    setItems(revItems);
    setAccounts(accData.accounts ?? []);

    const init: Record<
      string,
      { debitId: string; creditId: string; remember: boolean }
    > = {};
    for (const item of revItems) {
      const d = item.entries.find((e) => e.baseAmountMinor > 0);
      const c = item.entries.find((e) => e.baseAmountMinor < 0);
      init[item.id] = {
        debitId: d?.accountId ?? "",
        creditId: c?.accountId ?? "",
        remember: true,
      };
    }
    setEdits(init);
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const expenseAccounts = accounts.filter((a) => a.type === "EXPENSE");
  const paymentAccounts = accounts.filter(
    (a) => a.type === "ASSET" || a.type === "LIABILITY"
  );

  async function approve(item: ReviewItem) {
    const edit = edits[item.id];
    await fetch("/api/v1/reviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transactionId: item.id,
        debitAccountId: edit?.debitId || undefined,
        creditAccountId: edit?.creditId || undefined,
        rememberMerchantPattern: edit?.remember ? item.description : undefined,
      }),
    });
    load();
  }

  return (
    <AppShell title="待審核箱">
      <div className="flex flex-col gap-4">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            目前沒有待審核交易，所有帳目皆已確認入帳。
          </div>
        ) : (
          items.map((item) => {
            const amount =
              item.entries.find((e) => e.baseAmountMinor > 0)?.baseAmountMinor ??
              0;
            let meta: { raw_text?: string; reasoning?: string; confidence_score?: number } = {};
            try {
              if (item.rawPayload) meta = JSON.parse(item.rawPayload);
            } catch {}

            const edit = edits[item.id] ?? {
              debitId: "",
              creditId: "",
              remember: true,
            };

            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold">{item.description}</p>
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      {item.postedAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                  <span className="tabular-nums text-base font-semibold">
                    NT$ {amount.toLocaleString()}
                  </span>
                </div>

                {meta.raw_text && (
                  <pre className="whitespace-pre-wrap rounded-xl bg-[var(--surface-subtle)] p-2.5 font-mono text-xs text-[var(--text-secondary)]">
                    {meta.raw_text}
                  </pre>
                )}

                {meta.reasoning && (
                  <p className="text-xs text-[var(--status-warning)]">
                    {meta.reasoning}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={edit.debitId}
                    onChange={(e) =>
                      setEdits({
                        ...edits,
                        [item.id]: { ...edit, debitId: e.target.value },
                      })
                    }
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                  >
                    {expenseAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        科目：{a.name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={edit.creditId}
                    onChange={(e) =>
                      setEdits({
                        ...edits,
                        [item.id]: { ...edit, creditId: e.target.value },
                      })
                    }
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                  >
                    {paymentAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        付款：{a.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={edit.remember}
                      onChange={(e) =>
                        setEdits({
                          ...edits,
                          [item.id]: { ...edit, remember: e.target.checked },
                        })
                      }
                      className="accent-[var(--accent)]"
                    />
                    記住此商家規則
                  </label>

                  <button
                    type="button"
                    onClick={() => approve(item)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--status-success)] px-4 py-2 text-xs font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    核准入帳
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </AppShell>
  );
}
