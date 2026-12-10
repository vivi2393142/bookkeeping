# MoneyLog 本機測試與雲端部署指南

## 1. 本機立即測試（無需設定任何外部服務）

本機開發預設使用單檔 SQLite（`./local.db`），且未設定 Google OAuth 時會自動以本機測試模式運行。

```bash
# 1. 初始化／同步本機資料庫（已建立可略過）
pnpm db:push

# 2. 啟動開發伺服器
pnpm dev
```

開啟瀏覽器前往 `http://localhost:3000`：
- **快速手動記帳**：點底部「記一筆」或直接開 `http://localhost:3000/quick`（支援支出／收入／轉帳、外幣＋台幣鎖定匯率、一鍵拆帳轉 AR、斷網 IndexedDB 暫存）。
- **匯入你的真實歷史帳本**：前往 `設定 (/settings)` → 上傳 `2026-12-10.xlsx` → 預覽並一鍵匯入 18,271 筆紀錄。
- **搜尋與轉 AR**：前往 `明細 (/transactions)` 即時搜尋所有紀錄，並可對任意支出點「轉 AR」。
- **待審核與 AR 沖銷**：前往 `待審 (/review)` 與 `代墊 (/receivables)`。

---

## 2. 免費雲端服務申請與環境變數設定（正式架站）

在專案根目錄複製 `.env.example` 為 `.env.local`（本機）或填入 Vercel Project Settings → Environment Variables：

### (1) 資料庫：Turso（免費 5 GB、不休眠）
1. 至 [turso.tech](https://turso.tech) 註冊並建立資料庫（例如 `moneylog`）。
2. 取得連線資訊填入：
   - `DATABASE_URL="libsql://your-db.turso.io"`
   - `DATABASE_AUTH_TOKEN="your-turso-token"`
3. 執行一次結構同步：
   ```bash
   pnpm db:push
   ```

### (2) 網站託管：Vercel（Hobby 免費方案）
1. 將本專案 Push 到 GitHub（`.gitignore` 已保護 `2026-12-10.xlsx` 與 `*.db` 不會上傳）。
2. 至 [vercel.com](https://vercel.com) 匯入 GitHub Repo。
3. 設定 `NEXT_PUBLIC_APP_URL="https://你的網域.vercel.app"`。

### (3) 網站登入保護 ＋ Google Drive 備份：Google Cloud Console
1. 至 [Google Cloud Console](https://console.cloud.google.com) 建立專案 → 啟用 **Google Drive API**。
2. 至「OAuth 同意畫面」設定為 External（測試模式加入你自己的 Gmail 為測試使用者即可）。
3. 建立「OAuth 用戶端 ID（網頁應用程式）」，授權重新導向 URI 填入：
   - 本機：`http://localhost:3000/api/auth/callback`
   - 正式：`https://你的網域.vercel.app/api/auth/callback`
4. 填入環境變數：
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `ALLOWED_EMAIL="你的gmail@gmail.com"`（單一白名單，其他人無法登入）
   - `AUTH_SECRET`（隨機 32 字元以上字串，可用 `openssl rand -hex 32` 產生）

### (4) LLM 分類與截圖精靈：Google AI Studio（免費層級）
1. 至 [aistudio.google.com](https://aistudio.google.com) 建立 API Key。
2. 填入 `GEMINI_API_KEY`。
   - 僅用於「規則庫沒命中時的分類推薦」及「設定頁 → 通知截圖分析精靈」。

### (5) iPhone 捷徑與快速入口設定
1. **iPhone 快速記帳小工具**：
   - Safari 開啟 `https://你的網域.vercel.app/quick` → 分享 → **加入主畫面**。
   - 或在 iOS「捷徑」建立「打開 URL：`https://你的網域.vercel.app/quick`」，放到鎖定畫面或控制中心一鍵開啟。
2. **自動推播記帳 Webhook**：
   - 設定 `INGEST_BEARER_TOKEN`（隨機 32 字元以上密鑰）。
   - 在設定頁上傳 1 張銀行／行動支付通知截圖，讓精靈產出對應 Regex 與捷徑步驟，將通知打到 `POST /api/v1/ingest`（Header 帶 `Authorization: Bearer <INGEST_BEARER_TOKEN>`）。
