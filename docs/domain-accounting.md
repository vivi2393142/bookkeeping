# **DOMAIN-ACCOUNTING.md**

本文件定義核心會計引擎（Core Accounting Engine）、代墊款（AR）業務追蹤模組、三大金融工具（信用卡與分期、週期性交易、貸款）以及 Money Manager 12 欄歷史資料（.xlsx 架構）匯入映射規範。領域模型採用標準複式簿記（Double-Entry Bookkeeping）為底層核心，同時精準對齊 Money Manager 的實務使用習慣與兩層分類彈性。

# **1\. 核心資料模型（Database Schema Specification）**

以下採用相容 SQLite (Turso / libSQL) 與標準 ANSI SQL 之通用資料結構規範，主鍵與外鍵採用 TEXT (UUIDv4 字串)、金額採用 INTEGER (整數子單位 Minor Units，確保精度與無浮點誤差)、時間採用 TEXT (ISO-8601 UTC 字串)、複雜結構採用 TEXT (JSON 字串)，確保本機單檔 SQLite 與雲端 Turso 100% 互通且不依賴特定資料庫專有語法。

## **1.1 資料表結構定義**

```sql
-- 1. 帳戶與兩層分類樹 (Accounts - 支援兩層架構，可直接記在主項目)
-- type: 'ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'
-- subtype: 'CASH', 'BANK', 'CREDIT_CARD', 'LOAN', 'RECEIVABLE', 'INVESTMENT'
CREATE TABLE accounts (
    id TEXT PRIMARY KEY, -- UUIDv4 字串
    parent_id TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT, -- 兩層分類樹：NULL 為大項目（主項目），有值為子項目
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY')),
    subtype TEXT NULL CHECK (subtype IN ('CASH', 'BANK', 'CREDIT_CARD', 'LOAN', 'RECEIVABLE', 'INVESTMENT')),
    currency TEXT NOT NULL DEFAULT 'TWD',
    include_in_total INTEGER NOT NULL DEFAULT 1 CHECK (include_in_total IN (0, 1)), -- 是否計入頂部總資產概覽 (布林)
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    sort_order INTEGER NOT NULL DEFAULT 0,
    metadata TEXT NOT NULL DEFAULT '{}', -- JSON 字串
    created_at TEXT NOT NULL DEFAULT (DATETIME('now')), -- ISO-8601 UTC
    updated_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

-- 2. 信用卡設定表 (Credit Card Configs)
CREATE TABLE credit_card_configs (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    credit_limit INTEGER NOT NULL CHECK (credit_limit >= 0),
    statement_closing_day INTEGER NOT NULL CHECK (statement_closing_day BETWEEN 1 AND 31),
    payment_due_day INTEGER NOT NULL CHECK (payment_due_day BETWEEN 1 AND 31),
    auto_debit_account_id TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    auto_debit_enabled INTEGER NOT NULL DEFAULT 0 CHECK (auto_debit_enabled IN (0, 1))
);

-- 3. 信用卡分期付款主檔 (Installment Plans)
CREATE TABLE installment_plans (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    total_amount INTEGER NOT NULL CHECK (total_amount > 0),
    total_periods INTEGER NOT NULL CHECK (total_periods > 1),
    current_period INTEGER NOT NULL DEFAULT 1,
    period_amount INTEGER NOT NULL CHECK (period_amount > 0),
    first_period_amount INTEGER NOT NULL CHECK (first_period_amount > 0), -- 包含尾差調整之首期金額
    start_date TEXT NOT NULL, -- YYYY-MM-DD
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

-- 4. 貸款設定表 (Loan Configs)
-- amortization_type: 'INSTALLMENT', 'EQUAL_PRINCIPAL', 'REVOLVING'
CREATE TABLE loan_configs (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    principal_amount INTEGER NOT NULL CHECK (principal_amount > 0),
    annual_interest_rate REAL NOT NULL CHECK (annual_interest_rate >= 0), -- 年利率數值 (例如 0.0215 代表 2.15%)
    amortization_type TEXT NOT NULL DEFAULT 'INSTALLMENT' CHECK (amortization_type IN ('INSTALLMENT', 'EQUAL_PRINCIPAL', 'REVOLVING')),
    billing_day INTEGER NOT NULL CHECK (billing_day BETWEEN 1 AND 31),
    linked_payment_account_id TEXT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    total_periods INTEGER NOT NULL CHECK (total_periods > 0)
);

-- 5. 週期性交易規則表 (Recurring Rules)
-- frequency: 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'
CREATE TABLE recurring_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY')),
    interval_value INTEGER NOT NULL DEFAULT 1,
    day_of_month INTEGER NULL CHECK (day_of_month BETWEEN 1 AND 31),
    day_of_week INTEGER NULL CHECK (day_of_week BETWEEN 1 AND 7),
    auto_post INTEGER NOT NULL DEFAULT 0 CHECK (auto_post IN (0, 1)),
    template_payload TEXT NOT NULL, -- 預設分錄範本 JSON 字串
    last_run_at TEXT NULL,
    next_run_at TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

-- 6. 對手方 / 代墊對象表 (Counterparties)
CREATE TABLE counterparties (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE, -- 例如：力萱、球友
    notes TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

-- 7. 核心交易表記錄頭 (Transactions)
-- status: 'POSTED', 'NEEDS_REVIEW', 'DRAFT'
-- source: 'MANUAL', 'IOS_SHORTCUT', 'RECURRING', 'IMPORT_XLSX'
CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    posted_at TEXT NOT NULL, -- ISO-8601 UTC
    description TEXT NOT NULL,
    memo TEXT NULL,
    tags TEXT NOT NULL DEFAULT '[]', -- 標籤 JSON 字串陣列
    status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'NEEDS_REVIEW', 'DRAFT')),
    source TEXT NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'IOS_SHORTCUT', 'RECURRING', 'IMPORT_XLSX')),
    raw_payload TEXT NULL, -- 原始請求或來源 JSON 字串
    created_at TEXT NOT NULL DEFAULT (DATETIME('now')),
    updated_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

-- 8. 會計分錄明細行 (Journal Entries)
CREATE TABLE journal_entries (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
    amount INTEGER NOT NULL, -- 原幣金額子單位整數
    currency TEXT NOT NULL DEFAULT 'TWD', -- 原幣幣別
    exchange_rate REAL NOT NULL DEFAULT 1.0, -- 鎖定匯率 (浮點數)
    base_amount_minor INTEGER NOT NULL, -- 本幣金額子單位整數 (有符號：借方正數、貸方負數，交易內加總必須為 0)
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);

-- 9. 輕量代墊款關聯表 (AR Records - 不破壞底層標準複式分錄)
-- status: 'OPEN', 'SETTLED'
CREATE TABLE ar_records (
    id TEXT PRIMARY KEY,
    journal_entry_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id) ON DELETE CASCADE, -- 掛在產生 AR 的分錄上
    counterparty_id TEXT NOT NULL REFERENCES counterparties(id) ON DELETE RESTRICT,
    original_amount INTEGER NOT NULL CHECK (original_amount > 0),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SETTLED')), -- OPEN 為待結清，SETTLED 為已沖銷結案
    settled_transaction_id TEXT NULL REFERENCES transactions(id) ON DELETE SET NULL, -- 沖銷回款交易 ID
    settled_at TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (DATETIME('now'))
);
```

# **2\. 領域規則與演算法（Domain Rules & Algorithms）**

## **2.1 規則一：複式簿記恆等式與正負號約定**

系統嚴格遵循會計恆等式：  
資產 \+ 費用 \= 負債 \+ 權益 \+ 收入  
在底層實作中，所有分錄明細（journal\_entries）統一使用帶正負號之有符號整數（Signed Integer）：借方為正數（+Amount），貸方為負數（-Amount）。每一筆交易中所有分錄行之本幣金額（base\_amount\_minor）代數和必須嚴格等於 0。

## **2.2 典型分錄範例（5 種場景）**

1\. 一般刷卡消費（例如餐廳消費 1,200 元）：  
借：EXPENSE:食（+1,200）  
貸：LIABILITY:台新@GoGo（-1,200）  
代數和：+1200 \+ (-1200) \= 0

2\. 全額代墊轉帳（例如幫力萱代刷門票 2,000 元）：  
借：ASSET:AR（+2,000）\[掛載 ar\_record: 力萱, 2000, OPEN\]  
貸：LIABILITY:台新@GoGo（-2,000）  
代數和：+2000 \+ (-2000) \= 0

3\. 部分拆帳轉 AR（例如聚餐刷卡 1,200 元，個人 400 元，球友代墊 800 元）：  
借：EXPENSE:食（+400）  
借：ASSET:AR（+800）\[掛載 ar\_record: 球友, 800, OPEN\]  
貸：LIABILITY:台新@GoGo（-1,200）  
代數和：+400 \+ (+800) \+ (-1200) \= 0

4\. AR 沖銷回款（例如球友轉帳 800 元至 Richart 還款）：  
借：ASSET:台新Richart（+800）  
貸：ASSET:AR（-800）  
代數和：+800 \+ (-800) \= 0（同時將原 OPEN 的 ar\_record 更新為 SETTLED 並綁定此交易 ID）

5\. 貸款本息均攤拆息（例如每月本息 25,000 元，其中本金 20,000 元，利息 5,000 元）：  
借：LIABILITY:房貸本金（+20,000）  
借：EXPENSE:利息費用（+5,000）  
貸：ASSET:銀行存款（-25,000）  
代數和：+20000 \+ (+5000) \+ (-25000) \= 0

## **2.3 信用卡週期演算法、自動扣款與分期邏輯**

1\. 結帳日月末溢位截斷演算法（TypeScript 實作）：

```ts
/**
 * 計算指定交易日期所屬之帳單結帳日與繳款日（含月末截斷保護）
 */
export function calculateCreditCardDates(
  transactionDate: Date,
  closingDay: number,
  dueDay: number
): { statementDate: Date; paymentDueDate: Date } {
  const year = transactionDate.getFullYear();
  const month = transactionDate.getMonth(); // 0-indexed

  // 當月最後一天
  const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
  const actualClosingDayThisMonth = Math.min(closingDay, daysInCurrentMonth);
  const currentMonthClosingDate = new Date(year, month, actualClosingDayThisMonth);

  let statementYear = year;
  let statementMonth = month;

  if (transactionDate > currentMonthClosingDate) {
    // 超過當月結帳日，歸入下期
    statementMonth += 1;
    if (statementMonth > 11) {
      statementMonth = 0;
      statementYear += 1;
    }
  }

  const daysInStmtMonth = new Date(statementYear, statementMonth + 1, 0).getDate();
  const statementDate = new Date(statementYear, statementMonth, Math.min(closingDay, daysInStmtMonth));

  // 計算繳款日（通常為結帳次月指定日，若 dueDay > closingDay 則為當月）
  let dueYear = statementYear;
  let dueMonth = statementMonth;
  if (dueDay <= closingDay) {
    dueMonth += 1;
    if (dueMonth > 11) {
      dueMonth = 0;
      dueYear += 1;
    }
  }
  const daysInDueMonth = new Date(dueYear, dueMonth + 1, 0).getDate();
  const paymentDueDate = new Date(dueYear, dueMonth, Math.min(dueDay, daysInDueMonth));

  return { statementDate, paymentDueDate };
}
```

2\. Auto-debit 自動扣款觸發邏輯：每日排程掃描 credit\_card\_configs 中 auto\_debit\_enabled \= TRUE 之帳戶。當今日日期等於 payment\_due\_day（考量月份截斷）時，結算上一期已出帳且未繳餘額，自動產生扣款轉帳交易：「借：LIABILITY:信用卡 (+應繳金額) / 貸：ASSET:扣款帳戶 (-應繳金額)」，並標記 source 為 RECURRING。  
3\. 分期付款按期入帳與尾差處理：分期建立時計算每期基數 period\_amount \= floor(total\_amount / total\_periods)。首期金額 first\_period\_amount \= period\_amount \+ (total\_amount \- period\_amount \* total\_periods)，尾差全數併入首期吸收。每期帳單結帳日時自動過帳當期分期分錄：「借：EXPENSE:費用類別 (+當期金額) / 貸：LIABILITY:信用卡 (-當期金額)」，並將 installment\_plans 的 current\_period 累加，直至總期數屆滿結案。

## **2.4 規則四：Money Manager 12 欄 .xlsx 匯入映射規範**

針對 12 欄匯入檔（欄位依序為：定期、資產、類別、子類別、內容、NTD、收入/支出、標籤、備忘錄、金額、貨幣、資產2）：  
1\. 雙資產欄位映射：第 2 欄「資產」與第 12 欄「資產2」分別對應轉帳來源帳戶與目標帳戶。  
2\. 成對轉帳合併去重：以 \[時間戳記, 金額\] 為鍵值對。當出現一筆「轉帳到」（來源 A 到 B）與另一筆「轉帳入」（目標 B 來自 A）時，系統自動將其聚合為單一 transaction，包含兩筆配對分錄：「借：B (+金額) / 貸：A (-金額)」，完全消除傳統雙表記錄之重複資料。  
3\. AR 代墊標記自動解析：若交易涉及 AR（應收帳款）帳戶，解析「內容」字首：若開頭為 'x'（例如「x力萱 聚餐」），判定為未結案代墊款，建立 ar\_record 並設定 status 為 OPEN；若開頭為 'v'，判定為已結案沖銷款，設定 status 為 SETTLED。其餘文字自動正規化去除標記，抽取為 counterparty 名稱及交易說明。

## **2.5 規則五：通用格式自動備份與全量還原規範（Universal Backup & Restore）**

為徹底避免系統被單一資料庫或軟體架構鎖定，系統提供三種互補的通用備份產物，打包為單一壓縮檔 ledgerflow-backup-YYYY-MM-DD.zip 並自動排程同步至 Google Drive：  
1\. 標準可移植表格組（tables/\*.csv \+ manifest.json）：系統涵蓋之所有實體資料表（accounts, credit\_card\_configs, installment\_plans, loan\_configs, recurring\_rules, counterparties, transactions, journal\_entries, ar\_records, merchant\_rules）各自匯出為帶 UTF-8 BOM 之標準 CSV 檔案。隨附之 manifest.json 明確記錄 schema\_version、exported\_at、各資料表之筆數與 SHA-256 校驗雜湊碼，確保任何程式語言、分析工具或關聯式資料庫皆可精準無損解析匯入。  
2\. 人類可讀扁平總帳（ledgerflow-readable-YYYY-MM-DD.xlsx）：透過 SheetJS 引擎自動產出具備雙分頁之人類可讀活頁簿。分頁 1「交易明細總表」將關聯複式分錄攤平還原為人類易讀的直觀欄位（記帳日期、帳戶名稱、對象/交易方、大項目類別、子項目類別、金額、備註、標籤、AR 代墊結清狀態）；分頁 2「帳戶與未結代墊餘額快照」輸出資產負債結算餘額與各對象未還代墊款清單。即使未來不再使用任何記帳工具，一般使用者直接以 Microsoft Excel、Apple Numbers 或 Google Sheets 開啟即可全面檢視所有歷史財務軌跡。  
3\. 標準 SQL 轉儲（dump.sql）：產出完全符合標準 ANSI SQL 與 SQLite 語法的 CREATE TABLE 及 INSERT INTO 語句，可直接於本機 SQLite、Turso 雲端資料庫或任何主流 SQL 引擎一鍵執行重構。  
4\. 全量還原（Restore）完整性檢核：執行資料庫全量匯入與災難復原時，還原引擎必須依序執行雙重防禦檢驗：（1）校驗 manifest.json 內各 CSV 表格之 SHA-256 雜湊碼與筆數，確認檔案無損；（2）逐筆校驗所有交易之底層會計分錄恆等式，確保每筆交易之 SUM(base\_amount\_minor) \== 0。所有防禦條件確認無誤後，於單一資料庫交易（Atomic Transaction）中完整重建帳本，若有任何不合規紀錄則立即復原中斷，確保會計帳本零污染。

# **3\. 驗收場景（Acceptance Scenarios）**

本模組以 Gherkin 語法定義核心行為，涵蓋信用卡閏月結帳截斷、部分拆帳轉 AR 與批次沖銷、借貸不平衡防禦攔截、以及 Money Manager 歷史 Excel 成對轉帳合併去重。

## **場景 1：信用卡結帳日為 31 號之閏年二月末截斷**

```
Feature: 信用卡帳期歸屬與閏年月末邊界處理

  Scenario: 結帳日為 31 號之信用卡在閏年二月之消費歸屬
    Given 信用卡 "LIABILITY:玉山Pi卡" 設定結帳日為 31 號，繳款日為 15 號
    When 發生一筆交易日期為 "2024-02-29" 的刷卡消費 2500 元
    Then 系統計算該筆交易之當期結帳日應自動截斷為 "2024-02-29"
    And 該交易應歸屬為本期帳單，繳款日設定為 "2024-03-15"
    And 信用卡可用額度扣減 2500 元
```

## **場景 2：消費部分拆帳轉 AR 與 AR 看板批次一鍵沖銷**

```
Feature: AR 代墊款拆分與看板批次沖銷

  Scenario: 刷卡聚餐部分拆帳並在收款後一鍵批次沖銷
    Given 系統存在信用卡 "LIABILITY:台新@GoGo"、代墊帳戶 "ASSET:AR" 與對手方 "力萱"
    When 建立一筆總額 3000 元的刷卡消費分錄組合:
      | account            | amount | memo             |
      | EXPENSE:食         | 1000   | 個人餐費         |
      | ASSET:AR           | 2000   | 幫力萱代墊活動款 |
      | LIABILITY:台新@GoGo| -3000  | 餐廳刷卡全額     |
    Then 系統成功過帳並在 ar_records 建立代墊紀錄:
      | counterparty | original_amount | status |
      | 力萱         | 2000            | OPEN   |
    When 使用者在 AR 看板選取該筆 2000 元紀錄並指定收款至 "ASSET:台新Richart" 執行一鍵沖銷
    Then 系統自動產生沖銷分錄:
      | account            | amount |
      | ASSET:台新Richart  | 2000   |
      | ASSET:AR           | -2000  |
    And 該 ar_record 的 status 更新為 "SETTLED" 且關聯至沖銷交易 ID
```

## **場景 3：借貸不平衡防禦攔截**

```
Feature: 複式簿記平衡約束防禦

  Scenario: 試圖寫入借貸代數和不為 0 之非法分錄
    Given 使用者嘗試送出分錄明細組合:
      | account            | amount |
      | EXPENSE:生活用品   | 1000   |
      | ASSET:現金         | -900   |
    When 會計引擎驗證 base_amount_minor 借貸平衡
    Then 系統拒絕過帳並拋出 "JournalEntriesUnbalancedError"
    And 資料庫交易完全回滾，不產生任何交易或分錄紀錄
```

## **場景 4：Money Manager 12 欄 Excel 成對轉帳匯入去重**

```
Feature: Money Manager 歷史資料成對轉帳合併與標記解析

  Scenario: 匯入同一時間點的成對轉帳資料並消除重複分錄
    Given 匯入檔案包含兩筆記錄:
      | 日期             | 資產       | 收入/支出 | 內容           | 金額 | 資產2    |
      | 2024-03-10 12:00 | 台新@GoGo | 轉帳到    | x球友 羽球場租 | 800  | 應收帳款 |
      | 2024-03-10 12:00 | 應收帳款   | 轉帳入    | x球友 羽球場租 | 800  | 台新@GoGo|
    When 匯入引擎比對時間戳記與金額執行配對
    Then 系統僅產生一筆交易，分錄為 "貸：台新@GoGo 800" 與 "借：ASSET:AR 800"
    And 自動將 "x球友" 解析為對手方 "球友" 並建立 status 為 "OPEN" 之代墊紀錄
    And 交易內容正規化為 "羽球場租"
```

