# **TASKS.md — LedgerFlow MVP 原子任務清單**

本文件定義 LedgerFlow MVP 的完整原子執行清單（Atomic Checklist），專供 AI Coding Agent 進行循序實作與逐步驗收。所有規格完全對齊 ARCHITECTURE.md、PRD.md、DOMAIN-ACCOUNTING.md、API-INGEST.md 與 UI-PWA.md 最新設計。

# **執行規範**

* 嚴格按階段與編號由上至下實作，不得跳過前提相依任務。  
* 每個原子任務完成後，必須通過該項宣告的驗收標準（Definition of Done, DoD）。  
* 貨幣處理一律採用最小貨幣單位整數運算（TWD 為整數元，外幣為 minor units 整數，嚴禁浮點數）。

# **進度總覽（Checkbox Checklist）**

## Phase 0：專案初始化與環境建置
- [x] **T-001**：初始化 Next.js 15+ 應用與 Strict TypeScript 配置
- [x] **T-002**：設定 Tailwind CSS、調色盤與 Money Manager 色彩系統
- [x] **T-003**：配置 Drizzle ORM (libSQL / Turso)、SQLite 連線、SheetJS 與壓縮套件
- [x] **T-004**：配置 `@serwist/next` PWA 運行環境
- [x] **T-005**：全域驗證與環境變數管理封裝

## Phase 1：複式簿記核心引擎與資料庫 Schema
- [x] **T-006**：建立帳戶與基礎組態資料表 Schema
- [x] **T-007**：建立交易、會計分錄、AR 業務關聯與商家規則 Schema
- [x] **T-008**：實作複式簿記借貸平衡檢核與 TWD 原生整數 / 外幣鎖定匯率運算
- [x] **T-009**：實作信用卡帳期、月末溢位截斷算法、Auto-debit 自動扣款與分期
- [x] **T-010**：實作交易寫入事務服務（Ledger Service）與週期性交易排程引擎
- [x] **T-011**：實作貸款試算與還款排程
- [x] **T-012**：實作不破壞分錄結構之 AR/AP 應收應付業務服務層

## Phase 2：AI 攝入管線與 iOS 捷徑 API
- [x] **T-013**：實作 API 認證與雙層去重防護（同來源精準 + 跨通路互補合併）
- [x] **T-014**：實作商家規則與自訂 Regex 解析規則引擎
- [x] **T-015**：整合 Gemini 結構化分類管線
- [x] **T-016**：實作 `POST /api/v1/ingest` 與 `POST /api/v1/ingest/merge` 端點

## Phase 3：PWA 介面與核心財務工作流
- [x] **T-017**：建立應用佈局與離線狀態提示列
- [x] **T-018**：實作 Money Manager 三欄資產負債看板、多維度視圖與帳戶分組
- [x] **T-019**：實作 Needs Review 審核箱（大項目/子項目切換、備忘補寫與商家規則記憶）
- [x] **T-020**：實作快速記帳（單頁鍵盤、Optimistic Save、一鍵轉 AR/AP 拆帳）
- [x] **T-021**：實作專屬「AR/AP 沖銷看板」（搜尋、勾選項目 + 收款帳戶一鍵平帳）
- [x] **T-022**：實作信用卡帳期、週期交易與貸款試算管理頁
- [x] **T-023**：實作本機離線佇列、背景同步與 Local-First 快取

## Phase 4：Money Manager .xlsx 歷史遷移與生產佈署
- [x] **T-024**：實作 Money Manager 12 欄 `.xlsx` 轉換與匯入工具（CLI + 網頁精靈）
- [x] **T-024B**：實作通用格式備份引擎（`.zip` / `.xlsx`）、Google Drive 備份與一鍵還原
- [x] **T-025**：免費雲端部署（Vercel + Turso）與 Google OAuth 登入驗證

## Phase 5：自動記帳來源與待串接清單（進行中）
- [ ] **T-026**：各銀行與電子支付通知自動記帳規則設定（6 項來源待實機設定）
- [ ] **T-027**：發票存摺 MCP 串接研究與整合

# **階段概覽**

* **Phase 0 (ENV-INIT)：**全免費 Serverless 專案初始化（Vercel \+ Turso/libSQL \+ Gemini 2.5 Flash-Lite \+ SheetJS）  
* **Phase 1 (LEDGER-CORE)：**複式簿記核心引擎、三大金融工具（信用卡結帳/繳款/分期、週期性交易、貸款）與不破壞分錄結構的 AR 業務服務  
* **Phase 2 (INGEST-PIPELINE)：**保守型 AI 攝入管線、同來源去重與跨通路互補合併、Merchant 快取與大項目優先分類  
* **Phase 3 (UI-PWA)：**Money Manager 三欄資產看板、日/週/月/總計/行事曆視圖、審核箱、一鍵轉 AR 與 AR 沖銷看板、離線同步  
* **Phase 4 (MIGRATION-DEPLOY)：**Money Manager 12 欄 .xlsx 一次性轉換與匯入工具（CLI 腳本 \+ 網頁精靈）與免費雲端部署驗證

# **Phase 0：專案初始化與環境建置**

## **T-001：初始化 Next.js 15+ 應用與 Strict TypeScript 配置**

* 檔案路徑：`package.json`, `tsconfig.json`, `next.config.mjs`  
* 依賴：無  
* 執行內容：  
  * 使用 Next.js 15+ App Router 初始化全免費 Serverless 專案架構。  
  * 設定 `tsconfig.json` 開啟最高等級嚴格檢查（`strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`）。  
  * 配置 Path Aliases（`@/*` 對應 `./src/*`）。  
* 完成定義（DoD）：執行 `pnpm build` 與 `pnpm tsc --noEmit` 均無警告與錯誤。

## **T-002：設定 Tailwind CSS、shadcn/ui 與 Money Manager 色彩系統**

* 檔案路徑：`tailwind.config.ts`, `components.json`, `src/app/globals.css`  
* 依賴：T-001  
* 執行內容：  
  * 安裝 Tailwind CSS 與相依套件，初始化 shadcn/ui（New York 風格、Slate 基底色）。  
  * 建立語意化調色盤（Slate/Zinc 低飽和色調，禁止亮飽和色彩與藍綠色），定義借貸專用標示色。  
  * 引入 Lucide React 圖示庫與必要字體配置。  
* 完成定義（DoD）：`globals.css` 成功編譯，Tailwind class 語意變數可正常於組件解析。

## **T-003：配置 Drizzle ORM (libSQL / Turso)、SQLite 連線、SheetJS 與壓縮套件**

* 檔案路徑：`drizzle.config.ts`, `src/lib/db/index.ts`, `src/lib/db/schema/index.ts`  
* 依賴：T-001  
* 執行內容：  
  * 安裝 `drizzle-orm`、`@libsql/client`、`xlsx`（SheetJS）、壓縮套件（`jszip` 或 `fflate`）以及開發依賴 `drizzle-kit`。  
  * 配置 Drizzle ORM（`drizzle-orm/libsql`）連線本機單檔 SQLite（`file:./local.db`）與線上雲端 Turso（libSQL 免費方案，善用免費額度）。  
  * 封裝單例 Client 連線池；明確架構註記「無 Redis 外部快取，防重放與規則引擎全走 Turso / SQLite 關聯資料庫索引表」。  
* 完成定義（DoD）：執行 `pnpm drizzle-kit generate` 可正常讀取空 schema 結構且不報錯。

## **T-004：配置 @serwist/next PWA 運行環境**

* 檔案路徑：`src/app/sw.ts`, `src/app/manifest.json`, `next.config.mjs`  
* 依賴：T-001  
* 執行內容：  
  * 安裝 `@serwist/next` 與核心依賴。  
  * 撰寫 Service Worker 入口 `src/app/sw.ts`，配置 Precache 清單與 Runtime 快取。  
  * 建立合規的 `manifest.json`（包含 Standalone display 與標準尺寸圖示聲明）。  
  * 更新 `next.config.mjs` 包裝 Serwist 配置。  
* 完成定義（DoD）：啟動 Production Server 後，Chrome DevTools Application 面板確認 Service Worker 成功註冊並進入 Activated 狀態。

## **T-005：全域驗證與環境變數管理封裝**

* 檔案路徑：`src/env.ts`, `.env.example`  
* 依賴：T-001  
* 執行內容：  
  * 使用 Zod 宣告環境變數結構（包含 `DATABASE_URL`, `INGEST_BEARER_TOKEN`, `GEMINI_API_KEY` 等，移除 OpenAI 依賴並改用 Gemini 2.5 Flash-Lite 免費層級）。  
  * 建立執行期驗證機制，缺失變數時中止啟動並輸出清晰錯誤訊息。  
* 完成定義（DoD）：若 `.env` 缺少必填參數，伺服器啟動階段即拋出 Zod 驗證錯誤。

# **Phase 1：複式簿記核心引擎與資料庫 Schema**

## **T-006：建立帳戶與基礎組態資料表 Schema**

* 檔案路徑：`src/lib/db/schema/accounts.ts`, `src/lib/db/schema/categories.ts`, `src/lib/db/schema/configs.ts`  
* 依賴：T-003  
* 執行內容：  
  * 建立 `accounts` 表：`id`, `name`, `type`（ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE）, `currency`, `balance_minor`, `include_in_total`（布林值，資產總計排除開關）, `is_active`, `created_at`。  
  * 建立 `categories` 兩層分類表：`id`, `name`, `type`（INCOME, EXPENSE）, `parent_id`（可為空，支援直接記在主類而無子類）。  
  * 建立 `credit_card_configs` 表：`account_id`（FK accounts.id）, `closing_day`（結帳日 1-31）, `payment_due_day`（繳款日 1-31）, `grace_period_days`。  
  * 建立 `loan_configs` 表：`account_id`（FK accounts.id）, `principal_minor`, `annual_interest_rate_bps`（以基點表示，1% \= 100 bps）, `term_months`, `amortization_type`。  
* 完成定義（DoD）：資料表 Migration 檔案產出且可於 PostgreSQL 成功執行。

## **T-007：建立交易、會計分錄、AR 業務關聯與商家規則 Schema**

* 檔案路徑：`src/lib/db/schema/transactions.ts`, `src/lib/db/schema/installments.ts`, `src/lib/db/schema/rules.ts`  
* 依賴：T-006  
* 執行內容：  
  * 建立 `counterparties` 表：`id`, `name`, `type`（MERCHANT, PERSON, FINANCIAL\_INSTITUTION）。  
  * 建立 `transactions` 表：`id`, `date`, `description`, `raw_payload`, `source`（AI\_INGEST, MANUAL, CSV\_IMPORT）, `status`（POSTED, NEEDS\_REVIEW, DRAFT）, `idempotency_key`（唯一索引）。  
  * 建立 `journal_entries` 表：`id`, `transaction_id`（FK）, `account_id`（FK）, `base_amount_minor`（整數，借方正數、貸方負數）, `description`。  
  * 建立 `merchant_rules` 表：`id`, `match_pattern`, `match_type`（EXACT, REGEX）, `default_debit_account_id`（FK）, `default_credit_account_id`（FK）, `priority`。  
  * 建立 `ar_records` 業務表：`id`, `transaction_id`（FK）, `journal_entry_id`（FK）, `counterparty_id`（FK）, `status`（OPEN, SETTLED）, `settled_transaction_id`（FK 可為空），確保底層會計 AR 帳戶維持純粹轉帳分錄結構。  
  * 建立 `installment_plans` 與 `recurring_rules` 關聯外鍵，完善分錄追蹤。  
* 完成定義（DoD）：外鍵約束設定正確，Migration 順利執行無遺漏。

## **T-008：實作複式簿記借貸平衡檢核與 TWD 原生整數/外幣鎖定匯率運算**

* 檔案路徑：`src/lib/ledger/balance.ts`, `src/lib/ledger/errors.ts`  
* 依賴：T-007  
* 執行內容：  
  * 實作分錄驗證函式 `validateTransactionBalance(entries: Array<{ base_amount_minor: bigint | number }>): boolean`。  
  * 確保單一交易的所有分錄總和嚴格為零：`SUM(base_amount_minor) === 0`；TWD 採用整數分元運算，外幣交易於入帳時依即期或手動匯率換算鎖定為 TWD 整數 base\_amount\_minor。  
  * 定義 `UnbalancedJournalEntryError` 與相關細項自定義錯誤類別。  
* 完成定義（DoD）：單元測試覆蓋平帳成功、單分錄非零、借貸總和不平、空分錄等情境。

## **T-009：實作信用卡帳期與月末溢位截斷算法、Auto-debit 自動扣款與分期拆期引擎**

* 檔案路徑：`src/lib/ledger/credit-card.ts`  
* 依賴：T-006  
* 執行內容：  
  * 實作 `resolveStatementPeriod(txDate: Date, closingDay: number, dueDay: number)`。  
  * 實作月末截斷邏輯：若指定結帳日為 31 日，但在 2 月（平年 28、閏年 29）或小月（30 日）時，強制截斷至該月最後一日。  
  * 回傳該筆消費歸屬之帳單結帳日與最後繳款期限，並實作 Auto-debit 排程服務於繳款日自動產生「Bank \-\> Credit Card」扣款分錄。  
* 完成定義（DoD）：單元測試包含 1/31 消費在 2 月結帳、潤年 2/29 交易之帳期精確計算。

## **T-010：實作交易寫入事務服務（Ledger Service）與週期性交易排程引擎**

* 檔案路徑：`src/lib/ledger/service.ts`  
* 依賴：T-008, T-009  
* 執行內容：  
  * 使用資料庫 Transaction 實作 `recordTransaction(input: RecordTransactionDTO)`。  
  * 邏輯步驟：檢查平衡 \-\> 寫入 `transactions` \-\> 批次寫入 `journal_entries` \-\> 原子更新 `accounts.balance_minor`。  
* 完成定義（DoD）：撰寫整合測試，模擬並行交易寫入與多期分期攤派，確認帳戶餘額更新正確且無 Race Condition。

## **T-011：實作貸款本息均攤/本金均攤/純循環拆息試算與排程產生器**

* 檔案路徑：`src/lib/ledger/loan.ts`, `src/components/loans/AmortizationSchedule.tsx`  
* 依賴：T-006, T-010  
* 執行內容：  
  * 實作本息平均攤還法（PMT）、本金平均攤還法與循環信貸純拆息試算（嚴格採最小貨幣整數分元運算，無浮點誤差）。  
  * 產出各期還款試算表，精確拆解每月「本金償還」與「利息費用」，並自動校正最後一期尾差。  
  * 支援一鍵或排程觸發「入帳當期」，自動產生還款分錄：借記 `Liability:Loan`（本金）與 `Expense:Interest`（利息），貸記 `Asset:Bank`（總額）。  
* 完成定義（DoD）：單元測試涵蓋多種利率與期數試算，尾差平帳無誤，產出分錄嚴格借貸平衡。

## **T-012：實作不破壞分錄結構之 AR 應收代墊業務服務層**

* 檔案路徑：`src/lib/ledger/ar-service.ts`  
* 依賴：T-007, T-010  
* 執行內容：  
  * 封裝 AR 專用業務服務：支援交易全額轉帳代墊或部分拆帳轉 AR（產生 `OPEN` 狀態之 `ar_records`，底層會計保持純粹轉帳分錄）。  
  * 提供 `getOpenArByCounterparty()` 依對象查詢應收未結清單與總計額。  
  * 實作批次一鍵沖銷函式 `settleArRecords(arIds: string[], targetAccountId: string)`：原子寫入加總的「AR \-\> 收款帳戶」轉帳分錄，並將目標紀錄更新為 `SETTLED`。  
* 完成定義（DoD）：單筆與批次沖銷測試通過，底層分錄借貸平衡，AR 帳戶與目標收款帳戶餘額精準同步變更。

# **Phase 2：AI 攝入管線與 iOS 捷徑 API**

## **T-013：實作 API 認證與雙層去重防護（同來源精準 \+ 跨通路互補合併）**

* 檔案路徑：`src/lib/api/auth.ts`, `src/lib/api/idempotency.ts`  
* 依賴：T-005, T-007  
* 執行內容：  
  * 撰寫 `verifyBearerToken(req: Request): boolean` 驗證 `INGEST_BEARER_TOKEN`。  
  * 實作第一層「同來源精準去重」：以 `source + timestamp + raw_text + amount` 經 SHA-256 建立唯一冪等鍵，攔截重複重放請求。  
  * 實作第二層「跨通路互補合併」：比對錢包（Apple Pay / LINE Pay / 街口）與銀行推播在 ±3 分鐘內相同金額之交易，自動合併互補資訊（保留電子錢包精確店名＋補齊銀行卡別帳戶）；若命中多筆候選，貫徹「不會錯比很自動還重要」原則，保守進 `NEEDS_REVIEW` 並標記 `possibleDuplicateOf`。  
* 完成定義（DoD）：同來源重複請求回傳 409 或既有結果；跨通路時序相近之同額通知精準互補合併，模糊多筆候選則正確標記疑似重複。

## **T-014：實作商家規則快取優先比對器（Merchant Cache）**

* 檔案路徑：`src/lib/classifier/rule-matcher.ts`  
* 依賴：T-007  
* 執行內容：  
  * 實作 `matchMerchantRule(rawText: string)` 函式。  
  * 依優先權載入 `merchant_rules`，支援精確比對（EXACT）與正規表達式比對（REGEX）。  
  * 命中規則時，直接解析出借貸會計科目，跳過 LLM 呼叫並標記信心度為 1.0。  
* 完成定義（DoD）：單元測試確認規則命中率與比對優先權順序無誤。

## **T-015：整合 Vercel AI SDK 與 Gemini 2.5 Flash-Lite 大項目優先結構化分類管線**

* 檔案路徑：`src/lib/classifier/llm-parser.ts`, `src/lib/classifier/prompt.ts`  
* 依賴：T-005  
* 執行內容：  
  * 使用 `generateObject` 搭配 Zod Schema 定義輸出規格：  
    * `merchant_name`: 字串  
    * `amount_minor`: 整數  
    * `confidence_score`: 0.0 至 1.0  
    * `suggested_expense_category`: 科目代號  
    * `is_split_candidate`: 布林值  
  * 採「大項目優先」策略：不強迫猜測模糊子類別，能明確歸屬主類即入帳；針對網購平台（如蝦皮、PChome、momo）等綜合電商，強制分流至 NEEDS\_REVIEW 佇列。  
* 完成定義（DoD）：輸入測試簡訊文本，LLM 穩定回傳合規 JSON 物件，信心度低於 0.85 者需正確標註。

## **T-016：實作 POST /api/v1/ingest 與 POST /api/v1/ingest/merge 端點**

* 檔案路徑：`src/app/api/v1/ingest/route.ts`  
* 依賴：T-010, T-013, T-014, T-015  
* 執行內容：  
  * 建立完整串接端點：Bearer 檢驗 \-\> 冪等性比對 \-\> 規則引擎快取比對。  
  * 未命中快取時，分流至 Vercel AI SDK 進行推論。  
  * 信心度分流邏輯：  
    * 信心度 \>= 0.85 且科目明確：寫入交易，狀態設為 `POSTED`。  
    * 信心度 \< 0.85 或缺科目：寫入交易，狀態設為 `NEEDS_REVIEW`。  
  * 新增 `POST /api/v1/ingest/merge` 端點：支援審核箱手動合併兩筆通知為單一交易（保留互補欄位與分錄對應）。  
* 完成定義（DoD）：使用 cURL 分別測試「高信心刷卡簡訊」與「模糊字串」，前者進 POSTED，後者進 NEEDS\_REVIEW。

# **Phase 3：PWA 介面與核心財務工作流**

## **T-017：建立應用佈局與離線狀態提示列**

* 檔案路徑：`src/app/layout.tsx`, `src/components/layout/OfflineBanner.tsx`  
* 依賴：T-002, T-004  
* 執行內容：  
  * 實作響應式佈局架構（支援 PWA Safe Area 邊界設定）。  
  * 實作 `OfflineBanner` 元件，透過 `navigator.onLine` 監聽網路連線變化。  
* 完成定義（DoD）：於瀏覽器離線模式下，畫面頂端即時彈出低飽和度離線警示條。

## **T-018：實作 Money Manager 三欄資產負債看板、多維度視圖與帳戶分組**

* 檔案路徑：`src/app/(dashboard)/page.tsx`, `src/components/dashboard/NetWorthSummary.tsx`  
* 依賴：T-006, T-010  
* 執行內容：  
  * 頂部常態展示三欄「資產 / 負債 / 淨總額」，並支援「日 / 週 / 月 / 總計 / 行事曆」多維度視圖切換。  
  * 依帳戶型態分組展示（現金、銀行、信用卡額度進度條、借貸），並遵循 include\_in\_total 計算總額。  
  * 標註尚未對帳或待審核交易數量通知徽章。  
* 完成定義（DoD）：頁面載入時間在 200ms 內，數據與底層 accounts 資料表精確相符。

## **T-019：實作 Needs Review 審核箱（大項目/子項目切換、備忘補寫與商家規則記憶）**

* 檔案路徑：`src/app/(dashboard)/review/page.tsx`, `src/components/review/ReviewCard.tsx`  
* 依賴：T-016  
* 執行內容：  
  * 列出所有 `status === 'NEEDS_REVIEW'` 的交易清單。  
  * 畫面左側顯示原始文字 Payload 與 AI 推論佐證，支援並排顯示跨通路疑似重複通知，提供「合併為同一筆」vs「分開記為兩筆」快捷比對。  
  * 提供一鍵快速修改大類/子類，以及「核准過帳」與「記住此商家規則（自動插入 merchant\_rules）」按鈕。  
* 完成定義（DoD）：點擊核准後，交易狀態由 `NEEDS_REVIEW` 轉為 `POSTED`，對應科目餘額即時變動。

## **T-020：實作明細頁一鍵「轉 AR」（全額轉帳 / 部分拆帳）與快速記帳抽屜**

* 檔案路徑：`src/components/transactions/QuickExpenseModal.tsx`, `src/components/transactions/SplitArForm.tsx`  
* 依賴：T-010, T-012  
* 執行內容：  
  * 開發行動端優化的數字小鍵盤與支出輸入表單。  
  * 於交易明細與快速記帳提供一鍵「轉 AR」切換：支援「全額代墊轉帳（純 AR 轉帳）」與「部分拆帳」雙模式：  
    * 借方：`Expense:Personal`（個人負擔金額）  
    * 借方：`Asset:AR:Counterparty`（代墊應收款）  
    * 貸方：`Asset:Cash` 或 `Liability:CreditCard`（支付全額）  
* 完成定義（DoD）：送出表單後，拆帳產生的 Journal Entries 總和為 0，且同步建立狀態為 OPEN 的 ar\_records 關聯紀錄。

## **T-021：實作專屬「AR 沖銷看板」（依對象分組、勾選項目 \+ 選收款帳戶一鍵平帳）**

* 檔案路徑：`src/app/(dashboard)/receivables/page.tsx`, `src/components/receivables/SettleArModal.tsx`  
* 依賴：T-012, T-020  
* 依對象（Counterparty）群組列出目前所有狀態為 OPEN 的應收未結項目，展示明細與累計金額。  
  * 支援勾選多筆未結項次，一鍵產生加總的「AR \-\> 收款帳戶」沖銷轉帳交易：  
    * 借方：`Asset:Bank` 或 `Asset:Cash`（實際收回金額）  
    * 貸方：`Asset:AR:Counterparty`（銷除代墊款）  
* 完成定義（DoD）：執行勾選沖銷後，被選取的 ar\_records 狀態更新為 SETTLED 並回填 settled\_transaction\_id，收款帳戶資產與 AR 餘額即時更新。

## **T-022：實作信用卡帳期、分期進度、週期交易與貸款試算管理頁**

* 檔案路徑：`src/app/(dashboard)/credit-cards/page.tsx`, `src/components/cards/CycleOverview.tsx`  
* 依賴：T-009, T-010, T-011  
* 執行內容：  
  * 依每張卡片的 `closing_day` 與 `payment_due_day` 切分消費記錄。  
  * 視覺化展示「已出帳待繳金額」與「本期未出帳累積金額」。  
* 完成定義（DoD）：點擊不同月份週期，分頁精確切換歸屬消費項目且金額加總正確。

## **T-023：實作 IndexedDB 離線佇列與背景重放同步**

* 檔案路徑：`src/lib/offline/sync-queue.ts`, `src/lib/offline/db.ts`  
* 依賴：T-004, T-020  
* 執行內容：  
  * 使用 IndexedDB 作為本機離線交易佇列容器。  
  * 網路離線時，快速記帳寫入 IndexedDB 並標註待同步狀態。  
  * 網路連線恢復時（`window.addEventListener('online')`），背景自動依序發送重放請求至後端寫入事務。  
* 完成定義（DoD）：離線狀態建立 3 筆交易，網路恢復後自動重放清空佇列，後端資料庫確認 3 筆皆正確入庫且無重疊衝突。

# **Phase 4：Money Manager .xlsx 歷史遷移工具與生產佈署**

## **T-024：實作 Money Manager 12 欄 .xlsx 一次性轉換與匯入工具（CLI 腳本 \+ 網頁精靈）**

* 檔案路徑：`scripts/import-money-manager.ts`, `src/lib/importers/money-manager-xlsx.ts`, `src/app/(dashboard)/settings/import/page.tsx`  
* 依賴：T-003, T-010, T-012  
* 執行內容：  
  * 使用 SheetJS 解析 Money Manager 12 欄 `.xlsx`；提供 CLI 一鍵執行腳本（`pnpm import:mm`）與網頁拖放預覽精靈（解析統計總筆數、帳戶數、分類數）。  
  * 將同時間相同金額成對出現的「轉帳到」與「轉帳入」自動配對合併為單筆雙腳（Two-legged）轉帳交易，消除重複入帳。  
  * 自動辨識 AR 代墊虛擬帳戶，依備忘欄位的 `x`（未清）與 `v`（已結清）標記自動轉入 `ar_records`（`OPEN` / `SETTLED`）。  
* 完成定義（DoD）：成功執行 CLI 與網頁匯入真實歷史 12 欄 .xlsx，成對轉帳還原率 100%，AR 狀態無遺漏還原，資產負債總額平帳驗證無誤。

## **T-024B：實作通用格式備份引擎、Google Drive 自動排程上傳與一鍵還原（Universal Backup & Restore）**

* 檔案路徑：`src/lib/backup/exporter.ts`, `src/lib/backup/restorer.ts`, `src/lib/backup/gdrive-uploader.ts`, `src/app/api/v1/backup/route.ts`, `src/app/(dashboard)/settings/backup/page.tsx`  
* 依賴：T-003, T-010, T-024  
* 執行內容：  
  * 實作通用格式匯出引擎：將各標準資料表匯出為 `CSV + manifest.json + dump.sql` 並打包為 `.zip` 檔案。  
  * 產生人類可直接閱讀的扁平化 `.xlsx` 總帳報表，利於手動檢視與離線對帳。  
  * 串接 Google Drive API 自動上傳備份至指定資料夾，並搭配 Vercel Cron 排程執行每日自動備份。  
  * 實作一鍵還原精靈：支援上傳 `.zip` 備份包，驗證校驗碼（Checksum）後執行資料庫原子清空與全量重建還原。  
* 完成定義（DoD）：執行匯出後產出可被 Excel/SQLite 直接開啟的通用檔案並成功上傳至 Google Drive；清空測試資料庫後透過 `.zip` 一鍵還原，所有帳戶餘額與 AR 狀態 100% 一致。

## **T-025：免費雲端部署（Vercel \+ Turso）與 Google Drive 自動備份排程及 iOS 捷徑實機驗證**

* 檔案路徑：`.github/workflows/deploy.yml`, `docs/shortcuts-setup.md`  
* 依賴：T-016, T-024, T-024B  
* 執行內容：  
  * 完成 Vercel 專案設定與 Turso (libSQL) 資料庫連線配置，確保處於永久免費額度內，並驗證 Google Drive 自動備份排程運作。  
  * 匯入並配置 iOS 捷徑（自動擷取通知傳送至 `POST /api/v1/ingest`），驗證端到端：實機觸發推播 \-\> 捷徑送出 \-\> 雙層去重與互補合併 \-\> PWA 審核箱呈現。  
* 完成定義（DoD）：真實 iOS 設備刷卡通知能於 3 秒內自動送入 LedgerFlow 系統，資料正確入庫。

---

# **Phase 5：自動記帳來源與待串接清單（Automation Backlog）**

本清單追蹤實際日常使用的各通路自動記帳來源設定進度（iOS 捷徑 / 規則 / 去重 / 外部整合），完成一項即可勾選。

## **T-026：各銀行與電子支付通知自動記帳規則設定**

- [ ] **Richart App 通知**（含台新信用卡消費與 Richart 帳戶收付款通知；`source: richart`）
- [ ] **DAWHO（大戶）App 通知**（含永豐大戶信用卡消費與帳戶收付款通知；`source: dawho`）
- [ ] **LINE Pay 通知**（須驗證與 Richart / DAWHO 信用卡通知的跨通路去重與互補合併；`source: line_pay`）
- [ ] **LINE Bank 收付款通知**（`source: line_bank`）
- [ ] **中國信託 App 收付款通知**（`source: ctbc`）
- [ ] **LINE Pay Money 送到 LINE App 的通知**（含乘車碼扣款通知；`source: line_pay_money`）

## **T-027：發票存摺 MCP 串接研究與整合**

- [ ] **研究並串接發票存摺開放 MCP**：確認發票存摺 MCP 提供的資料格式與驗證方式，評估自動匯入消費明細、商家品項與輔助分類，並與信用卡／電子支付通知做去重對帳。


