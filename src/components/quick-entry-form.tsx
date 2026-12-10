"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Plus, Trash2 } from "lucide-react";
import { enqueueOfflineMutation } from "@/lib/offline/queue";

interface AccountOption {
  id: string;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  subtype: string | null;
  currency: string;
}

interface ExchangeRateOption {
  currency: string;
  rateToTwd: number;
}

interface ArSplitDraft {
  counterpartyName: string;
  amountTwd: string;
}

export function QuickEntryForm({
  onSuccess,
}: {
  onSuccess?: () => void;
}) {
  const router = useRouter();
  const amountRef = React.useRef<HTMLInputElement>(null);

  const [kind, setKind] = React.useState<"EXPENSE" | "INCOME" | "TRANSFER">("EXPENSE");
  const [amount, setAmount] = React.useState("");
  const [currency, setCurrency] = React.useState("TWD");
  const [baseAmountTwd, setBaseAmountTwd] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [memo, setMemo] = React.useState("");
  const [fromAccountId, setFromAccountId] = React.useState("");
  const [toAccountId, setToAccountId] = React.useState("");
  const [postedAt, setPostedAt] = React.useState(() => {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    return now.toISOString().slice(0, 16);
  });

  const [enableAr, setEnableAr] = React.useState(false);
  const [arSplits, setArSplits] = React.useState<ArSplitDraft[]>([
    { counterpartyName: "", amountTwd: "" },
  ]);

  const [accounts, setAccounts] = React.useState<AccountOption[]>([]);
  const [rates, setRates] = React.useState<ExchangeRateOption[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    amountRef.current?.focus();
    Promise.all([
      fetch("/api/v1/accounts").then((r) => r.json()),
      fetch("/api/v1/exchange-rates").then((r) => r.json()),
    ])
      .then(([accData, rateData]) => {
        const list = (accData.accounts ?? []) as AccountOption[];
        setAccounts(list);
        setRates((rateData.rates ?? []) as ExchangeRateOption[]);

        const cashOrBank = list.find(
          (a) => (a.type === "ASSET" && a.subtype !== "RECEIVABLE") || a.type === "LIABILITY"
        );
        const exp = list.find((a) => a.type === "EXPENSE");
        if (cashOrBank) setFromAccountId(cashOrBank.id);
        if (exp) setToAccountId(exp.id);
      })
      .catch(() => {});
  }, []);

  // Re-pick sensible defaults when switching kind
  React.useEffect(() => {
    if (accounts.length === 0) return;
    const assetLiab = accounts.filter(
      (a) => a.type === "ASSET" || a.type === "LIABILITY"
    );
    const expenses = accounts.filter((a) => a.type === "EXPENSE");
    const incomes = accounts.filter((a) => a.type === "INCOME");

    if (kind === "EXPENSE") {
      if (assetLiab[0]) setFromAccountId(assetLiab[0].id);
      if (expenses[0]) setToAccountId(expenses[0].id);
    } else if (kind === "INCOME") {
      if (incomes[0]) setFromAccountId(incomes[0].id);
      if (assetLiab[0]) setToAccountId(assetLiab[0].id);
    } else {
      if (assetLiab[0]) setFromAccountId(assetLiab[0].id);
      if (assetLiab[1]) setToAccountId(assetLiab[1].id);
      setEnableAr(false);
    }
  }, [kind, accounts]);

  // Auto-calculate TWD preview from reference FX rate when foreign currency changes
  React.useEffect(() => {
    if (currency === "TWD") {
      setBaseAmountTwd("");
      return;
    }
    const num = Number(amount);
    const rate = rates.find((r) => r.currency === currency)?.rateToTwd;
    if (Number.isFinite(num) && num > 0 && rate) {
      setBaseAmountTwd(String(Math.round(num * rate)));
    }
  }, [amount, currency, rates]);

  const assetLiabAccounts = accounts.filter(
    (a) => a.type === "ASSET" || a.type === "LIABILITY"
  );
  const expenseAccounts = accounts.filter((a) => a.type === "EXPENSE");
  const incomeAccounts = accounts.filter((a) => a.type === "INCOME");

  const fromOptions =
    kind === "INCOME" ? incomeAccounts : assetLiabAccounts;
  const toOptions =
    kind === "EXPENSE" ? expenseAccounts : assetLiabAccounts;

  const totalTwdNum =
    currency === "TWD" ? Number(amount || 0) : Number(baseAmountTwd || 0);
  const arTotalNum = enableAr
    ? arSplits.reduce((s, x) => s + (Number(x.amountTwd) || 0), 0)
    : 0;
  const personalBurden = Math.max(0, totalTwdNum - arTotalNum);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setMessage("請輸入有效金額");
      return;
    }
    if (!fromAccountId || !toAccountId) {
      setMessage("請選擇帳戶與科目");
      return;
    }

    const payload = {
      kind,
      postedAt: new Date(postedAt).toISOString(),
      description:
        description.trim() ||
        toOptions.find((a) => a.id === toAccountId)?.name ||
        "手動記帳",
      memo: memo.trim() || undefined,
      amount:
        currency === "TWD" || ["JPY", "KRW"].includes(currency)
          ? numericAmount
          : Math.round(Number(amount) * 100),
      currency,
      baseAmountTwd:
        currency === "TWD" ? undefined : Math.round(Number(baseAmountTwd)),
      fromAccountId,
      toAccountId,
      arSplits:
        kind === "EXPENSE" && enableAr
          ? arSplits
              .filter((s) => s.counterpartyName.trim() && Number(s.amountTwd) > 0)
              .map((s) => ({
                counterpartyName: s.counterpartyName.trim(),
                amountTwd: Math.round(Number(s.amountTwd)),
              }))
          : undefined,
    };

    setSubmitting(true);
    setMessage(null);

    try {
      if (!navigator.onLine) {
        await enqueueOfflineMutation("/api/v1/transactions", payload);
        setMessage("已離線暫存，網路恢復後將自動同步");
        setAmount("");
        setDescription("");
        setMemo("");
        return;
      }

      const res = await fetch("/api/v1/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "儲存失敗");
      }

      setAmount("");
      setDescription("");
      setMemo("");
      setEnableAr(false);
      setMessage("已成功記帳！");
      onSuccess?.();
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      {/* Kind switcher */}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-subtle)] p-1">
        {(
          [
            ["EXPENSE", "支出"],
            ["INCOME", "收入"],
            ["TRANSFER", "轉帳"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setKind(val)}
            className={`rounded-lg py-2 text-sm font-medium transition-colors ${
              kind === val
                ? "bg-[var(--surface)] text-[var(--text-primary)] shadow-xs"
                : "text-[var(--text-secondary)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Big auto-focused amount */}
      <div className="flex items-end gap-2 border-b border-[var(--border)] pb-3">
        <select
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-sm font-medium text-[var(--text-primary)]"
        >
          {["TWD", "USD", "JPY", "GBP", "EUR", "HKD", "CNY", "KRW", "THB", "PHP", "AUD"].map(
            (c) => (
              <option key={c} value={c}>
                {c}
              </option>
            )
          )}
        </select>
        <input
          ref={amountRef}
          type="number"
          step="any"
          inputMode="decimal"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="tabular-nums w-full bg-transparent text-right text-3xl font-semibold text-[var(--text-primary)] outline-none placeholder:text-[var(--text-secondary)]/40"
        />
      </div>

      {currency !== "TWD" && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-xs">
          <span className="text-[var(--text-secondary)]">
            鎖定台幣金額 (NT$)
          </span>
          <input
            type="number"
            inputMode="numeric"
            value={baseAmountTwd}
            onChange={(e) => setBaseAmountTwd(e.target.value)}
            placeholder="輸入實際請款台幣"
            className="tabular-nums w-36 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-right font-medium text-[var(--text-primary)]"
          />
        </div>
      )}

      {/* Accounts */}
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          <span>
            {kind === "EXPENSE"
              ? "付款帳戶"
              : kind === "INCOME"
                ? "收入類別"
                : "轉出帳戶"}
          </span>
          <select
            value={fromAccountId}
            onChange={(e) => setFromAccountId(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
          >
            {fromOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          <span>
            {kind === "EXPENSE"
              ? "費用科目"
              : kind === "INCOME"
                ? "收款帳戶"
                : "轉入帳戶"}
          </span>
          <select
            value={toAccountId}
            onChange={(e) => setToAccountId(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2.5 text-sm text-[var(--text-primary)]"
          >
            {toOptions.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Description & Date */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          <span>內容／商家</span>
          <input
            type="text"
            placeholder="例如：午餐、全聯、高鐵"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
          <span>時間</span>
          <input
            type="datetime-local"
            value={postedAt}
            onChange={(e) => setPostedAt(e.target.value)}
            className="tabular-nums rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
        <span>備註（選填）</span>
        <input
          type="text"
          placeholder="補充說明..."
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)]"
        />
      </label>

      {/* AR Split Toggle */}
      {kind === "EXPENSE" && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          <label className="flex cursor-pointer items-center justify-between text-sm font-medium text-[var(--text-primary)]">
            <span>轉為代墊款 (AR) 拆帳</span>
            <input
              type="checkbox"
              checked={enableAr}
              onChange={(e) => setEnableAr(e.target.checked)}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          {enableAr && (
            <div className="mt-3 flex flex-col gap-2">
              {arSplits.map((split, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="對象（如：力萱）"
                    value={split.counterpartyName}
                    onChange={(e) => {
                      const next = [...arSplits];
                      next[idx] = { ...split, counterpartyName: e.target.value };
                      setArSplits(next);
                    }}
                    className="w-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-sm text-[var(--text-primary)]"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    placeholder="代墊 NT$"
                    value={split.amountTwd}
                    onChange={(e) => {
                      const next = [...arSplits];
                      next[idx] = { ...split, amountTwd: e.target.value };
                      setArSplits(next);
                    }}
                    className="tabular-nums w-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-right text-sm text-[var(--text-primary)]"
                  />
                  {arSplits.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setArSplits(arSplits.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}

              <div className="mt-1 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setArSplits([
                      ...arSplits,
                      { counterpartyName: "", amountTwd: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增分攤對象
                </button>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  個人負擔：NT$ {personalBurden.toLocaleString()}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {message && (
        <p className="rounded-xl bg-[var(--surface-subtle)] px-3 py-2 text-center text-xs font-medium text-[var(--text-primary)]">
          {message}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] py-3 text-sm font-semibold text-[var(--accent-foreground)] transition-opacity disabled:opacity-50"
      >
        <Check className="h-4 w-4" />
        {submitting ? "儲存中..." : "完成記帳"}
      </button>
    </form>
  );
}
