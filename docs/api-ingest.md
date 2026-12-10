# **API-INGEST.md 規格書**

本規格書定義自動化記帳系統之後端資料擷取介面（Ingestion Webhook API）及雙層去重與資訊互補合併架構，並提供 iOS 捷徑（Shortcuts）自動化即時觸發藍圖。

# **1\. 端點總覽與認證架構 (Endpoint Overview & Authentication)**

系統提供 RESTful Webhook 介面，排除具數小時延遲的財政部電子發票載具，專注於 iOS 捷徑交易自動化、Apple Pay 即時感應、電子支付與各銀行推播通知之高即時性結構化記帳整合。

## **1.1 支援端點列表**

| HTTP 方法 | 路徑 | 說明 | 適用情境 |
| :---- | :---- | :---- | :---- |
| `POST` | `/api/v1/ingest` | 單筆即時消費攝取 Webhook | Apple Pay、LINE Pay、街口支付、LINE Pay Money、各銀行推播 |
| `POST` | `/api/v1/ingest/merge` | 待審箱手動合併或拆分端點 | 使用者手動合併跨通路疑似重複交易，或拆解被誤判之同額交易 |
| `GET` | `/api/v1/accounts/summary` | 輕量化帳戶與近期餘額摘要 | iOS 小工具 (Widgets)、捷徑選單快顯、當日開銷速覽 |

## **1.2 認證與防重放機制 (Authentication & Idempotency)**

所有端點均需於 HTTP 標頭提供專屬 API Token 進行身分驗證。為落實零付費外部依賴，系統完全摒棄付費 Redis 快取，去重與防重放邏輯全部透過 PostgreSQL 原生索引表（含唯一約束與複合部分索引）執行：

* `Authorization: Bearer <API_TOKEN>`：用於驗證使用者身份與租戶隔離。  
* `X-Idempotency-Key: <UUIDv4>`（可選但建議）：冪等性金鑰。由 iOS 捷徑端生成，於 PostgreSQL 的專屬冪等記錄表中受唯一性約束保護（60 秒內直接回傳已快取之分錄結果）。  
* **PostgreSQL 原生索引防重放機制**：若客戶端未提供 `X-Idempotency-Key`，後端計算 `SHA-256(source + normalized_raw_text + amount_minor + time_bucket_10m)` 雜湊值，直接寫入 PostgreSQL 設有唯一約束的暫存記錄表。利用資料庫事務與原子衝突跳過（ON CONFLICT DO NOTHING）判定重複，無須租用額外快取服務。

---

# **2\. 雙層去重與資訊互補合併 (Cross-Channel Deduplication & Enrichment)**

在台灣常見的情境中，當使用者以 Apple Pay、LINE Pay 或街口支付綁定信用卡消費時，手機端會同時觸發兩條推播：

* **電子錢包推播**：具備極精準的商家門市名稱與明確用途，但無法得知背後扣款信用卡的真實帳戶卡號。  
* **發卡銀行推播**：具備精確的信用卡別或末四碼，但商家常顯示為代理收單字樣（如「連加\*商店」、「街口電子支付」），難以直接分類。

為徹底解決重覆記帳並自動整合雙方優勢，系統建立雙層去重過濾機制：

## **2.1 第一層：同來源精準冪等性 (Exact Idempotency)**

同通路重送相同原文與金額時，後端藉由 PostgreSQL 唯一索引 `SHA-256(source + normalized_raw_text + amount_minor + time_bucket_10m)` 進行攔截，直接判定為精準重複並回傳 HTTP 200 OK（`status: "DUPLICATE"`），避免產生重複分錄流水。

## **2.2 第二層：跨通路資訊互補合併 (Cross-Channel Enrich & Merge)**

針對「電子支付/Apple Pay 推播」與「發卡銀行信用卡刷卡推播」同時觸發的情境，系統查詢前後 ±3 分鐘（`timestamp ± 180s`）內、相同整數金額（`amount_minor`）且來源通道互異的既有交易進行比對：

* **情況 1：剛好命中 1 筆互補交易**：系統自動執行資訊互補合併。保留電子錢包/Apple Pay 給出的「精確商家名稱」與分類基準，同時把預設/猜測的付款帳戶更新為銀行推播指出的「精確信用卡帳戶代碼」；不產生第二筆流水，並在 `raw_payload` 保留雙邊原文稽核軌跡，第二筆請求回傳狀態 `status: "MERGED_DUPLICATE"`。  
* **情況 2：同時命中 2 筆以上同金額候選**：貫徹「不會錯比很自動還重要」核心哲學，系統拒絕自動合併。新交易直接標記為 `status: "NEEDS_REVIEW"`，附帶理由 `reasoning: "偵測到多筆同金額交易，請確認是否為重複或獨立消費"` 及關聯候選 `possible_duplicate_of`，交由使用者在待審箱中單鍵確認或拆分。

```ts
import { z } from "zod";

export const IngestSourceEnum = z.enum([
  "apple_pay",
  "line_pay",
  "jkopay",
  "line_pay_money",
  "bank_notification",
  "manual_shortcut",
]);

export const IngestRequestSchema = z.object({
  raw_text: z.string().min(1, "raw_text 不得為空字串"),
  source: IngestSourceEnum,
  currency_hint: z.string().length(3).default("TWD"),
  timestamp: z.string().datetime().nullish(),
  idempotency_key: z.string().uuid().nullish(),
  account_hint: z.string().nullish(), // 例如："台新@GoGo"、"永豐大戶"、"國泰CUBE"
});

export const IngestResponseStatusEnum = z.enum([
  "POSTED",
  "NEEDS_REVIEW",
  "DUPLICATE",
  "MERGED_DUPLICATE",
]);

export const IngestResponseSchema = z.object({
  status: IngestResponseStatusEnum,
  transaction_id: z.string().uuid().nullish(),
  merged_with_id: z.string().uuid().nullish(),
  possible_duplicate_of: z.array(z.string().uuid()).nullish(),
  parsed_data: z.object({
    merchant: z.string(),
    amount_minor: z.number().int().positive(),
    currency: z.string().length(3),
    category: z.string(), // 大項目，例如："食"、"行"、"樂"、"生活用品"、"社交"、"醫療"、"居住"
    sub_category: z.string().nullable(), // 高度明確時填入，否則為 null
    debit_account: z.string(),
    credit_account: z.string(),
    confidence_score: z.number().min(0).max(1),
    reasoning: z.string(),
  }).nullish(),
  reasoning: z.string(),
});
```

## **2.3 台幣 (TWD) 原生整數清洗規格**

為防範因台灣各銀行與支付工具推播格式差異而產生的浮點數除算異常，後端解析管線遵循嚴格清理流程：

* **Unicode NFKC 正規化**：將推播內文之全形英數字、全形空白及特殊符號統一轉為標準半形字元。  
* **多重幣別字樣剝離**：正則自動剝除 `NT$`、`新台幣`、`NT`、`元` 等前置或後綴詞。  
* **千分位逗號剔除與純整數轉換**：將數值字串中的千分位符號去除（例如 `1,490` 轉換為 `1490`），台幣最小貨幣單位以純整數 `amount_minor` 存儲，杜絕除以 100 帶來的浮點數精度損失（如 14.90 元）。

# **3\. 適度簡化的 LLM 分類管線 (Gemini 2.5 Flash-Lite 免費層級)**

為確保系統兼具高準確性與零額外營運成本，分類模組全面採用 Google Gemini 2.5 Flash-Lite 免費層級配合本地規則：

## **3.1 第一步：商家記憶快取優先比對 (Merchant Rules Match)**

收到請求後，首先比對資料庫 `merchant_rules` 記憶表。若為使用者過去曾確認過之商家全名或精準正則關鍵字（如「全聯福利中心」、「路易莎咖啡」），直接命中對應科目代碼，信心度給予 `1.0`，跳過後續 LLM 調用直接入帳（`POSTED`）。

## **3.2 第二步：Gemini 2.5 Flash-Lite 結構化分類原則**

若未命中記憶規則，系統調用 Gemini 2.5 Flash-Lite API，依循適度簡化之分類哲學進行推論：

* **大項目優先入帳（手動可控）**：LLM 接收使用者之兩層分類樹（大項目如 `食`、`行`、`樂`、`生活用品`、`社交`、`醫療`、`居住`），不強迫猜測容易誤判的細項（例如不依時間硬猜早餐/午餐/晚餐）。直接歸類至大項目且設定 `sub_category: null` 並維持高信心度入帳，待使用者需要時手動點選子項目。  
* **僅特徵高度明確時標註子項目**：僅對特定商家與交易特徵明確者拆分子類別，例如手搖飲店對應至 `食/飲料`、高鐵對應至 `行/高鐵`、捷運/公車對應至 `行/公車`。  
* **綜合電商與大賣場強制降信心度**：針對蝦皮購物、Momo、PChome、酷澎、好市多、家樂福等綜合型通路或用途模糊之交易，系統強制將信心度降至閥值以下，標記為 `status: "NEEDS_REVIEW"` 送入待審箱，杜絕模型武斷誤判。

# **4\. iOS 捷徑與自動化實作藍圖**

排除具數小時延遲的財政部發票載具，本架構專注於手機端兩大即時觸發自動化路徑：

* **路徑 A：iOS 捷徑「交易 (Apple Pay)」原生自動化**：利用 iOS 17+「錢包」原生交易觸發條件，感應結帳瞬間即時觸發，直接取得商家門市與精確交易金額。  
* **路徑 B：指定銀行與電子支付 App 推播自動化**：利用 iOS 自動化「當收到指定 App 的通知時」（支援台新 Richart、永豐大戶、中國信託、LINE Pay、街口支付），擷取通知標題與內文並轉交 Webhook。

**實務配置建議**：日常使用時，建議可「**以發卡銀行信用卡消費通知為主要觸發來源**」，如此能涵蓋所有實體與行動支付的刷卡消費，且通知來源單一、最不易產生衝突；僅針對無銀行推播的現金交易或電子支付餘額扣款（如 LINE Pay Money / 一卡通 iPASS MONEY 餘額付款）額外設定捷徑即可。同時後端仍保留第二層跨通路 ±3 分鐘同金額之資訊互補合併機制做為雙重防線，即使使用者同時啟用 Apple Pay 與發卡銀行推播，亦能精準整合而絕不重複記帳。

## **4.1 捷徑發送之 JSON Payload 範本**

```json
{
  "raw_text": "台新信用卡末4碼(5678)於13:15在 台灣高鐵 消費新台幣1,490元。",
  "source": "bank_notification",
  "currency_hint": "TWD",
  "account_hint": "台新@GoGo-5678",
  "timestamp": "2025-03-30T13:15:02+08:00",
  "idempotency_key": "c73a79c9-66bf-4632-8419-ec9ec5f110c4"
}
```

---

# **5\. Gherkin 驗收場景 (Acceptance Scenarios)**

## **場景 1：跨通路 15 秒先後抵達自動資訊互補合併 (Cross-Channel Enrichment)**

```
Feature: 跨通路雙重推播自動資訊互補合併

  Scenario: 先收到 Apple Pay 推播後 15 秒內收到台新銀行刷卡通知
    Given 系統於 14:00:00 接收到 Apple Pay 推播，raw_text 為 "全家便利商店 NT$ 85"，並已記錄為 TX-1001
    When 系統於 14:00:15 (相差 15 秒) 接收到台新銀行通知：
      """
      {
        "source": "bank_notification",
        "raw_text": "台新信用卡末4碼(5678)於14:00在全家消費85元。",
        "account_hint": "台新@GoGo-5678",
        "currency_hint": "TWD"
      }
      """
    Then 系統比對前後 3 分鐘內僅存在唯一 1 筆金額 85 元之 Apple Pay 互補交易 (TX-1001)
    And 系統自動將 TX-1001 的貸方科目補齊為 "LIAB:CC:TS_5678"
    And 第二筆請求回應 HTTP 200，且 status 為 "MERGED_DUPLICATE"
    And merged_with_id 應為 "TX-1001"
    And 資料庫中絕不新增重複分錄記錄
```

## **場景 2：2 分鐘內連續兩筆同金額消費保守進待審箱 (Conservative Duplicate Routing)**

```
Feature: 避免誤殺同金額連續消費

  Scenario: 2 分鐘內於不同通路出現兩筆相同金額但可能為真實消費
    Given 系統於 12:00:10 接收到街口支付於路易莎咖啡消費 100 元 (TX-2001)
    And 系統於 12:01:30 (相差 80 秒) 接收到 LINE Pay 於全家便利商店消費 100 元 (TX-2002)
    When 系統在 12:02:00 接收到銀行推播 "信用卡消費 100 元"
    Then 系統偵測到 ±3 分鐘內存在 2 筆候選交易 (TX-2001, TX-2002)，存在不確定性
    And 系統拒絕自動合併，回應狀態 status 為 "NEEDS_REVIEW"
    And reasoning 應為 "偵測到多筆同金額交易，請確認是否為重複或獨立消費"
    And possible_duplicate_of 陣列應包含 TX-2001 與 TX-2002 的 ID
    And 該交易送入待審箱，由使用者手動於 /api/v1/ingest/merge 確認是否合併
```

## **場景 3：TWD 金額格式正規化純整數清洗 (TWD Integer Normalization)**

```
Feature: 台幣金額正規化與整數存儲

  Scenario: 解析台灣各銀行雜亂格式並杜絕小數除算
    Given 客戶端傳送 raw_text 為 "全形字元：於１３：３０在全聯福利中心消費ＮＴ＄１，４９０元。"
    When 後端執行 Unicode NFKC 正規化與金額過濾管線
    Then parsed_data.amount_minor 必須精確轉換為整數 1490
    And 系統內絕不出現 14.90 或浮點數偏差
    And parsed_data.currency 必須為 "TWD"
    And parsed_data.merchant 必須為 "全聯福利中心"
```

