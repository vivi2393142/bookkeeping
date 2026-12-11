<div align="center">
  <img src="./public/icons/icon.svg" alt="MoneyLog Logo" width="72" height="72" />
  <h1>MoneyLog</h1>
  <p>專為 iPhone Safari PWA 設計的個人複式簿記與自動化記帳應用</p>
</div>

---

## 功能特色

- **複式簿記核心**：每筆交易皆以平衡分錄寫入，確保資產、負債與淨資產計算精準
- **快速記帳與計算機鍵盤**：內建四則運算鍵盤、日期切換、外幣換算與台幣鎖定，單頁完成新增與編輯
- **信用卡結帳週期**：依結帳日與繳款日自動切分「這月份」與「下月份」未出帳金額，支援自動扣款設定
- **應收應付拆帳（AR / AP）**：支援代墊拆帳與待還款追蹤，收／還款後一鍵沖銷平帳
- **多維度統計報表**：支援週、月、年、全部與自訂區間切換，搭配圓餅圖與可展開父子分類明細
- **自訂自動記帳管線**：透過 `POST /api/v1/ingest` 接收 iOS 捷徑通知全文，支援自訂 Regex 規則、±3 分鐘跨通道去重合併與商家分類記憶
- **資料主權與無損遷移**：支援匯入 Money Manager 12 欄 `.xlsx` 歷史帳本，並可隨時匯出通用 `.zip` 備份包或 Excel 總帳
- **iPhone PWA**：支援跟隨系統深色模式、獨立視窗執行，並可搭配 `/quick` 打造桌面快速記帳捷徑

## iPhone 安裝與使用

1. 使用 iPhone Safari 開啟站點 → 分享 → 加入主畫面
2. 若已設定 Google OAuth 白名單，首次開啟時以允許的 Gmail 登入即可
3. 快速記帳小工具：於 iOS「捷徑」建立「打開 URL → `https://你的網域/quick`」，即可放到桌面小工具或綁定動作按鈕
4. 自動記帳：於 `設定 → iPhone 自動記帳設定` 複製 API 端點與 JSON 範本，搭配 iOS 自動化轉發通知全文即可

## Tech Stack

- Frontend: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS
- Database: Turso / libSQL, Drizzle ORM
- Auth & AI: Google OAuth (Single-user allowlist), Gemini 2.5 Flash-Lite (optional)
- Deploy: Vercel

## Local Development

```bash
pnpm install
cp .env.example .env.local
pnpm db:push
pnpm dev
```

## Environment Variables

- `DATABASE_URL` (optional, defaults to `file:./local.db`; use `libsql://...` for Turso)
- `DATABASE_AUTH_TOKEN` (optional, required for remote Turso)
- `INGEST_BEARER_TOKEN` (optional, 16+ chars Bearer token for `POST /api/v1/ingest`)
- `GEMINI_API_KEY` (optional, for AI category classification & Regex rule generation)
- `GOOGLE_CLIENT_ID` (optional, for Google OAuth)
- `GOOGLE_CLIENT_SECRET` (optional, for Google OAuth)
- `ALLOWED_EMAIL` (optional, single-user Google email whitelist)
- `AUTH_SECRET` (optional, 16+ chars session signing secret)
- `NEXT_PUBLIC_APP_URL` (optional, defaults to `http://localhost:3000`)
