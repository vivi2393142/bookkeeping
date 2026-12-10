import { ThemeToggle } from "@/components/theme-toggle";

export default function HomePage() {
  return (
    <main className="safe-top safe-bottom mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            MoneyLog
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            複式簿記 · 自動化記帳 · 離線優先 PWA
          </p>
        </div>
        <ThemeToggle />
      </header>

      <section
        aria-label="資產負債總覽"
        className="grid grid-cols-3 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="text-right">
          <p className="text-xs text-[var(--text-secondary)]">資產</p>
          <p className="tabular-nums mt-1 text-lg font-semibold text-[var(--status-success)]">
            <span className="mr-0.5 text-xs font-normal">NT$</span>0
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-[var(--text-secondary)]">負債</p>
          <p className="tabular-nums mt-1 text-lg font-semibold text-[var(--status-alert)]">
            <span className="mr-0.5 text-xs font-normal">NT$</span>0
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-[var(--text-secondary)]">淨總額</p>
          <p className="tabular-nums mt-1 text-lg font-semibold text-[var(--text-primary)]">
            <span className="mr-0.5 text-xs font-normal">NT$</span>0
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-sm text-[var(--text-secondary)]">
        <p className="font-medium text-[var(--text-primary)]">
          Phase 0 初始化完成
        </p>
        <p className="mt-1 leading-relaxed">
          已完成 Next.js 15、TypeScript Strict、Drizzle ORM (Turso/libSQL)、Serwist
          PWA 與 Dark/Light 主題切換配置。接下來將進入 Phase 1 建立核心複式簿記引擎。
        </p>
      </section>
    </main>
  );
}
