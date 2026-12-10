# **ARCHITECTURE.md**

Primary Context Anchor & System Invariants Specification for AI Coding Agents

# **1\. Purpose of This Document**

## **針對 AI Coding Agent 的操作指令**

本文件為此專案的 **Single Source of Truth (SSOT)** 與核心架構基準。所有參與開發的 AI Coding Agent（包含 Cursor、Claude Code、GitHub Copilot、Aider 等）在生成、修改任何程式碼、資料庫綱要（Schema）或 API Route 之前，**必須優先讀取本文件**。

* **強制執行不可變原則（Invariants）**：凡是涉及會計金額、資料寫入或交易邏輯之程式碼，必須無條件遵循第三節所述之「架構不可變原則（Architectural Invariants）」。  
* **目錄結構與分層約束**：程式碼實作必須精準落入指定目錄分層，嚴禁將商業邏輯與 API Handler 或前端組件耦合。  
* **規格演進程序**：涉及重大架構、資料表更動或核心流程變更時，必須在 `TASKS.md` 或 `docs/` 提出提案與任務清單後方可實作。

# **2\. Recommended Tech Stack**

本技術堆疊專為「獨立開發者本機開發極致流暢（Solo Local Dev）」與「現代雲端無痛部署（Easy Deployment）」深度最佳化，同時具備極高之 AI Agent 模式匹配與代碼生成準確度。

| 系統層級 (Layer) | 選用技術 (Technology) | 技術決策理由 (Rationales) |
| :---- | :---- | :---- |
| **Full-stack Framework** | **Next.js 15+ (App Router)** \+ **TypeScript (Strict)** \+ **Tailwind CSS** \+ **shadcn/ui** | 極高生態成熟度與 Agent 代碼生成一致性；React Server Components (RSC) 保障前後端邏輯最佳邊界。 |
| **Database & ORM** | **Turso (libSQL / SQLite)** 免費方案（5 GB 儲存空間、不因無流量自動休眠暫停）+ **Drizzle ORM (`drizzle-orm/libsql`)**；本機開發直接連線單檔 `file:./local.db`，無須啟動 Docker 或本機 Postgres。 | 全免費 Serverless 單人自用架構。無冷啟動休眠問題，且單檔 SQLite 讓本機離線與測試極速運行。冪等性防重放與規則比對直接透過 SQLite 唯一索引與專用表格高效完成，免除外部快取成本。 |
| **AI Classification Layer** | **Vercel AI SDK** (`generateObject` \+ Zod) \+ **Google Gemini 2.5 Flash-Lite** | 統一 LLM 結構化輸出介面，優先使用 Gemini 2.5 Flash-Lite 免費配額，兼顧極速推論與零額外 API 成本。 |
| **PWA Layer** | **`@serwist/next`** \+ **IndexedDB 離線佇列** \+ Service Worker | 保障行動端（iOS / Android）具備原生 Web 體驗、離線快取能力與流暢桌面圖示加載。 |
| **File Importer** | **`xlsx`** (SheetJS) | 專門解析 Money Manager 匯出之 12 欄 `.xlsx` 檔案，支援歷史交易無痛批次遷移與正規化入帳。 |

| Backup & Portability | Vercel Cron \+ Google Drive API \+ 通用開放格式匯出器 | 零廠商綁定備份層。支援排程與手動一鍵匯出通用格式（標準 `.sql` / `.db` 快照、結構化 `CSV + JSONL` 壓縮包 `ledgerflow-backup-YYYY-MM-DD.zip` 與人類可讀 `.xlsx` 總帳），自動上傳個人 Google Drive 並支援一鍵完整還原。 |
| :---- | :---- | :---- |

# **3\. Architectural Invariants (Non-Negotiable Rules)**

所有 AI Coding Agent 必須將以下六項規則視為編譯級約束，任何違反以下原則的程式碼 PR 均屬無效實作：

## **Invariant 1: 複式記帳守恆性 (Double-Entry Conservation)**

* 系統中不存在孤立的單一支出記錄。每一筆交易（Transaction）**必須**包含一組平衡的分錄（Journal Lines），且在基準貨幣（Base Currency）下嚴格滿足：  
  `SUM(base_amount_minor) == 0`（借正貸負或借貸守恆：`SUM(debit) == SUM(credit)`）。  
* 若涉及跨幣別交易，必須包含明確的匯率轉換腿（Explicit FX Conversion Leg）。  
* 所有金融工具（信用卡、電子支付、銀行帳戶）與應收代墊款（AR）皆建立在標準科目與標準分錄之上，嚴禁另創破壞帳本結構的特例欄位（如在交易表建立特例 `amount` 或 `reimbursement_flag` 取代分錄）。帳戶餘額均為分錄彙總計算結果或嚴格維護的快照。

## **Invariant 2: 嚴禁浮點數金錢運算 (No Floating-Point Money)**

* 系統內任何儲存與計算金錢的欄位，**嚴禁**使用 IEEE 754 浮點數（即原生 `number` 運算）。TWD 新台幣原生以整數「元」記帳，外幣則以 minor units 整數記帳。  
* 資料庫層級：必須採用整數 Minor Units（如以「分 (Cent)」為單位的 `amount_minor: bigint / integer`）或高精度定點數 `NUMERIC(19, 4)`。  
* 應用程式層級：貨幣計算必須使用整數加減或引入專用定點數函式庫（例如 `decimal.js` 或 `Dinero.js`），在序列化輸出至前端前確保單位明確。

## **Invariant 3: 冪等性與跨通路防重複寫入 (Idempotency & Cross-Channel Dedup)**

* 所有向 `/api/v1/ingest` 發起的交易寫入請求，必須計算或主動提供 `idempotency_key`。  
* `idempotency_key` 之預設推導邏輯為：`SHA-256(timestamp + raw_text + amount_minor)`。  
* 精準去重：當相同 `idempotency_key` 重複請求時，系統直接返回既有交易狀態，絕不重複建立分錄。  
* 雙層去重與跨通路合併：**同來源精準去重**採用 SHA-256 哈希防重；針對「行動支付錢包推播 vs 銀行信用卡即時消費通知」等**跨通路雙重觸發場景**，系統執行「同金額且時間窗在 ±3 分鐘以內」的候選比對，命中時觸發資訊互補合併（由錢包提供詳細店名與明細，銀行提供確切扣款卡片帳戶），避免產生重複帳目。

## **Invariant 4: 規則優先，LLM 在後 (Deterministic First, LLM Second)**

* 交易分類與記帳解析必須採取混合管道（Hybrid Pipeline）。  
* 系統必須優先執行使用者預先定義之商家/關鍵字比對規則（Deterministic Rules，如正則表達式、商家字典映射）。  
* Merchant Cache / 規則命中時直接跳過 LLM（標記 `confidence = 1.0`）；僅在無任何確定性規則匹配命中時，才調用 Vercel AI SDK（Google Gemini 2.5 Flash-Lite 免費層級）進行結構化語意推論，極小化延遲與 API 成本。

## **Invariant 5: 保守入帳原則（不會錯比很自動還重要，Fail-Safe to Needs Review）**

* 寧可人工確認一次，也絕不寫錯一筆帳。以下情境系統一律將交易標記為待審核狀態（`status = NEEDS_REVIEW`），進入待審箱供使用者單鍵核准：  
  * LLM 推論信心度低於門檻（`confidence < 0.85`）；  
  * 遇到無法明確判定單一消費內容的綜合電商平台（如蝦皮、Momo、PChome 等）；  
  * 無法精確判定二級子類別科目或交易對象帳戶。

## **Invariant 6: 資料可攜性與零廠商綁定 (Data Portability & Zero Vendor Lock-In)**

* 資料庫綱要（Schema）必須嚴格使用標準 SQLite / ANSI SQL 型別與正規化關聯，嚴禁依賴任何特定雲端廠商的專有擴充功能（例如 Supabase 專屬 Auth/RLS、專有預存程序或專屬插件），確保未來隨時可無痛遷移至任何標準 SQLite、PostgreSQL 或本機離線環境。  
* 對稱備份與還原能力：系統必須同時具備「一鍵全量匯出（CSV/JSONL ZIP 壓縮包、人類可讀扁平化 `.xlsx` 總帳報表及 SQL Dump 快照）」與「從通用備份檔一鍵重建還原至全新資料庫」的雙向對稱能力，確保使用者對財務資料享有 100% 的主權與終極災難復原保障。

# **4\. Directory & Spec Conventions (Project Layout)**

專案採用清晰扁平的文件架構，透過根目錄與 docs/ 規範強制引導 Agent 理解當前真相與進行變更的生命週期：

```
.
├── README.md                # 專案總覽、快速入門與開發指引
├── PRD.md                   # 產品需求文件與核心功能範圍
├── ARCHITECTURE.md          # [當前檔案] 專案總體技術架構、核心不變量與通用規範
├── TASKS.md                 # 待執行、進行中與已完成的原子任務清單與提案
├── docs/                    # 系統核心領域真理規格 (Specifications)
│   ├── DOMAIN-ACCOUNTING.md # 複式會計核心模型、會計科目結構與平衡算法
│   ├── API-INGEST.md        # 交易資料攝取 API 規格、冪等性與認證設計
│   └── UI-PWA.md            # PWA 生命週期、離線支援與使用者介面規格
└── src/                     # 原始碼目錄 (見第 5 節命名規範)
```

# **5\. Coding & Naming Conventions**

## **目錄與責任分層**

* **API Handlers (`src/app/api/v1/...`)**：  
  僅負責 HTTP Request/Response 生命週期、驗證解析、身分驗證與呼叫 Domain 服務，不得包含核心記帳業務邏輯。  
* **Domain Logic (`src/server/domain/...`)**：  
  核心領域邏輯嚴格隔離於此目錄（例如 `ledger.service.ts`、`rule-engine.ts`）。此層應保持純粹，確保不受框架變更影響。  
* **Shared Schemas (`src/lib/schemas/...`)**：  
  所有的資料輸入/輸出綱要統一使用 Zod 定義。此處定義的 Schema 同時作為 API Request Body 驗證與 Vercel AI SDK `generateObject` 之輸出約束。

## **命名規範表**

| 實體類別 (Entity) | 命名原則 (Casing) | 範例 (Examples) |
| :---- | :---- | :---- |
| **Database Tables & Columns** | `snake_case` | `ledger_transactions`, `amount_minor`, `idempotency_key` |
| **API Endpoints** | `kebab-case` (名詞複數) | `/api/v1/ledger-transactions`, `/api/v1/ingest` |
| **TypeScript Types & Interfaces** | `PascalCase` | `JournalEntry`, `IngestPayload`, `AccountBalance` |
| **Functions & Variables** | `camelCase` | `calculateBalance`, `evaluateRules`, `idempotencyKey` |
| **Zod Schemas** | `PascalCase` \+ `Schema` 後綴 | `IngestPayloadSchema`, `JournalLineSchema` |

