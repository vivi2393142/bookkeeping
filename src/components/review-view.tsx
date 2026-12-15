"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface AccountOption {
  id: string;
  name: string;
  type: string;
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

function buildInitialEdits(revItems: ReviewItemDTO[]) {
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
  const swipeStartX = React.useRef<Record<string, number>>({});

  const load = React.useCallback(async () => {
    const [revRes, accRes] = await Promise.all([
      fetch("/api/v1/reviews"),
      fetch("/api/v1/accounts"),
    ]);
    const revData = await revRes.json();
    const accData = await accRes.json();
    const revItems = (revData.items ?? []) as ReviewItemDTO[];
    setItems(revItems);
    setAccounts(accData.accounts ?? []);
    setEdits(buildInitialEdits(revItems));
  }, []);

  const expenseAccounts = accounts.filter((a) => a.type === "EXPENSE");
  const paymentAccounts = accounts.filter(
    (a) => a.type === "ASSET" || a.type === "LIABILITY"
  );

  async function approve(item: ReviewItemDTO) {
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
    <AppShell
      title="待審核區"
      headerRight={
        <Link
          href="/settings"
          className="-mr-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ChevronLeft className="h-4.5 w-4.5" />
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

            const edit = edits[item.id] ?? {
              debitId: "",
              creditId: "",
              remember: true,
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
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold">{item.description}</p>
                    <p className="tabular-nums text-xs text-[var(--text-secondary)]">
                      {item.postedAt.slice(0, 16).replace("T", " ")}
                    </p>
                  </div>
                  <span className="tabular-nums text-base font-semibold">
                    {amount.toLocaleString()}
                  </span>
                </div>

                {meta.raw_text && (
                  <p className="rounded-lg bg-[var(--surface-subtle)] px-2.5 py-2 text-xs text-[var(--text-secondary)]">
                    {meta.raw_text}
                  </p>
                )}

                {meta.reasoning && (
                  <p className="text-xs text-[var(--status-warning)]">
                    {meta.reasoning}
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {expenseAccounts.slice(0, 12).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() =>
                          setEdits({
                            ...edits,
                            [item.id]: { ...edit, debitId: a.id },
                          })
                        }
                        className={`rounded-md border px-2 py-1 text-xs ${
                          edit.debitId === a.id
                            ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                            : "border-[var(--border)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {paymentAccounts.slice(0, 10).map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() =>
                          setEdits({
                            ...edits,
                            [item.id]: { ...edit, creditId: a.id },
                          })
                        }
                        className={`rounded-md border px-2 py-1 text-xs ${
                          edit.creditId === a.id
                            ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                            : "border-[var(--border)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>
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
                    記住這家店
                  </label>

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
            );
          })
        )}
      </div>
    </AppShell>
  );
}
