# **LedgerFlow**

## **AI-Driven Double-Entry PWA Bookkeeping System**

LedgerFlow 是一套專為個人與自由工作者設計的現代化記帳架構。它結合了嚴謹的複式簿記（Double-Entry Bookkeeping）核心原則、輕量級大型語言模型（LLM）的語意分析能力，以及兼具跨平台免審查特性的 Mobile-First PWA 介面。系統支援透過 iOS Shortcuts 自動化直接觸發 Webhook API，以極簡、無摩擦的體驗取代傳統繁瑣的收支記帳工具（如 Money Manager）。

# **1\. 專案核心哲學與架構概述**

傳統記帳 App 多採用單式記帳或偽分類機制，無法清晰反映真實的資產淨值流動、信用卡負債延遲清償、代墊拆帳追蹤與多幣別匯率變動。LedgerFlow 的設計根植於以下三大核心哲學：

* **嚴謹的複式簿記核心（Double-Entry Accounting Precision）**  
  所有交易均遵循會計恆等式 `資產 (Assets) = 負債 (Liabilities) + 業主權益 (Equity)`。每筆紀錄均以兩筆以上的借貸分錄（Debit / Credit）呈現，將收支本質劃分為五大要素：資產（Assets）、負債（Liabilities）、權益（Equity）、收入（Income）、費用（Expenses）。額外引入「應收帳款（Accounts Receivable, AR）」科目，解決朋友聚餐拆帳、代墊報銷等款項流動問題。  
* **Mobile-First PWA 與無摩擦自動化管線**  
  無需申請 Apple Developer 帳號與等待 App Store 審查。前端採用 Progressive Web App (PWA) 標準，提供原生級的手勢操作與離線快取支援；後端提供標準 RESTful Webhook API，搭配 iOS 捷徑（Shortcuts）與自動化（Automations），於收到刷卡推播或 Apple Pay 扣款時自動於背景拋轉記帳資料。  
* **邊緣/輕量級 LLM 智慧解析與分類**  
  整合低成本、超低延遲的語言模型（如 Gemini Flash-Lite 或 GPT-4o-mini），即時將銀行簡訊、消費通知或電子發票載具的 raw text 自動解構成符合系統科目表的 JSON 記帳結構，並附加信心水準指標（Confidence Score）。

# **2\. 目錄架構與文件協同工作流**

本專案採用結構化的專案規格文件作為軟體系統的單一信任來源（Single Source of Truth, SSOT），落實模組化規格隔離、Invariants 不可變原則、Gherkin 驗收場景與原子任務清單，以便工程師與 AI 編程代理（如 Cursor, Claude Code, Windsurf）進行精準無縫的協同作業。

## **2.1 目錄地圖**

```
ledgerflow/
├── README.md                      # 專案總覽、架構與快速上手指引
├── PRD.md                         # 產品需求文件與業務邊界說明
├── ARCHITECTURE.md                # 專案總體技術棧、架構風格、編碼與型別規範
├── DOMAIN-ACCOUNTING.md           # 複式簿記科目樹、借貸規則與交易平衡驗證規範
├── API-INGEST.md                  # 記帳 Webhook Ingest API 與 LLM 解析流程定義
├── UI-PWA.md                      # 行動優先 PWA 設計系統、離線快取與手勢互動規範
├── TASKS.md                       # 原子任務清單、驗收測試標準（Gherkin）與開發進度追蹤
├── src/
│   ├── app/                       # Next.js App Router 頁面與 API Routes
│   ├── components/                # UI 元件與 Mobile PWA 設計系統
│   ├── lib/                       # 核心共用庫（會計引擎、LLM Client、DB Client）
│   └── server/                    # 領域服務、驗證邏輯與資料庫存取層
└── prisma/                        # 資料庫 Schema 與遷移腳本
```

## **2.2 AI Coding Agents 協同作業指引**

AI 代理在讀取專案與實作功能時，必須嚴格依照以下順序執行：

* **Step 1：架構與上下文初始化**  
  優先研讀 `ARCHITECTURE.md`，掌握總體技術棧規範（TypeScript 嚴格模式、Tailwind Tokens、ORM 慣例與全域錯誤處理模式）。  
* **Step 2：領域邊界查核與不可變原則（Invariants）確認**  
  針對涉及的特定模組查核對應規格文件（如修改複式分錄時查核 `DOMAIN-ACCOUNTING.md`；修改拋轉管線時查核 `API-INGEST.md`；調整介面與離線功能時查核 `UI-PWA.md`），恪守各模組不可變核心原則作為業務邏輯的最高仲裁依據。  
* **Step 3：原子任務實作與 Gherkin 驗收驗證**  
  參考 `TASKS.md` 中的原子任務拆解，並以其中定義的 Gherkin 驗收場景撰寫測試與檢驗功能，確認所有驗收條件通過後再完成變更。

# **3\. 系統核心功能矩陣**

| 功能模組 | 技術實現機制 | 會計與業務價值 |
| :---- | :---- | :---- |
| **金融工具引擎 (Instruments)** | 支援信用卡結帳日/繳款日計算、自動扣繳連動科目；貸款攤提引擎（本息/本金均攤與利息費用分攤）；多幣別（TWD/USD/JPY）現值重估。 | 精準反映未來現金流流出時間點，杜絕信用卡消費在繳費時才被視為支出的單式記帳盲區。 |
| **零摩擦 AI 攝入管線 (Ingestion)** | iOS 捷徑觸發 `POST /api/v1/ingest`，由 LLM 解析交易金額、商戶、幣別並指派科目；低於閥值者送入待審佇列（Review Queue）。 | 實現「消費即完成記帳」，無須手動啟動 App，並確保髒資料在進入核心總帳（General Ledger）前被人工審核。 |
| **代墊與拆帳引擎 (AR Split)** | 單鍵將指定支出（Expense）拆分並借記（Debit）至 `資產: 應收帳款: 對象`；後續轉帳或現金還款時自動進行平帳對沖（Reconciliation）。 | 清楚分離個人真實消費與暫時代墊款項，防止月度支出報表因朋友代購或聚餐墊款而虛增。 |

# **4\. 本地開發環境設置 (Quickstart)**

## **4.1 前置需求**

* Node.js 20.x 或以上版本  
* PostgreSQL 15+（亦可選用 SQLite 或 Turso 進行本機邊緣測試）  
* Google Gemini API Key 或 OpenAI API Key

## **4.2 環境變數配置**

在專案根目錄建立 `.env.local` 檔案：

```
# Database Connection (Prisma)
DATABASE_URL="postgresql://postgres:password@localhost:5432/ledgerflow?schema=public"

# AI Inference Pipeline
LLM_PROVIDER="gemini" # or "openai"
LLM_API_KEY="your-gemini-or-openai-api-key"

# Ingest Webhook Authentication
API_BEARER_TOKEN="generate-a-high-entropy-secret-token"

# Base Application URL
NEXT_PUBLIC_APP_URL="http://localhost:3000"
```

## **4.3 依賴安裝與啟動**

* 安裝專案相依套件：  
  `npm install`  
* 同步資料庫結構（ORM 遷移）：  
  `npm run db:push`  
* 啟動本機開發伺服器：  
  `npm run dev`  
* 啟動本機 PWA 預覽：  
  瀏覽器開啟 `http://localhost:3000`，可利用 Chrome DevTools 開啟行動裝置模擬模式檢視 PWA 渲染表現。

# **5\. iOS Shortcut 與自動化串接藍圖**

本系統不依賴外部匯率換算中介，原生支援新台幣（TWD）及多幣別文字解析。使用者可配置「自動化」於收到指定銀行 App 推播通知時背景執行。

## **5.1 捷徑工作流設定步驟**

* **觸發條件設定**  
  開啟 iOS「捷徑」App，切換至「自動化」分頁，新增「個人自動化操作」；選擇「App」或「訊息/通知」，勾選常用銀行 App（如玉山 Wallet、國泰 CUBE、LINE Pay 等），觸發時機設為「收到通知時立即執行」。  
* **截取通知內容**  
  加入「取得通知的詳細資訊」動作，將「通知文字」與「通知標題」綁定為輸入變數。  
* **組合 HTTP 請求內容**  
  加入「取得 URL 內容」動作，進行以下參數設定：  
  * **URL**: `https://your-domain.com/api/v1/ingest`  
  * **Method**: `POST`  
  * **Headers**:  
    * `Content-Type`: `application/json`  
    * `Authorization`: `Bearer YOUR_CONFIGURED_API_BEARER_TOKEN`  
  * **Request Body**:

```
{
  "rawText": "截取的通知文字",
  "source": "iOS_Automation",
  "currencyHint": "TWD",
  "timestamp": "目前日期與時間"
}
```

* **回傳結果處理**  
  後端接收到請求後，將同步或非同步回傳狀態。若信心水準大於 0.85，自動入帳至指定科目；若信心水準偏低，回傳 `status: "queued_for_review"`，使用者於下一次開啟 LedgerFlow PWA 時即可於待審頁面一鍵確認。

