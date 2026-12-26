"use client";

import * as React from "react";
import Link from "next/link";
import {
  Check,
  ChevronLeft,
  Copy,
  FlaskConical,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";

interface IngestRule {
  id: string;
  name: string;
  sourcePattern: string;
  regexPattern: string;
  amountGroup: number;
  merchantGroup: number | null;
  accountGroup: number | null;
  defaultAccountId: string | null;
  priority: number;
  isEnabled: boolean;
}

interface MerchantRule {
  id: string;
  matchPattern: string;
  matchType: "EXACT" | "REGEX";
  sourcePattern?: string;
  overrideDescription?: string | null;
  txKind?: "EXPENSE" | "INCOME" | "TRANSFER";
  debitAccountId: string;
  creditAccountId: string | null;
  priority: number;
  isEnabled?: boolean;
  hitCount?: number;
  lastHitAt?: string | null;
  origin?: string;
}

interface AccountOption {
  id: string;
  name: string;
  parentId?: string | null;
}

interface TestResult {
  parsed: {
    normalizedText: string;
    merchant: string;
    amountMinor: number;
    currency: string;
    accountHint: string | null;
    matchedRuleName: string | null;
  };
  classification: {
    categoryLabel: string | null;
    reasoning: string;
    needsReview: boolean;
  };
}

interface ScreenshotAnalysis {
  bankOrWallet: string;
  regexPattern: string;
  shortcutSteps: string[];
  suggestedAccountHint: string;
}

type ActiveTab = "ingest" | "category" | "guide";

export default function SettingsShortcutsPage() {
  const [tab, setTab] = React.useState<ActiveTab>("ingest");
  const [ingestRules, setIngestRules] = React.useState<IngestRule[]>([]);
  const [merchantRules, setMerchantRules] = React.useState<MerchantRule[]>([]);
  const [paymentAccounts, setPaymentAccounts] = React.useState<AccountOption[]>([]);
  const [expenseAccounts, setExpenseAccounts] = React.useState<AccountOption[]>([]);
  const [incomeAccounts, setIncomeAccounts] = React.useState<AccountOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  // New / edit ingest rule form
  const [showIngestForm, setShowIngestForm] = React.useState(false);
  const [editingIngestId, setEditingIngestId] = React.useState<string | null>(null);
  const [ruleName, setRuleName] = React.useState("");
  const [sourcePattern, setSourcePattern] = React.useState("*");
  const [regexPattern, setRegexPattern] = React.useState("");
  const [amountGroup, setAmountGroup] = React.useState("1");
  const [merchantGroup, setMerchantGroup] = React.useState("");
  const [accountGroup, setAccountGroup] = React.useState("");
  const [defaultAccountId, setDefaultAccountId] = React.useState("");
  const [priority, setPriority] = React.useState("100");
  const [sampleForAi, setSampleForAi] = React.useState("");
  const [generatingAi, setGeneratingAi] = React.useState(false);
  const [savingIngest, setSavingIngest] = React.useState(false);

  // New merchant rule form
  const [matchPattern, setMatchPattern] = React.useState("");
  const [matchType, setMatchType] = React.useState<"EXACT" | "REGEX">("EXACT");
  const [debitAccountId, setDebitAccountId] = React.useState("");
  const [merchantPriority, setMerchantPriority] = React.useState("100");
  const [savingMerchant, setSavingMerchant] = React.useState(false);

  // Live tester
  const [testSource, setTestSource] = React.useState("richart");
  const [testRawText, setTestRawText] = React.useState("");
  const [testing, setTesting] = React.useState(false);
  const [testResult, setTestResult] = React.useState<TestResult | null>(null);

  // Screenshot helper
  const [screenshots, setScreenshots] = React.useState<FileList | null>(null);
  const [analysis, setAnalysis] = React.useState<ScreenshotAnalysis | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);

  // Copy feedback
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);
  const [origin, setOrigin] = React.useState("https://你的網域");

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
    void loadRules();
  }, []);

  async function loadRules() {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/shortcuts/rules");
      if (!res.ok) throw new Error("無法載入規則");
      const data = await res.json();
      setIngestRules(data.ingestRules ?? []);
      setMerchantRules(data.merchantRules ?? []);
      setPaymentAccounts(data.paymentAccounts ?? []);
      setExpenseAccounts(data.expenseAccounts ?? []);
      setIncomeAccounts(data.incomeAccounts ?? []);
      if (!debitAccountId && data.expenseAccounts?.[0]?.id) {
        setDebitAccountId(data.expenseAccounts[0].id);
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "載入失敗");
    } finally {
      setLoading(false);
    }
  }

  function resetIngestForm() {
    setEditingIngestId(null);
    setRuleName("");
    setSourcePattern("*");
    setRegexPattern("");
    setAmountGroup("1");
    setMerchantGroup("");
    setAccountGroup("");
    setDefaultAccountId("");
    setPriority("100");
    setSampleForAi("");
  }

  function startEditIngestRule(rule: IngestRule) {
    setEditingIngestId(rule.id);
    setRuleName(rule.name);
    setSourcePattern(rule.sourcePattern);
    setRegexPattern(rule.regexPattern);
    setAmountGroup(String(rule.amountGroup));
    setMerchantGroup(rule.merchantGroup ? String(rule.merchantGroup) : "");
    setAccountGroup(rule.accountGroup ? String(rule.accountGroup) : "");
    setDefaultAccountId(rule.defaultAccountId ?? "");
    setPriority(String(rule.priority));
    setShowIngestForm(true);
    setErrMsg(null);
    setStatusMsg(null);
  }

  async function handleGenerateRegexWithAi() {
    const lines = sampleForAi
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setErrMsg("請先貼上至少一則通知範例文字");
      return;
    }
    setGeneratingAi(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/v1/shortcuts/generate-rule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sampleTexts: lines,
          sourceHint: sourcePattern !== "*" ? sourcePattern : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "AI 生成失敗");
      const gen = data.generated;
      if (!ruleName) setRuleName(gen.name ?? "");
      if (gen.sourcePattern) setSourcePattern(gen.sourcePattern);
      setRegexPattern(gen.regexPattern ?? "");
      setAmountGroup(String(gen.amountGroup ?? 1));
      setMerchantGroup(gen.merchantGroup ? String(gen.merchantGroup) : "");
      setAccountGroup(gen.accountGroup ? String(gen.accountGroup) : "");
      setStatusMsg(gen.explanation ?? "已生成 Regex，建議先測試後再儲存");
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "AI 生成失敗");
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleSaveIngestRule(e: React.FormEvent) {
    e.preventDefault();
    setSavingIngest(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const payload = {
        kind: "ingest",
        name: ruleName.trim(),
        sourcePattern: sourcePattern.trim() || "*",
        regexPattern: regexPattern.trim(),
        amountGroup: Number(amountGroup) || 1,
        merchantGroup: merchantGroup ? Number(merchantGroup) : null,
        accountGroup: accountGroup ? Number(accountGroup) : null,
        defaultAccountId: defaultAccountId || null,
        priority: Number(priority) || 100,
      };
      const url = editingIngestId
        ? `/api/v1/shortcuts/rules/${editingIngestId}`
        : "/api/v1/shortcuts/rules";
      const method = editingIngestId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "儲存失敗");
      setShowIngestForm(false);
      resetIngestForm();
      setStatusMsg(editingIngestId ? "已更新解析規則" : "已新增解析規則");
      await loadRules();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSavingIngest(false);
    }
  }

  async function handleToggleIngestRule(rule: IngestRule) {
    try {
      const res = await fetch(`/api/v1/shortcuts/rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: !rule.isEnabled }),
      });
      if (!res.ok) throw new Error("切換狀態失敗");
      setIngestRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, isEnabled: !r.isEnabled } : r))
      );
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "切換狀態失敗");
    }
  }

  async function handleToggleMerchantRule(rule: MerchantRule) {
    const nextEnabled = !(rule.isEnabled ?? true);
    setMerchantRules((prev) =>
      prev.map((r) => (r.id === rule.id ? { ...r, isEnabled: nextEnabled } : r))
    );
    try {
      const res = await fetch(`/api/v1/shortcuts/rules/${rule.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "merchant", isEnabled: nextEnabled }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setMerchantRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, isEnabled: !nextEnabled } : r))
      );
      setErrMsg("切換規則狀態失敗");
    }
  }

  async function handleDeleteRule(id: string, kind: "ingest" | "merchant") {
    try {
      const res = await fetch(`/api/v1/shortcuts/rules/${id}?kind=${kind}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("刪除失敗");
      if (kind === "ingest") {
        setIngestRules((prev) => prev.filter((r) => r.id !== id));
      } else {
        setMerchantRules((prev) => prev.filter((r) => r.id !== id));
      }
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "刪除失敗");
    }
  }

  async function handleSeedStarterRules() {
    setErrMsg(null);
    const res = await fetch("/api/v1/shortcuts/rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "seed_defaults" }),
    });
    if (res.ok) {
      await loadRules();
      setStatusMsg("已載入預設範例規則");
    }
  }

  async function handleAddMerchantRule(e: React.FormEvent) {
    e.preventDefault();
    if (!matchPattern.trim() || !debitAccountId) return;
    setSavingMerchant(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/v1/shortcuts/rules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "merchant",
          matchPattern: matchPattern.trim(),
          matchType,
          debitAccountId,
          priority: Number(merchantPriority) || 100,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "新增分類規則失敗");
      setMatchPattern("");
      setStatusMsg("已新增分類規則");
      await loadRules();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "新增分類規則失敗");
    } finally {
      setSavingMerchant(false);
    }
  }

  async function handleRunTest(useCandidateFromForm = false) {
    const raw = useCandidateFromForm ? sampleForAi.split("\n")[0]?.trim() || testRawText : testRawText;
    if (!raw) {
      setErrMsg("請輸入要測試的通知文字");
      return;
    }
    setTesting(true);
    setErrMsg(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/v1/shortcuts/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: useCandidateFromForm ? sourcePattern.split(",")[0]?.trim() || "test" : testSource,
          raw_text: raw,
          ...(useCandidateFromForm && regexPattern.trim()
            ? {
                candidateRule: {
                  regexPattern: regexPattern.trim(),
                  amountGroup: Number(amountGroup) || 1,
                  merchantGroup: merchantGroup ? Number(merchantGroup) : null,
                  accountGroup: accountGroup ? Number(accountGroup) : null,
                  defaultAccountId: defaultAccountId || null,
                },
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "解析失敗");
      setTestResult(data);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "測試失敗");
    } finally {
      setTesting(false);
    }
  }

  async function handleAnalyzeScreenshot(e: React.FormEvent) {
    e.preventDefault();
    if (!screenshots || screenshots.length === 0) return;
    setAnalyzing(true);
    setErrMsg(null);
    try {
      const fd = new FormData();
      Array.from(screenshots).forEach((f) => fd.append("files", f));
      const res = await fetch("/api/v1/shortcuts/analyze-screenshot", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "分析失敗");
      setAnalysis(data.analysis);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "分析失敗");
    } finally {
      setAnalyzing(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrMsg("複製失敗，請手動選取複製");
    }
  }

  const endpointUrl = `${origin}/api/v1/ingest`;
  const jsonTemplate = JSON.stringify(
    {
      source: "richart",
      raw_text: "把通知或信件全文變數放在這裡",
    },
    null,
    2
  );

  const expenseMap = new Map(expenseAccounts.map((a) => [a.id, a.name]));
  const paymentMap = new Map(paymentAccounts.map((a) => [a.id, a.name]));
  const allAccMap = new Map([
    ...expenseAccounts.map((a) => [a.id, a.name] as const),
    ...paymentAccounts.map((a) => [a.id, a.name] as const),
    ...incomeAccounts.map((a) => [a.id, a.name] as const),
  ]);

  const ingestFormNode = showIngestForm ? (
    <form
      onSubmit={handleSaveIngestRule}
      className="flex flex-col gap-3 rounded-xl border border-[var(--accent)]/60 bg-[var(--surface)] p-4"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold">
          {editingIngestId ? "編輯解析規則" : "新增解析規則"}
        </span>
        <button
          type="button"
          onClick={() => {
            setShowIngestForm(false);
            resetIngestForm();
          }}
          className="text-xs text-[var(--text-secondary)]"
        >
          取消
        </button>
      </div>

      {/* AI Sample Helper */}
      <div className="flex flex-col gap-2 rounded-lg bg-[var(--surface-subtle)] p-3">
        <label className="text-[11px] font-medium text-[var(--text-secondary)]">
          貼上 1～3 則範例通知原文（可選，可用 AI 自動生成 Regex）
        </label>
        <textarea
          rows={2}
          value={sampleForAi}
          onChange={(e) => setSampleForAi(e.target.value)}
          placeholder="例如：台新信用卡末4碼(5678)於14:00在 全家 消費85元"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-xs"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={generatingAi}
            onClick={handleGenerateRegexWithAi}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            {generatingAi ? "生成中..." : "AI 生成 Regex"}
          </button>
          <button
            type="button"
            disabled={testing || !regexPattern.trim()}
            onClick={() => handleRunTest(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-medium disabled:opacity-50"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            試跑這條規則
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">規則名稱</label>
          <input
            required
            value={ruleName}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="台新 Richart 推播"
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">
            來源 source（* 為不限）
          </label>
          <input
            required
            value={sourcePattern}
            onChange={(e) => setSourcePattern(e.target.value)}
            placeholder="richart 或 *"
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-[11px] text-[var(--text-secondary)]">
          Regex 表達式（括號群組依序抓金額／商家）
        </label>
        <input
          required
          value={regexPattern}
          onChange={(e) => setRegexPattern(e.target.value)}
          placeholder="在\s*(.+?)\s*消費\s*([\d,]+)"
          className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs"
        />
      </div>

      <div className="grid grid-cols-4 gap-2">
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">金額群組</label>
          <input
            type="number"
            min={1}
            value={amountGroup}
            onChange={(e) => setAmountGroup(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">商家群組</label>
          <input
            type="number"
            min={1}
            placeholder="無"
            value={merchantGroup}
            onChange={(e) => setMerchantGroup(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">卡別群組</label>
          <input
            type="number"
            min={1}
            placeholder="無"
            value={accountGroup}
            onChange={(e) => setAccountGroup(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-[11px] text-[var(--text-secondary)]">優先順序</label>
          <input
            type="number"
            min={1}
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-1.5 text-xs"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-[11px] text-[var(--text-secondary)]">
          預設付款帳戶（選填，通知沒寫卡別時使用）
        </label>
        <select
          value={defaultAccountId}
          onChange={(e) => setDefaultAccountId(e.target.value)}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
        >
          <option value="">不指定（由系統自動比對）</option>
          {paymentAccounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.name}
            </option>
          ))}
        </select>
      </div>

      <button
        type="submit"
        disabled={savingIngest}
        className="rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
      >
        {savingIngest ? "儲存中..." : editingIngestId ? "更新規則" : "儲存規則"}
      </button>
    </form>
  ) : null;

  return (
    <AppShell
      title={showIngestForm ? (editingIngestId ? "編輯解析規則" : "新增解析規則") : "iPhone 自動記帳"}
      headerLeft={
        showIngestForm ? (
          <button
            type="button"
            onClick={() => {
              setShowIngestForm(false);
              setEditingIngestId(null);
            }}
            className="-ml-2 inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-5 w-5" />
            返回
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
    >
      <div className="flex flex-col gap-4">
        {/* Segmented tabs */}
        <div className="grid grid-cols-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1 text-xs font-medium">
          {[
            { id: "ingest" as const, label: "解析規則" },
            { id: "category" as const, label: "已學習規則" },
            { id: "guide" as const, label: "捷徑教學" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setErrMsg(null);
                setStatusMsg(null);
              }}
              className={`rounded-lg py-2 transition ${
                tab === item.id
                  ? "bg-[var(--surface)] font-semibold text-[var(--text-primary)] shadow-xs"
                  : "text-[var(--text-secondary)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {errMsg && (
          <div className="rounded-xl border border-[var(--status-alert)]/30 bg-[var(--status-alert)]/10 px-3 py-2 text-xs text-[var(--status-alert)]">
            {errMsg}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)]">
            {statusMsg}
          </div>
        )}

        {/* TAB 1: Ingest Regex Rules */}
        {tab === "ingest" && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[var(--text-secondary)]">
                依優先順序從通知文字拆出金額、商家與卡別。
              </p>
              <button
                type="button"
                onClick={() => {
                  resetIngestForm();
                  setShowIngestForm((v) => !v);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-foreground)]"
              >
                <Plus className="h-3.5 w-3.5" />
                新增規則
              </button>
            </div>

            {showIngestForm && !editingIngestId && ingestFormNode}

            {/* Existing ingest rules list */}
            {loading ? (
              <p className="py-6 text-center text-xs text-[var(--text-secondary)]">載入中...</p>
            ) : ingestRules.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--border)] p-6 text-center">
                <p className="text-xs text-[var(--text-secondary)]">
                  目前還沒有自訂解析規則，可以點右上角新增，或先載入預設範例。
                </p>
                <button
                  type="button"
                  onClick={handleSeedStarterRules}
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium"
                >
                  載入範例規則
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {[...ingestRules]
                  .sort((a, b) => Number(b.isEnabled) - Number(a.isEnabled) || a.priority - b.priority)
                  .map((rule) =>
                  showIngestForm && editingIngestId === rule.id ? (
                    <React.Fragment key={rule.id}>{ingestFormNode}</React.Fragment>
                  ) : (
                    <div
                      key={rule.id}
                      className={`flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 ${
                        !rule.isEnabled ? "opacity-55" : ""
                      }`}
                    >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => startEditIngestRule(rule)}
                        className="flex min-w-0 flex-1 flex-col items-start gap-1.5 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs">{rule.name}</span>
                          <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-secondary)]">
                            source: {rule.sourcePattern}
                          </span>
                          {rule.defaultAccountId && paymentMap.get(rule.defaultAccountId) && (
                            <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-xs text-[var(--text-secondary)]">
                              預設：{paymentMap.get(rule.defaultAccountId)}
                            </span>
                          )}
                        </div>
                        <code className="break-all text-xs text-[var(--text-secondary)]">
                          {rule.regexPattern}
                        </code>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.isEnabled}
                          aria-label={rule.isEnabled ? "停用規則" : "啟用規則"}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleIngestRule(rule);
                          }}
                          className="flex items-center justify-center rounded-lg p-1.5"
                        >
                          <span
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                              rule.isEnabled
                                ? "bg-[var(--accent)]"
                                : "bg-[var(--border)]"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                rule.isEnabled ? "translate-x-4" : "translate-x-0.5"
                              }`}
                            />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteRule(rule.id, "ingest");
                          }}
                          className="rounded-lg p-2 text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                          aria-label="刪除規則"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Screenshot analyzer helper */}
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <span className="text-xs">截圖辨識小幫手</span>
              <p className="text-xs text-[var(--text-secondary)]">
                懶得手動打字也可以直接上傳銀行／支付通知截圖，由 AI 辨識格式與 Regex。
              </p>
              <form onSubmit={handleAnalyzeScreenshot} className="flex flex-col gap-2.5">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => setScreenshots(e.target.files)}
                  className="text-xs text-[var(--text-secondary)]"
                />
                <button
                  type="submit"
                  disabled={analyzing || !screenshots?.length}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] py-2.5 text-xs font-semibold disabled:opacity-50"
                >
                  {analyzing ? "分析中..." : "分析通知截圖"}
                </button>
              </form>
              {analysis && (
                <div className="flex flex-col gap-2 rounded-xl bg-[var(--surface-subtle)] p-3 text-xs">
                  <p className="font-semibold">來源：{analysis.bankOrWallet}</p>
                  <pre className="overflow-x-auto rounded bg-[var(--surface)] p-2 font-mono text-xs">
                    {analysis.regexPattern}
                  </pre>
                  <button
                    type="button"
                    onClick={() => {
                      resetIngestForm();
                      setRuleName(analysis.bankOrWallet);
                      setSourcePattern(analysis.suggestedAccountHint || "*");
                      setRegexPattern(analysis.regexPattern);
                      setShowIngestForm(true);
                    }}
                    className="self-start rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-foreground)]"
                  >
                    帶入新增解析規則
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: Merchant -> Category Rules */}
        {tab === "category" && (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-[var(--text-secondary)]">
              商家名稱或通知文字命中關鍵字時，直接套用指定費用分類（優先於 AI 判斷）。
            </p>

            <form
              onSubmit={handleAddMerchantRule}
              className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
            >
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--text-secondary)]">
                    關鍵字或 Regex
                  </label>
                  <input
                    required
                    value={matchPattern}
                    onChange={(e) => setMatchPattern(e.target.value)}
                    placeholder="例如：Uber、台灣高鐵、全聯"
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--text-secondary)]">比對方式</label>
                  <select
                    value={matchType}
                    onChange={(e) => setMatchType(e.target.value as "EXACT" | "REGEX")}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-2 text-xs"
                  >
                    <option value="EXACT">包含文字</option>
                    <option value="REGEX">Regex</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--text-secondary)]">自動歸類到</label>
                  <select
                    required
                    value={debitAccountId}
                    onChange={(e) => setDebitAccountId(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                  >
                    {expenseAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] text-[var(--text-secondary)]">優先順序</label>
                  <input
                    type="number"
                    min={1}
                    value={merchantPriority}
                    onChange={(e) => setMerchantPriority(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingMerchant}
                className="rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
              >
                {savingMerchant ? "新增中..." : "新增分類規則"}
              </button>
            </form>

            {merchantRules.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-secondary)]">
                尚未有已學習規則（編輯自動入帳交易選「以後同商家都這樣」即會出現在這裡）
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {[...merchantRules]
                  .sort(
                    (a, b) =>
                      Number(b.isEnabled ?? true) - Number(a.isEnabled ?? true) ||
                      a.priority - b.priority
                  )
                  .map((rule) => {
                    const enabled = rule.isEnabled ?? true;
                    const kindLabel =
                      rule.txKind === "INCOME"
                        ? "收入"
                        : rule.txKind === "TRANSFER"
                          ? "轉帳"
                          : "支出";
                    return (
                      <div
                        key={rule.id}
                        className={`flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-xs ${
                          !enabled ? "opacity-55" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium break-all">
                                {rule.matchPattern}
                              </span>
                              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                                {rule.matchType === "REGEX" ? "格式 Regex" : "商家關鍵字"}
                              </span>
                              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                來源: {rule.sourcePattern || "*"}
                              </span>
                              <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]">
                                命中 {rule.hitCount ?? 0} 次
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                              <span>套用：[{kindLabel}]</span>
                              {rule.overrideDescription && (
                                <span className="text-[var(--text-primary)]">
                                  標題「{rule.overrideDescription}」
                                </span>
                              )}
                              <span>→</span>
                              <span className="text-[var(--accent)]">
                                {allAccMap.get(rule.debitAccountId) ??
                                  expenseMap.get(rule.debitAccountId) ??
                                  "未知科目"}
                              </span>
                              {rule.creditAccountId && allAccMap.get(rule.creditAccountId) && (
                                <span>
                                  （帳戶：{allAccMap.get(rule.creditAccountId)}）
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={enabled}
                              aria-label={enabled ? "停用規則" : "啟用規則"}
                              onClick={() => void handleToggleMerchantRule(rule)}
                              className="flex items-center justify-center rounded-lg p-1"
                            >
                              <span
                                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                                  enabled ? "bg-[var(--accent)]" : "bg-[var(--border)]"
                                }`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                    enabled ? "translate-x-4" : "translate-x-0.5"
                                  }`}
                                />
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRule(rule.id, "merchant")}
                              className="p-1 text-[var(--text-secondary)] hover:text-[var(--status-alert)]"
                              aria-label="刪除已學習規則"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: iPhone Shortcuts Setup Guide & Live Tester */}
        {tab === "guide" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
              <h2 className="text-xs">極簡 iPhone 捷徑設定（通用所有來源）</h2>
              <p className="text-[var(--text-secondary)]">
                不用在 iPhone 上寫 Regex！所有自動化（Wallet 交易、銀行 Email、簡訊）只要傳兩個欄位給同一個網址，解析與去重（±3 分鐘同金額自動合併）都在這裡處理。
              </p>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-secondary)]">1. API 網址（POST）</span>
                  <button
                    type="button"
                    onClick={() => copyText("url", endpointUrl)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)]"
                  >
                    {copiedKey === "url" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === "url" ? "已複製" : "複製"}
                  </button>
                </div>
                <code className="break-all rounded-lg bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px]">
                  {endpointUrl}
                </code>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  2. 標頭（Headers）
                </span>
                <code className="rounded-lg bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px]">
                  Authorization: Bearer {"<你的 API_SECRET_TOKEN>"}
                </code>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-secondary)]">
                    3. 要求主體（JSON）
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("json", jsonTemplate)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)]"
                  >
                    {copiedKey === "json" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === "json" ? "已複製" : "複製範本"}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-[var(--surface-subtle)] px-3 py-2 font-mono text-[11px]">
                  {jsonTemplate}
                </pre>
              </div>

              <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-3">
                <span className="font-semibold">iPhone「捷徑 → 自動化」設定步驟</span>
                <ol className="list-decimal space-y-1.5 pl-4 text-[var(--text-secondary)]">
                  <li>打開 iPhone「捷徑」App → 切換到「自動化」→ 點右上角「+」。</li>
                  <li>
                    選擇觸發條件：
                    <span className="text-[var(--text-primary)]">
                      「交易」（Apple Pay 錢包）或「電子郵件」（銀行消費通知信）或「訊息」
                    </span>
                    ，並勾選「立即執行」。
                  </li>
                  <li>新增動作「取得 URL 內容」，方法選「POST」，貼上上方網址、Header 與 JSON。</li>
                  <li>
                    <code className="font-mono">source</code> 自由填寫來源代號（例如{" "}
                    <code className="font-mono">apple_pay</code>、<code className="font-mono">richart</code>、
                    <code className="font-mono">line_pay</code>），<code className="font-mono">raw_text</code>{" "}
                    放入捷徑抓到的「電子郵件內容 / 交易 / 簡訊」。
                  </li>
                </ol>
              </div>
            </div>

            {/* Live Pipeline Tester */}
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
              <span className="text-xs">模擬發送測試（不會寫入帳本）</span>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-[var(--text-secondary)]">source（來源代號）</label>
                <input
                  value={testSource}
                  onChange={(e) => setTestSource(e.target.value)}
                  placeholder="richart / apple_pay / line_pay"
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 font-mono text-xs"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-[var(--text-secondary)]">raw_text（通知原文）</label>
                <textarea
                  rows={2}
                  value={testRawText}
                  onChange={(e) => setTestRawText(e.target.value)}
                  placeholder="貼上一段通知文字測試目前所有規則..."
                  className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-2.5 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={testing}
                onClick={() => handleRunTest(false)}
                className="rounded-xl bg-[var(--accent)] py-2.5 text-xs font-semibold text-[var(--accent-foreground)] disabled:opacity-50"
              >
                {testing ? "測試中..." : "測試解析與分類"}
              </button>
            </div>
          </div>
        )}

        {/* Shared test result preview */}
        {testResult && (
          <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 text-xs">
            <span className="font-semibold">解析測試結果</span>
            <p>
              金額：<span className="font-mono font-semibold">{testResult.parsed.amountMinor}</span>{" "}
              {testResult.parsed.currency}
            </p>
            <p>商家：{testResult.parsed.merchant}</p>
            <p>帳戶線索：{testResult.parsed.accountHint ?? "無（將使用預設或待確認）"}</p>
            <p>命中解析規則：{testResult.parsed.matchedRuleName ?? "內建備援規則"}</p>
            <p>
              預測分類：
              <span className="font-semibold">
                {testResult.classification.categoryLabel ?? "待人工確認（NEEDS_REVIEW）"}
              </span>
              （{testResult.classification.reasoning}）
            </p>
          </div>
        )}
      </div>
    </AppShell>
  );
}
