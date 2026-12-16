"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Delete,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { enqueueOfflineMutation } from "@/lib/offline/queue";
import { readClientCache, writeClientCache } from "@/lib/client-cache";

interface AccountOption {
  id: string;
  parentId: string | null;
  name: string;
  type: "ASSET" | "LIABILITY" | "INCOME" | "EXPENSE" | "EQUITY";
  subtype: string | null;
  currency: string;
  isArchived?: boolean;
}

interface ExchangeRateOption {
  currency: string;
  rateToTwd: number;
}

interface ArSplitDraft {
  counterpartyName: string;
  amountTwd: string;
}

type ActiveDock = "date" | "amount" | "fee" | "category" | "from" | "to" | "none";

const CURRENCY_PILLS = [
  "TWD",
  "USD",
  "JPY",
  "GBP",
  "EUR",
  "HKD",
  "CNY",
  "KRW",
  "THB",
  "PHP",
  "AUD",
] as const;

const SUBTYPE_LABELS: Record<string, string> = {
  CASH: "現金",
  CREDIT_CARD: "信用卡",
  BANK: "銀行帳戶",
  E_WALLET: "電子貨幣",
  INVESTMENT: "投資帳戶",
  LOAN: "貸款",
  TIME_DEPOSIT: "定期存款",
  RECEIVABLE: "應收代墊款",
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

function formatExprDisplay(raw: string): string {
  if (!raw) return "0";
  return raw.replace(/\d+(?:\.\d*)?/g, (numStr) => {
    const [intPart, decPart] = numStr.split(".");
    const formattedInt = intPart ? Number(intPart).toLocaleString("en-US") : "0";
    return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
  });
}

function formatDateDisplay(d: Date): string {
  const days = ["日", "一", "二", "三", "四", "五", "六"];
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${y}/${m}/${day}（${days[d.getDay()]}）${hh}:${mm}`;
}

function evaluateCalcExpression(expr: string): string {
  const cleaned = expr.replace(/×/g, "*").replace(/÷/g, "/").trim();
  if (!cleaned) return "0";
  if (!/^[\d.+\-*/\s]+$/.test(cleaned)) return expr;
  try {
    // Tokenize numbers and + - * / safely without eval
    const tokens = cleaned.match(/(\d+(?:\.\d+)?|[+\-*/])/g);
    if (!tokens || tokens.length === 0) return "0";
    // First pass: * and /
    const stack: Array<number | string> = [];
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i]!;
      if (t === "*" || t === "/") {
        const prev = Number(stack.pop() ?? 0);
        const next = Number(tokens[i + 1] ?? 0);
        if (t === "/" && next === 0) return "0";
        stack.push(t === "*" ? prev * next : prev / next);
        i += 2;
      } else if (t === "+" || t === "-") {
        stack.push(t);
        i += 1;
      } else {
        stack.push(Number(t));
        i += 1;
      }
    }
    let result = Number(stack[0] ?? 0);
    for (let j = 1; j < stack.length; j += 2) {
      const op = stack[j];
      const val = Number(stack[j + 1] ?? 0);
      if (op === "+") result += val;
      else if (op === "-") result -= val;
    }
    if (!Number.isFinite(result)) return "0";
    return String(Math.round(result * 100) / 100);
  } catch {
    return expr;
  }
}

export interface InitialTransactionDTO {
  id: string;
  postedAt: string;
  description: string;
  memo: string | null;
  entries: Array<{
    accountId: string;
    accountType: string;
    baseAmountMinor: number;
  }>;
}

export function QuickEntryForm({
  onSuccess,
  editTransactionId,
  initialAccounts,
  initialRates,
  initialTransaction,
}: {
  onSuccess?: () => void;
  editTransactionId?: string;
  initialAccounts?: AccountOption[];
  initialRates?: ExchangeRateOption[];
  initialTransaction?: InitialTransactionDTO;
}) {
  const router = useRouter();
  const isEditing = Boolean(editTransactionId);

  const initialKind: "EXPENSE" | "INCOME" | "TRANSFER" = (() => {
    if (!initialTransaction) return "EXPENSE";
    if (initialTransaction.entries.some((e) => e.accountType === "EXPENSE"))
      return "EXPENSE";
    if (initialTransaction.entries.some((e) => e.accountType === "INCOME"))
      return "INCOME";
    return "TRANSFER";
  })();

  const initialDebitLeg = initialTransaction?.entries.find(
    (e) => e.baseAmountMinor > 0
  );
  const initialCreditLeg = initialTransaction?.entries.find(
    (e) => e.baseAmountMinor < 0
  );

  const [kind, setKind] = React.useState<"EXPENSE" | "INCOME" | "TRANSFER">(
    initialKind
  );
  const [activeDock, setActiveDock] = React.useState<ActiveDock>(
    initialTransaction ? "none" : "amount"
  );

  const [selectedDate, setSelectedDate] = React.useState<Date>(() =>
    initialTransaction ? new Date(initialTransaction.postedAt) : new Date()
  );
  const [calYear, setCalYear] = React.useState(() =>
    (initialTransaction ? new Date(initialTransaction.postedAt) : new Date()).getFullYear()
  );
  const [calMonth, setCalMonth] = React.useState(() =>
    (initialTransaction ? new Date(initialTransaction.postedAt) : new Date()).getMonth()
  );

  const [expr, setExpr] = React.useState(() =>
    initialDebitLeg ? String(initialDebitLeg.baseAmountMinor) : ""
  );
  const [currency, setCurrency] = React.useState("TWD");
  const [baseAmountTwd, setBaseAmountTwd] = React.useState("");

  const [fromAccountId, setFromAccountId] = React.useState(() =>
    initialCreditLeg ? initialCreditLeg.accountId : ""
  );
  const [toAccountId, setToAccountId] = React.useState(() =>
    initialDebitLeg ? initialDebitLeg.accountId : ""
  );
  const [expandedCatParentId, setExpandedCatParentId] = React.useState<
    string | null
  >(null);
  const [groupAccounts, setGroupAccounts] = React.useState(false);
  const [expandedSubtype, setExpandedSubtype] = React.useState<string | null>(
    "CASH"
  );

  const [description, setDescription] = React.useState(
    () => initialTransaction?.description ?? ""
  );
  const [memo, setMemo] = React.useState(
    () => initialTransaction?.memo ?? ""
  );
  const [enableFee, setEnableFee] = React.useState(false);
  const [feeAmount, setFeeAmount] = React.useState("15");
  const [feeExpenseId, setFeeExpenseId] = React.useState(() => {
    const list = initialAccounts ?? [];
    const found =
      list.find((a) => a.type === "EXPENSE" && a.name.includes("手續費")) ??
      list.find((a) => a.type === "EXPENSE" && a.name === "其他") ??
      list.find((a) => a.type === "EXPENSE");
    return found?.id ?? "";
  });
  const [enableAr, setEnableAr] = React.useState(false);
  const [arDirection, setArDirection] = React.useState<"RECEIVABLE" | "PAYABLE">(
    "RECEIVABLE"
  );
  const [apCounterparty, setApCounterparty] = React.useState("");
  const [arSplits, setArSplits] = React.useState<ArSplitDraft[]>([
    { counterpartyName: "", amountTwd: "" },
  ]);

  const [accounts, setAccounts] = React.useState<AccountOption[]>(
    () => initialAccounts ?? []
  );
  const [rates, setRates] = React.useState<ExchangeRateOption[]>(
    () => initialRates ?? []
  );
  const [submitting, setSubmitting] = React.useState(false);
  const [showCopyMenu, setShowCopyMenu] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const prefilledTransferRef = React.useRef(false);
  const copiedTxRef = React.useRef(false);
  const replaceExprOnNextDigitRef = React.useRef(false);
  const hydratedTxRef = React.useRef(Boolean(initialTransaction));
  const touchStartX = React.useRef<number | null>(null);
  const touchStartY = React.useRef<number | null>(null);

  const applyTransactionData = React.useCallback(
    (tx: {
      postedAt: string;
      description: string;
      memo: string | null;
      entries: Array<{
        accountId: string;
        accountType: string;
        baseAmountMinor: number;
      }>;
    }) => {
      const d = new Date(tx.postedAt);
      setSelectedDate(d);
      setCalYear(d.getFullYear());
      setCalMonth(d.getMonth());
      setDescription(tx.description);
      setMemo(tx.memo ?? "");

      const debitLeg = tx.entries.find((e) => e.baseAmountMinor > 0);
      const creditLeg = tx.entries.find((e) => e.baseAmountMinor < 0);
      if (debitLeg) setExpr(String(debitLeg.baseAmountMinor));

      const hasExp = tx.entries.some((e) => e.accountType === "EXPENSE");
      const hasInc = tx.entries.some((e) => e.accountType === "INCOME");
      if (hasExp) {
        setKind("EXPENSE");
        if (creditLeg) setFromAccountId(creditLeg.accountId);
        if (debitLeg) setToAccountId(debitLeg.accountId);
      } else if (hasInc) {
        setKind("INCOME");
        if (creditLeg) setFromAccountId(creditLeg.accountId);
        if (debitLeg) setToAccountId(debitLeg.accountId);
      } else {
        setKind("TRANSFER");
        if (creditLeg) setFromAccountId(creditLeg.accountId);
        if (debitLeg) setToAccountId(debitLeg.accountId);
      }
      setActiveDock("none");
      hydratedTxRef.current = true;
    },
    []
  );

  React.useLayoutEffect(() => {
    if (!initialAccounts) {
      const cachedAccs = readClientCache<AccountOption[]>("all_accounts");
      if (cachedAccs && cachedAccs.length > 0) {
        setAccounts(cachedAccs);
        const activeList = cachedAccs.filter((a) => !a.isArchived);
        setFeeExpenseId((prev) => {
          if (prev) return prev;
          const found =
            activeList.find((a) => a.type === "EXPENSE" && a.name.includes("手續費")) ??
            activeList.find((a) => a.type === "EXPENSE" && a.name === "其他") ??
            activeList.find((a) => a.type === "EXPENSE");
          return found?.id ?? "";
        });
      }
    }
    if (!initialRates) {
      const cachedRates = readClientCache<ExchangeRateOption[]>("exchange_rates");
      if (cachedRates && cachedRates.length > 0) {
        setRates(cachedRates);
      }
    }
    const targetTxId =
      editTransactionId ??
      (typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("copyFrom") ?? undefined
        : undefined);
    const copyDateMode =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("dateMode")
        : null;

    if (targetTxId && !hydratedTxRef.current && typeof window !== "undefined") {
      try {
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (!k) continue;
          if (
            k.startsWith("moneylog_swr_v1:ledger:") ||
            k.startsWith("moneylog_swr_v1:account_tx:")
          ) {
            const raw = window.localStorage.getItem(k);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            const items = Array.isArray(parsed) ? parsed : parsed?.items;
            const found = Array.isArray(items)
              ? items.find((it: { id?: string }) => it.id === targetTxId)
              : null;
            if (found) {
              if (!editTransactionId) copiedTxRef.current = true;
              applyTransactionData(found);
              if (!editTransactionId && copyDateMode === "now") {
                const now = new Date();
                setSelectedDate(now);
                setCalYear(now.getFullYear());
                setCalMonth(now.getMonth());
              }
              if (!editTransactionId) {
                replaceExprOnNextDigitRef.current = true;
                setActiveDock("amount");
              }
              break;
            }
          }
        }
      } catch {
        // Ignore storage errors
      }
    }
    if (!editTransactionId && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const paramKind = params.get("kind");
      const paramFrom = params.get("from");
      const paramTo = params.get("to");
      const paramDesc = params.get("desc");
      if (paramKind === "TRANSFER") {
        setKind("TRANSFER");
        if (paramFrom) setFromAccountId(paramFrom);
        if (paramTo) setToAccountId(paramTo);
        if (paramDesc) setDescription(paramDesc);
        prefilledTransferRef.current = true;
      }
    }
  }, [editTransactionId, initialAccounts, initialRates, applyTransactionData]);

  React.useEffect(() => {
    const copyFrom =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("copyFrom")
        : null;
    const copyDateMode =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("dateMode")
        : null;
    const targetTxId = editTransactionId ?? copyFrom;
    const needRates = !initialRates;
    const needTx = Boolean(targetTxId && !initialTransaction && !hydratedTxRef.current);

    Promise.all([
      fetch("/api/v1/accounts", { cache: "no-store" }).then((r) => r.json()),
      needRates ? fetch("/api/v1/exchange-rates").then((r) => r.json()) : Promise.resolve(null),
      needTx
        ? fetch(`/api/v1/transactions/${targetTxId}`).then((r) => r.json())
        : Promise.resolve(null),
    ])
      .then(([accData, rateData, txData]) => {
        const rawAccounts = (accData.accounts ?? []) as AccountOption[];
        if (rawAccounts.length > 0) {
          writeClientCache("all_accounts", rawAccounts);
        }
        setAccounts(rawAccounts);
        const list = rawAccounts.filter((a) => !a.isArchived);
        setFeeExpenseId((prev) => {
          if (prev) return prev;
          const found =
            list.find((a) => a.type === "EXPENSE" && a.name.includes("手續費")) ??
            list.find((a) => a.type === "EXPENSE" && a.name === "其他") ??
            list.find((a) => a.type === "EXPENSE");
          return found?.id ?? "";
        });
        if (rateData) {
          const nextRates = (rateData.rates ?? []) as ExchangeRateOption[];
          setRates(nextRates);
          if (nextRates.length > 0) {
            writeClientCache("exchange_rates", nextRates);
          }
        }

        if (txData?.transaction && !hydratedTxRef.current) {
          if (!editTransactionId) copiedTxRef.current = true;
          applyTransactionData(txData.transaction);
          if (!editTransactionId && copyDateMode === "now") {
            const now = new Date();
            setSelectedDate(now);
            setCalYear(now.getFullYear());
            setCalMonth(now.getMonth());
          }
          if (!editTransactionId) setActiveDock("amount");
          return;
        }
        if (hydratedTxRef.current) return;

        const params =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search)
            : null;
        const paramKind = params?.get("kind");
        const paramFrom = params?.get("from");
        const paramTo = params?.get("to");
        const paramDesc = params?.get("desc");

        if (paramKind === "TRANSFER") {
          setKind("TRANSFER");
          if (paramFrom) setFromAccountId(paramFrom);
          if (paramTo) setToAccountId(paramTo);
          if (paramDesc) setDescription(paramDesc);
          prefilledTransferRef.current = true;
          return;
        }

        const exp = list.find((a) => a.type === "EXPENSE");
        const defaultFeeExp =
          list.find((a) => a.type === "EXPENSE" && a.name.includes("手續費")) ??
          list.find((a) => a.type === "EXPENSE" && a.name === "其他") ??
          exp;
        if (defaultFeeExp) setFeeExpenseId(defaultFeeExp.id);
      })
      .catch(() => {});
  }, [editTransactionId, initialAccounts, initialTransaction]);

  React.useEffect(() => {
    if (isEditing) return;
    if (copiedTxRef.current) {
      copiedTxRef.current = false;
      return;
    }
    if (kind === "TRANSFER" && prefilledTransferRef.current) {
      prefilledTransferRef.current = false;
    } else {
      setFromAccountId("");
      setToAccountId("");
    }
    if (kind === "TRANSFER") {
      setEnableAr(false);
    }
    setExpandedCatParentId(null);
  }, [kind, isEditing]);

  const numericAmount = Number(evaluateCalcExpression(expr) || "0");

  React.useEffect(() => {
    if (currency === "TWD") {
      setBaseAmountTwd("");
      return;
    }
    const rate = rates.find((r) => r.currency === currency)?.rateToTwd;
    if (Number.isFinite(numericAmount) && numericAmount > 0 && rate) {
      setBaseAmountTwd(String(Math.round(numericAmount * rate)));
    }
  }, [numericAmount, currency, rates]);

  const allAssetLiabAccounts = accounts
    .filter((a) => a.type === "ASSET" || a.type === "LIABILITY")
    .sort((a, b) => {
      const sa = SUBTYPE_ORDER[a.subtype ?? (a.type === "LIABILITY" ? "CREDIT_CARD" : "BANK")] ?? 99;
      const sb = SUBTYPE_ORDER[b.subtype ?? (b.type === "LIABILITY" ? "CREDIT_CARD" : "BANK")] ?? 99;
      return sa - sb;
    });
  const assetLiabAccounts = allAssetLiabAccounts.filter((a) => !a.isArchived);
  const categoryType = kind === "INCOME" ? "INCOME" : "EXPENSE";
  const categoryAccounts = accounts.filter(
    (a) => a.type === categoryType && !a.isArchived
  );
  const parentCategories = categoryAccounts.filter((a) => !a.parentId);

  const selectedCatId = kind === "INCOME" ? fromAccountId : toAccountId;
  const selectedAssetId = kind === "INCOME" ? toAccountId : fromAccountId;

  const getAccountLabel = (id: string) => {
    const acc = accounts.find((a) => a.id === id);
    if (!acc) return "請選擇";
    if (acc.parentId) {
      const p = accounts.find((a) => a.id === acc.parentId);
      return p ? `${p.name}/${acc.name}` : acc.name;
    }
    return acc.name;
  };

  const totalTwdNum =
    currency === "TWD" ? numericAmount : Number(baseAmountTwd || 0);
  const arTotalNum = enableAr
    ? arSplits.reduce((s, x) => s + (Number(x.amountTwd) || 0), 0)
    : 0;
  const personalBurden = Math.max(0, totalTwdNum - arTotalNum);

  function pressKey(key: string) {
    const isFee = activeDock === "fee";
    const setter = isFee ? setFeeAmount : setExpr;
    if (!isFee && replaceExprOnNextDigitRef.current) {
      replaceExprOnNextDigitRef.current = false;
      const isControlOrOp =
        key === "DEL" || key === "=" || key === "DONE" || /^[+\-×÷*/]$/.test(key);
      if (!isControlOrOp) {
        if (key === ".") setExpr("0.");
        else if (key === "00" || key === "000") setExpr("0");
        else setExpr(key);
        return;
      }
    }
    if (key === "DEL") {
      setter((prev) => prev.slice(0, -1));
    } else if (key === "=") {
      setter((prev) => evaluateCalcExpression(prev));
    } else if (key === "DONE") {
      setter((prev) => evaluateCalcExpression(prev));
      setActiveDock(kind === "TRANSFER" ? "from" : "category");
    } else {
      const isOp = /^[+\-×÷*/]$/.test(key);
      setter((prev) => {
        if (isOp) {
          if (!prev) return "";
          if (/[+\-×÷*/]$/.test(prev)) return prev.slice(0, -1) + key;
          return prev + key;
        }
        return prev === "0" ? key : prev + key;
      });
    }
  }

  async function saveTransaction(stayOnPage: boolean) {
    const evaluated = Number(evaluateCalcExpression(expr));
    if (!Number.isFinite(evaluated) || evaluated <= 0) {
      setMessage("請輸入大於 0 的金額");
      setActiveDock("amount");
      return;
    }
    if (!fromAccountId || !toAccountId) {
      setMessage("請選擇帳戶與類別");
      if (kind === "TRANSFER") {
        setActiveDock(!fromAccountId ? "from" : "to");
      } else if (!selectedCatId) {
        setActiveDock("category");
      } else {
        setActiveDock(kind === "INCOME" ? "to" : "from");
      }
      return;
    }

    const payload = {
      kind,
      postedAt: selectedDate.toISOString(),
      description:
        description.trim() ||
        (kind === "TRANSFER"
          ? `${getAccountLabel(fromAccountId)} → ${getAccountLabel(toAccountId)}`
          : getAccountLabel(kind === "INCOME" ? fromAccountId : toAccountId)),
      memo: memo.trim() || undefined,
      amount:
        currency === "TWD" || ["JPY", "KRW"].includes(currency)
          ? Math.round(evaluated)
          : Math.round(evaluated * 100),
      currency,
      baseAmountTwd:
        currency === "TWD" ? undefined : Math.round(Number(baseAmountTwd || evaluated)),
      fromAccountId,
      toAccountId,
      transferFee:
        kind === "TRANSFER" && enableFee && Number(feeAmount) > 0
          ? {
              amount: Math.round(Number(feeAmount)),
              expenseAccountId: feeExpenseId || undefined,
            }
          : undefined,
      arSplits:
        kind === "EXPENSE" && enableAr && arDirection === "RECEIVABLE"
          ? arSplits
              .filter((s) => s.counterpartyName.trim() && Number(s.amountTwd) > 0)
              .map((s) => ({
                counterpartyName: s.counterpartyName.trim(),
                amountTwd: Math.round(Number(s.amountTwd)),
              }))
          : undefined,
      apPayable:
        kind === "EXPENSE" &&
        enableAr &&
        arDirection === "PAYABLE" &&
        apCounterparty.trim()
          ? { counterpartyName: apCounterparty.trim() }
          : undefined,
    };

    setSubmitting(true);
    setMessage(null);

    try {
      const monthKey = payload.postedAt.slice(0, 7);
      const baseAmt =
        currency === "TWD"
          ? Math.round(evaluated)
          : Math.round(Number(baseAmountTwd || evaluated));

      if (isEditing && editTransactionId) {
        const debitAccId = toAccountId;
        const creditAccId = fromAccountId;
        const cached = readClientCache<{
          items: Array<{
            id: string;
            postedAt: string;
            description: string;
            memo: string | null;
            status: string;
            source: string;
            entries: Array<{
              id: string;
              accountId: string;
              accountName: string;
              accountType: string;
              amount: number;
              currency: string;
              baseAmountMinor: number;
            }>;
          }>;
          needsReviewCount: number;
        }>(`ledger:${monthKey}`);
        if (cached) {
          const debitAcc = accounts.find((a) => a.id === debitAccId);
          const creditAcc = accounts.find((a) => a.id === creditAccId);
          const updatedItem = {
            id: editTransactionId,
            postedAt: payload.postedAt,
            description: payload.description,
            memo: payload.memo ?? null,
            status: "POSTED",
            source: "MANUAL",
            entries: [
              {
                id: "opt-d",
                accountId: debitAccId,
                accountName: debitAcc?.name ?? "",
                accountType: debitAcc?.type ?? "EXPENSE",
                amount: baseAmt,
                currency,
                baseAmountMinor: baseAmt,
              },
              {
                id: "opt-c",
                accountId: creditAccId,
                accountName: creditAcc?.name ?? "",
                accountType: creditAcc?.type ?? "ASSET",
                amount: -baseAmt,
                currency,
                baseAmountMinor: -baseAmt,
              },
            ],
          };
          writeClientCache(`ledger:${monthKey}`, {
            ...cached,
            items: cached.items.map((it) =>
              it.id === editTransactionId ? updatedItem : it
            ),
          });
        }

        void fetch(`/api/v1/transactions/${editTransactionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            postedAt: selectedDate.toISOString(),
            description: payload.description,
            memo: payload.memo ?? null,
            amountTwd: baseAmt,
            debitAccountId: debitAccId,
            creditAccountId: creditAccId,
          }),
        })
          .then(() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("moneylog-tx-synced"));
            }
          })
          .catch(() => {});

        router.push("/");
        return;
      }

      const tempId =
        "opt-" +
        (typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now()));

      const legPlusId = toAccountId;
      const legMinusId = fromAccountId;
      const plusAcc = accounts.find((a) => a.id === legPlusId);
      const minusAcc = accounts.find((a) => a.id === legMinusId);
      const newItem = {
        id: tempId,
        postedAt: payload.postedAt,
        description: payload.description,
        memo: payload.memo ?? null,
        status: "POSTED",
        source: "MANUAL",
        entries: [
          {
            id: "opt-p",
            accountId: legPlusId,
            accountName: plusAcc?.name ?? "",
            accountType: plusAcc?.type ?? "EXPENSE",
            amount: baseAmt,
            currency,
            baseAmountMinor: baseAmt,
          },
          {
            id: "opt-m",
            accountId: legMinusId,
            accountName: minusAcc?.name ?? "",
            accountType: minusAcc?.type ?? "ASSET",
            amount: -baseAmt,
            currency,
            baseAmountMinor: -baseAmt,
          },
        ],
      };

      const cached = readClientCache<{
        items: Array<typeof newItem>;
        needsReviewCount: number;
      }>(`ledger:${monthKey}`);
      const existingItems = cached?.items ?? [];
      const merged = [newItem, ...existingItems].sort((a, b) =>
        b.postedAt.localeCompare(a.postedAt)
      );
      writeClientCache(`ledger:${monthKey}`, {
        items: merged,
        needsReviewCount: cached?.needsReviewCount ?? 0,
      });

      const cachedAccs = readClientCache<
        Array<AccountOption & { balanceTwd?: number }>
      >("accounts");
      if (cachedAccs) {
        writeClientCache(
          "accounts",
          cachedAccs.map((a) => {
            if (typeof a.balanceTwd !== "number") return a;
            if (a.id === legPlusId) return { ...a, balanceTwd: a.balanceTwd + baseAmt };
            if (a.id === legMinusId) return { ...a, balanceTwd: a.balanceTwd - baseAmt };
            return a;
          })
        );
      }

      if (!navigator.onLine) {
        await enqueueOfflineMutation("/api/v1/transactions", payload);
      } else {
        void fetch("/api/v1/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify(payload),
        })
          .then(async (res) => {
            if (!res.ok) throw new Error("Sync failed");
            const data = await res.json();
            if (data.id) {
              const latest = readClientCache<{
                items: Array<typeof newItem>;
                needsReviewCount: number;
              }>(`ledger:${monthKey}`);
              if (latest) {
                writeClientCache(`ledger:${monthKey}`, {
                  ...latest,
                  items: latest.items.map((it) =>
                    it.id === tempId ? { ...it, id: String(data.id) } : it
                  ),
                });
              }
            }
          })
          .catch(async () => {
            await enqueueOfflineMutation("/api/v1/transactions", payload);
          })
          .finally(() => {
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("moneylog-tx-synced"));
            }
          });
      }

      if (stayOnPage) {
        setExpr("");
        setDescription("");
        setMemo("");
        setEnableAr(false);
        setActiveDock("amount");
        setMessage("已儲存，請繼續下一筆");
      } else {
        onSuccess?.();
        router.push("/");
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSubmitting(false);
    }
  }

  // Mini Calendar helpers
  const firstDayOfMonth = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const calCells: Array<number | null> = [
    ...Array(firstDayOfMonth).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  // Account grouping (includes hidden/archived accounts dimmed, matching Money Manager)
  const groupedAccounts = new Map<string, AccountOption[]>();
  for (const a of allAssetLiabAccounts) {
    const k = a.subtype ?? (a.type === "LIABILITY" ? "CREDIT_CARD" : "BANK");
    const list = groupedAccounts.get(k) ?? [];
    list.push(a);
    groupedAccounts.set(k, list);
  }

  return (
    <div
      className="flex flex-col gap-2"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
        touchStartY.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || touchStartY.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
        const dy = (e.changedTouches[0]?.clientY ?? touchStartY.current) - touchStartY.current;
        touchStartX.current = null;
        touchStartY.current = null;
        if (dx > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          router.back();
        }
      }}
    >
      {/* Kind tabs */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["INCOME", "收入"],
            ["EXPENSE", "支出"],
            ["TRANSFER", "轉帳"],
          ] as const
        ).map(([val, label]) => {
          const active = kind === val;
          return (
            <button
              key={val}
              type="button"
              onClick={() => {
                setKind(val);
                if (Number(evaluateCalcExpression(expr)) > 0) {
                  setActiveDock(val === "TRANSFER" ? "from" : "category");
                }
              }}
              className={`rounded-lg border py-2 text-sm font-semibold transition-all duration-75 active:scale-[0.97] active:bg-[var(--surface-subtle)] ${
                active
                  ? val === "EXPENSE"
                    ? "border-[var(--status-alert)] text-[var(--status-alert)]"
                    : val === "INCOME"
                      ? "border-[var(--status-success)] text-[var(--status-success)]"
                      : "border-[var(--text-primary)] text-[var(--text-primary)]"
                  : "border-[var(--border)] text-[var(--text-secondary)]"
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Money Manager Underline Form Rows */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1">
        {/* Date */}
        <button
          type="button"
          onClick={() => setActiveDock("date")}
          className={`flex w-full items-center border-b py-2 text-left text-sm transition-colors active:bg-[var(--surface-subtle)] ${
            activeDock === "date"
              ? "border-[var(--accent)]"
              : "border-[var(--border)]"
          }`}
        >
          <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
            日
          </span>
          <span className="tabular-nums text-sm font-medium">
            {formatDateDisplay(selectedDate)}
          </span>
        </button>

        {/* Amount */}
        <div
          className={`flex w-full items-center justify-between border-b py-2 text-sm ${
            activeDock === "amount"
              ? "border-[var(--accent)]"
              : "border-[var(--border)]"
          }`}
        >
          <button
            type="button"
            onClick={() => {
              replaceExprOnNextDigitRef.current = Boolean(expr);
              setActiveDock("amount");
            }}
            className="flex flex-1 items-center text-left transition-colors active:bg-[var(--surface-subtle)]"
          >
            <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
              金額
            </span>
            <div className="flex flex-1 items-baseline justify-between gap-2 pr-2">
              <span className="tabular-nums text-sm font-semibold">
                $ {formatExprDisplay(expr)}
              </span>
              <span className="text-xs text-[var(--text-secondary)]">
                {currency}
              </span>
            </div>
          </button>
          {kind === "TRANSFER" && !enableFee && (
            <button
              type="button"
              onClick={() => {
                setEnableFee(true);
                setFeeAmount("");
                setActiveDock("fee");
              }}
              className="shrink-0 rounded-md border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              手續費
            </button>
          )}
        </div>

        {kind === "TRANSFER" && enableFee && (
          <div
            className={`flex flex-col gap-2 border-b py-2 text-sm ${
              activeDock === "fee"
                ? "border-[var(--accent)]"
                : "border-[var(--border)]"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActiveDock("fee")}
                className="flex flex-1 items-center text-left"
              >
                <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
                  手續費
                </span>
                <span className="tabular-nums font-semibold">
                  {feeAmount || "0"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEnableFee(false);
                  setFeeAmount("");
                  if (activeDock === "fee") setActiveDock("amount");
                }}
                aria-label="取消手續費"
                className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5 pl-14">
              {accounts
                .filter((a) => a.type === "EXPENSE" && !a.parentId)
                .map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setFeeExpenseId(a.id)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] ${
                      feeExpenseId === a.id
                        ? "border-[var(--accent)] font-semibold text-[var(--accent)]"
                        : "border-[var(--border)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {a.name}
                  </button>
                ))}
            </div>
          </div>
        )}

        {currency !== "TWD" && (
          <div className="flex items-center justify-between border-b border-[var(--border)] py-2 text-xs">
            <span className="text-[var(--text-secondary)]">
              鎖定台幣 (NT$)
            </span>
            <input
              type="number"
              inputMode="numeric"
              value={baseAmountTwd}
              onFocus={() => setActiveDock("none")}
              onChange={(e) => setBaseAmountTwd(e.target.value)}
              className="tabular-nums w-28 rounded border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1 text-right font-medium"
            />
          </div>
        )}

        {kind === "TRANSFER" ? (
          <div className="relative border-b border-[var(--border)]">
            <button
              type="button"
              onClick={() => setActiveDock("from")}
              className={`flex w-full items-center border-b py-2 text-left text-sm transition-colors active:bg-[var(--surface-subtle)] ${
                activeDock === "from"
                  ? "border-[var(--accent)]"
                  : "border-[var(--border)]"
              }`}
            >
              <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
                由
              </span>
              <span
                className={`text-sm font-medium ${
                  fromAccountId ? "" : "text-[var(--text-secondary)]"
                }`}
              >
                {getAccountLabel(fromAccountId)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveDock("to")}
              className={`flex w-full items-center py-2 text-left text-sm transition-colors active:bg-[var(--surface-subtle)] ${
                activeDock === "to" ? "text-[var(--accent)]" : ""
              }`}
            >
              <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
                至
              </span>
              <span
                className={`text-sm font-medium ${
                  toAccountId ? "" : "text-[var(--text-secondary)]"
                }`}
              >
                {getAccountLabel(toAccountId)}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                const tmp = fromAccountId;
                setFromAccountId(toAccountId);
                setToAccountId(tmp);
              }}
              aria-label="互換帳戶"
              className="absolute right-1 top-1/2 -translate-y-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-1 text-[var(--text-secondary)]"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <>
            {/* Category */}
            <button
              type="button"
              onClick={() => setActiveDock("category")}
              className={`flex w-full items-center border-b py-2 text-left text-sm transition-colors active:bg-[var(--surface-subtle)] ${
                activeDock === "category"
                  ? "border-[var(--accent)]"
                  : "border-[var(--border)]"
              }`}
            >
              <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
                類別
              </span>
              <span
                className={`text-sm font-medium ${
                  selectedCatId ? "" : "text-[var(--text-secondary)]"
                }`}
              >
                {getAccountLabel(selectedCatId)}
              </span>
            </button>

            {/* Asset */}
            <button
              type="button"
              onClick={() =>
                setActiveDock(kind === "INCOME" ? "to" : "from")
              }
              className={`flex w-full items-center border-b py-2 text-left text-sm transition-colors active:bg-[var(--surface-subtle)] ${
                activeDock === "from" || activeDock === "to"
                  ? "border-[var(--accent)]"
                  : "border-[var(--border)]"
              }`}
            >
              <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
                資產
              </span>
              <span
                className={`text-sm font-medium ${
                  selectedAssetId ? "" : "text-[var(--text-secondary)]"
                }`}
              >
                {getAccountLabel(selectedAssetId)}
              </span>
            </button>
          </>
        )}

        {/* Content & Memo */}
        <div className="flex items-center border-b border-[var(--border)] py-2">
          <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
            內容
          </span>
          <input
            type="text"
            placeholder="商家或消費內容..."
            value={description}
            onFocus={() => setActiveDock("none")}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full bg-transparent text-sm font-medium outline-none placeholder:font-normal placeholder:text-[var(--text-secondary)]/50"
          />
        </div>

        <div className="flex items-center py-2">
          <span className="w-14 shrink-0 text-xs text-[var(--text-secondary)]">
            備忘錄
          </span>
          <input
            type="text"
            placeholder="選填備註..."
            value={memo}
            onFocus={() => setActiveDock("none")}
            onChange={(e) => setMemo(e.target.value)}
            className="w-full bg-transparent text-sm font-medium outline-none placeholder:font-normal placeholder:text-[var(--text-secondary)]/50"
          />
        </div>
      </div>

      {/* AR Split Option */}
      {kind === "EXPENSE" && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5">
          <label className="flex cursor-pointer items-center justify-between text-xs font-medium">
            <span>轉為應收應付拆帳</span>
            <input
              type="checkbox"
              checked={enableAr}
              onChange={(e) => {
                setEnableAr(e.target.checked);
                if (e.target.checked) setActiveDock("none");
              }}
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          {enableAr && (
            <div className="mt-2.5 flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--surface-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setArDirection("RECEIVABLE")}
                  className={`rounded-md py-1 font-medium ${
                    arDirection === "RECEIVABLE"
                      ? "bg-[var(--surface)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  別人欠我（應收）
                </button>
                <button
                  type="button"
                  onClick={() => setArDirection("PAYABLE")}
                  className={`rounded-md py-1 font-medium ${
                    arDirection === "PAYABLE"
                      ? "bg-[var(--surface)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]"
                  }`}
                >
                  我欠別人（應付）
                </button>
              </div>

              {arDirection === "PAYABLE" ? (
                <input
                  type="text"
                  placeholder="誰先幫我墊錢？（如：Tony）"
                  value={apCounterparty}
                  onFocus={() => setActiveDock("none")}
                  onChange={(e) => setApCounterparty(e.target.value)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs"
                />
              ) : (
                <>
                  {arSplits.map((split, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="對象（如：力萱）"
                        value={split.counterpartyName}
                        onFocus={() => setActiveDock("none")}
                        onChange={(e) => {
                          const next = [...arSplits];
                          next[idx] = { ...split, counterpartyName: e.target.value };
                          setArSplits(next);
                        }}
                        className="w-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="number"
                        inputMode="numeric"
                        placeholder="代墊金額"
                        value={split.amountTwd}
                        onFocus={() => setActiveDock("none")}
                        onChange={(e) => {
                          const next = [...arSplits];
                          next[idx] = { ...split, amountTwd: e.target.value };
                          setArSplits(next);
                        }}
                        className="tabular-nums w-1/2 rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-right text-xs"
                      />
                      {arSplits.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setArSplits(arSplits.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-[var(--text-secondary)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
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
                      <Plus className="h-3 w-3" />
                      新增對象
                    </button>
                    <span className="tabular-nums">
                      個人負擔：{personalBurden.toLocaleString()}
                    </span>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {message && (
        <p className="rounded-lg bg-[var(--surface-subtle)] px-3 py-1.5 text-center text-xs font-medium text-[var(--text-primary)]">
          {message}
        </p>
      )}

      {/* Save & Copy / Delete / Cancel buttons */}
      <div className={isEditing && editTransactionId ? "grid grid-cols-4 gap-2" : "grid grid-cols-3 gap-2"}>
        <button
          type="button"
          disabled={submitting}
          onClick={() => saveTransaction(false)}
          className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] py-2.5 text-sm font-semibold text-[var(--accent-foreground)] transition-all duration-75 active:scale-[0.98] disabled:opacity-50"
        >
          <Check className="h-4 w-4" />
          {submitting ? "儲存中..." : "儲存"}
        </button>
        {isEditing && editTransactionId ? (
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setShowCopyMenu((v) => !v)}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-sm font-medium text-[var(--text-primary)] transition-all duration-75 active:scale-[0.98] disabled:opacity-50"
            >
              <Copy className="h-4 w-4" />
              複製
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                const monthKey = selectedDate.toISOString().slice(0, 7);
                const cached = readClientCache<{
                  items: Array<{ id: string }>;
                  needsReviewCount: number;
                }>(`ledger:${monthKey}`);
                if (cached) {
                  writeClientCache(`ledger:${monthKey}`, {
                    ...cached,
                    items: cached.items.filter((it) => it.id !== editTransactionId),
                  });
                }
                void fetch(`/api/v1/transactions/${editTransactionId}`, {
                  method: "DELETE",
                  keepalive: true,
                })
                  .then(() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new Event("moneylog-tx-synced"));
                    }
                  })
                  .catch(() => {});
                router.push("/");
              }}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-sm font-medium text-[var(--status-alert)] transition-all duration-75 active:scale-[0.98] disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              刪除
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={() => router.push("/")}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2.5 text-sm font-medium text-[var(--text-secondary)] transition-all duration-75 active:scale-[0.98] disabled:opacity-50"
          >
            取消
          </button>
        )}
      </div>

      {isEditing && editTransactionId && showCopyMenu && (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
          <button
            type="button"
            onClick={() => {
              setShowCopyMenu(false);
              router.push(`/quick?copyFrom=${encodeURIComponent(editTransactionId)}&dateMode=now`);
            }}
            className="rounded-lg bg-[var(--surface-subtle)] py-2 text-xs font-semibold text-[var(--text-primary)] active:bg-[var(--border)]/60"
          >
            複製為當下日期
          </button>
          <button
            type="button"
            onClick={() => {
              setShowCopyMenu(false);
              router.push(`/quick?copyFrom=${encodeURIComponent(editTransactionId)}&dateMode=source`);
            }}
            className="rounded-lg bg-[var(--surface-subtle)] py-2 text-xs font-semibold text-[var(--text-primary)] active:bg-[var(--border)]/60"
          >
            複製為來源日期
          </button>
        </div>
      )}

      {/* Bottom Contextual Picker Dock */}
      {activeDock !== "none" && (
        <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
          {/* Dock Header */}
          <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-medium">
            <span>
              {activeDock === "amount"
                ? "金額"
                : activeDock === "fee"
                  ? "手續費"
                  : activeDock === "date"
                  ? "選擇日期"
                  : activeDock === "category"
                    ? "類別"
                    : activeDock === "from"
                      ? kind === "TRANSFER"
                        ? "由（轉出）"
                        : "資產"
                      : kind === "TRANSFER"
                        ? "至（轉入）"
                        : "資產"}
            </span>
            <div className="flex items-center gap-2">
              {activeDock === "date" && (
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setSelectedDate(now);
                    setCalYear(now.getFullYear());
                    setCalMonth(now.getMonth());
                  }}
                  className="rounded px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)]"
                >
                  今日
                </button>
              )}
              {activeDock === "category" && (
                <Link
                  href="/settings/categories"
                  aria-label="編輯收支類別"
                  title="編輯收支類別"
                  className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Link>
              )}
              {(activeDock === "from" || activeDock === "to") && (
                <>
                  <Link
                    href="/accounts?edit=1&from=quick"
                    aria-label="編輯資產"
                    title="編輯資產"
                    className="rounded p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setGroupAccounts((v) => !v)}
                    title="切換平鋪／群組檢視"
                    className={`rounded p-1 ${
                      groupAccounts
                        ? "bg-[var(--accent)] text-white"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setActiveDock("none")}
                aria-label="收合面板"
                className="p-0.5 text-[var(--text-secondary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Dock 1: Calculator Keypad + Currency Pills */}
          {(activeDock === "amount" || activeDock === "fee") && (
            <div>
              <div className="flex overflow-x-auto border-b border-[var(--border)]">
                {CURRENCY_PILLS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCurrency(c)}
                    className={`shrink-0 px-3.5 py-1.5 text-xs font-medium ${
                      currency === c
                        ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-4 divide-x divide-y divide-[var(--border)] text-center text-lg font-medium">
                {[
                  "+",
                  "-",
                  "×",
                  "÷",
                  "7",
                  "8",
                  "9",
                  "=",
                  "4",
                  "5",
                  "6",
                  ".",
                  "1",
                  "2",
                  "3",
                  "DEL",
                  "00",
                  "0",
                  "000",
                  "DONE",
                ].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => pressKey(k)}
                    className={`flex h-11 items-center justify-center transition-all duration-75 active:scale-95 active:bg-[var(--border)]/60 ${
                      k === "DONE"
                        ? "bg-[var(--accent)] text-sm font-semibold text-[var(--accent-foreground)] active:opacity-80"
                        : ""
                    }`}
                  >
                    {k === "DEL" ? (
                      <Delete className="h-4.5 w-4.5" />
                    ) : k === "DONE" ? (
                      "確定"
                    ) : (
                      k
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Dock 2: Mini Calendar */}
          {activeDock === "date" && (
            <div className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (calMonth === 0) {
                      setCalYear((y) => y - 1);
                      setCalMonth(11);
                    } else {
                      setCalMonth((m) => m - 1);
                    }
                  }}
                  className="p-1"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="tabular-nums text-xs font-semibold">
                  {calYear} 年 {calMonth + 1} 月
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (calMonth === 11) {
                      setCalYear((y) => y + 1);
                      setCalMonth(0);
                    } else {
                      setCalMonth((m) => m + 1);
                    }
                  }}
                  className="p-1"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[var(--text-secondary)]">
                {["日", "一", "二", "三", "四", "五", "六"].map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
                {calCells.map((day, idx) => {
                  if (!day) return <div key={idx} />;
                  const isSelected =
                    selectedDate.getFullYear() === calYear &&
                    selectedDate.getMonth() === calMonth &&
                    selectedDate.getDate() === day;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const next = new Date(selectedDate);
                        next.setFullYear(calYear, calMonth, day);
                        setSelectedDate(next);
                      }}
                      className={`tabular-nums rounded-lg py-1.5 text-xs ${
                        isSelected
                          ? "bg-[var(--accent)] font-semibold text-[var(--accent-foreground)]"
                          : "hover:bg-[var(--surface-subtle)]"
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Dock 3: 3-column Category Grid with inline 2-level accordion */}
          {activeDock === "category" && (
            <div className="flex flex-col divide-y divide-[var(--border)]">
              {Array.from(
                { length: Math.ceil(parentCategories.length / 3) },
                (_, rowIdx) => {
                  const rowParents = parentCategories.slice(
                    rowIdx * 3,
                    rowIdx * 3 + 3
                  );
                  const rowHasExpanded = rowParents.some(
                    (p) => p.id === expandedCatParentId
                  );
                  return (
                    <div key={rowIdx} className="flex flex-col">
                      <div className="grid grid-cols-3 divide-x divide-[var(--border)]">
                        {rowParents.map((parent) => {
                          const children = categoryAccounts.filter(
                            (c) => c.parentId === parent.id
                          );
                          const isExpanded = expandedCatParentId === parent.id;
                          const isSelected = selectedCatId === parent.id;
                          return (
                            <button
                              key={parent.id}
                              type="button"
                              onClick={() => {
                                if (kind === "INCOME") setFromAccountId(parent.id);
                                else setToAccountId(parent.id);

                                if (children.length > 0) {
                                  setExpandedCatParentId(
                                    isExpanded ? null : parent.id
                                  );
                                } else {
                                  setActiveDock(kind === "INCOME" ? "to" : "from");
                                }
                              }}
                              className={`flex h-12 flex-col items-center justify-center px-1 text-xs transition-colors active:bg-[var(--border)]/60 ${
                                isSelected || isExpanded
                                  ? "font-semibold text-[var(--accent)]"
                                  : ""
                              }`}
                            >
                              <span className="truncate">{parent.name}</span>
                              {children.length > 0 &&
                                (isExpanded ? (
                                  <ChevronUp className="h-3 w-3" />
                                ) : (
                                  <ChevronDown className="h-3 w-3 text-[var(--text-secondary)]" />
                                ))}
                            </button>
                          );
                        })}
                      </div>

                      {rowHasExpanded && expandedCatParentId && (
                        <div className="border-t border-[var(--border)] bg-[var(--surface-subtle)]">
                          <div className="grid grid-cols-3 divide-x divide-y divide-[var(--border)]">
                            {categoryAccounts
                              .filter((c) => c.parentId === expandedCatParentId)
                              .map((sub) => (
                                <button
                                  key={sub.id}
                                  type="button"
                                  onClick={() => {
                                    if (kind === "INCOME") setFromAccountId(sub.id);
                                    else setToAccountId(sub.id);
                                    setActiveDock(kind === "INCOME" ? "to" : "from");
                                  }}
                                  className={`flex h-11 items-center justify-center px-1 text-xs transition-colors active:bg-[var(--border)]/60 ${
                                    selectedCatId === sub.id
                                      ? "font-semibold text-[var(--accent)]"
                                      : ""
                                  }`}
                                >
                                  <span className="truncate">{sub.name}</span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                }
              )}
            </div>
          )}

          {/* Dock 4: 3-column Account Grid (Flat or Grouped) */}
          {(activeDock === "from" || activeDock === "to") && (
            <div>
              {!groupAccounts ? (
                <div className="grid grid-cols-3 divide-x divide-y divide-[var(--border)]">
                  {assetLiabAccounts.map((acc) => {
                    const currentId =
                      activeDock === "from" ? fromAccountId : toAccountId;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          if (activeDock === "from") setFromAccountId(acc.id);
                          else setToAccountId(acc.id);
                          if (kind === "TRANSFER" && activeDock === "from") {
                            setActiveDock("to");
                          } else {
                            setActiveDock("none");
                          }
                        }}
                        className={`flex h-12 items-center justify-center px-1.5 text-xs transition-colors active:bg-[var(--border)]/60 ${
                          currentId === acc.id
                            ? "font-semibold text-[var(--accent)]"
                            : ""
                        }`}
                      >
                        <span className="truncate">{acc.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]">
                  {Array.from(
                    { length: Math.ceil(groupedAccounts.size / 3) },
                    (_, rowIdx) => {
                      const groupKeys = Array.from(groupedAccounts.keys());
                      const rowKeys = groupKeys.slice(rowIdx * 3, rowIdx * 3 + 3);
                      const rowHasExpanded =
                        expandedSubtype !== null && rowKeys.includes(expandedSubtype);
                      return (
                        <div key={rowIdx} className="flex flex-col">
                          <div className="grid grid-cols-3 divide-x divide-[var(--border)]">
                            {rowKeys.map((subKey) => {
                              const isExp = expandedSubtype === subKey;
                              return (
                                <button
                                  key={subKey}
                                  type="button"
                                  onClick={() =>
                                    setExpandedSubtype(isExp ? null : subKey)
                                  }
                                  className={`flex h-12 flex-col items-center justify-center px-1 text-xs transition-colors active:bg-[var(--border)]/60 ${
                                    isExp ? "font-semibold text-[var(--accent)]" : ""
                                  }`}
                                >
                                  <span className="truncate">
                                    {SUBTYPE_LABELS[subKey] ?? subKey}
                                  </span>
                                  {isExp ? (
                                    <ChevronUp className="h-3 w-3" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3 text-[var(--text-secondary)]" />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {rowHasExpanded &&
                            expandedSubtype &&
                            groupedAccounts.get(expandedSubtype) && (
                              <div className="grid grid-cols-3 divide-x divide-y divide-[var(--border)] border-t border-[var(--border)] bg-[var(--surface-subtle)]">
                                {groupedAccounts.get(expandedSubtype)!.map((acc) => {
                                  const currentId =
                                    activeDock === "from" ? fromAccountId : toAccountId;
                                  return (
                                    <button
                                      key={acc.id}
                                      type="button"
                                      onClick={() => {
                                        if (activeDock === "from")
                                          setFromAccountId(acc.id);
                                        else setToAccountId(acc.id);
                                        if (
                                          kind === "TRANSFER" &&
                                          activeDock === "from"
                                        ) {
                                          setActiveDock("to");
                                        } else {
                                          setActiveDock("none");
                                        }
                                      }}
                                      className={`flex h-11 items-center justify-center px-1.5 text-xs transition-colors active:bg-[var(--border)]/60 ${
                                        currentId === acc.id
                                          ? "font-semibold text-[var(--accent)]"
                                          : acc.isArchived
                                            ? "text-[var(--text-secondary)]/50"
                                            : ""
                                      }`}
                                    >
                                      <span className="truncate">{acc.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                        </div>
                      );
                    }
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
