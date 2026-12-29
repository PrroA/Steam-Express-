# Steam Practice 商城 Demo

Steam Practice 是一個以 Steam 商城體驗為主題的全端 demo 專案。它包含商品瀏覽、願望清單、購物車、checkout、訂單付款、admin 管理，以及 AI 商品助理 / RAG 客服問答。

這個專案的定位不是正式上線商城，而是能在面試或作品集展示中，清楚說明「前端互動、後端 API、付款流程、資料持久化、AI 輔助購物」如何串在一起。

### 對話紀錄

個人會員在 AI 購物助理可新增、切換及刪除對話。標題取第一個問題的前 26 個字。每段保留最近 50 組完成的問答文字，以及接續追問需要的條件。重新整理會恢復目前選取的對話；新分頁預設開啟最近更新的一段。訪客及體驗會員不保存歷史。

歷史文字可能含訂單資訊和當時的價格，不代表即時狀態。重開時不重播操作，不還原購物按鈕，也不會將整份紀錄送給模型。刪除對話不會清除另外儲存的推薦偏好或既有使用統計。SQLite 需要持久磁碟；PostgreSQL 部署前先執行 `npm run db:deploy` 套用 chat_history migration。

### 聊天串流

使用 `POST /chat/rag` 加上 `Accept: text/event-stream`，或使用 `POST /chat/rag/stream`。原本 JSON 呼叫不變。模型回覆按句檢查後透過 `delta` 傳送，`reset` 清除未完成預覽，`done` 帶完整回覆、商品與對話狀態。固定回覆直接送出 `done`，不模擬打字。

按停止會中止本次請求，不會撤銷已完成的購物操作。重新生成會使用原問題送出前的對話條件，伺服器拒絕重播加購與收藏操作。重新呼叫已設定的付費模型可能產生費用。

### 聊天與追問

「嗨」「謝謝」等短句可使用已設定的 OpenAI、Ollama 或已就緒的瀏覽器模型，無可用模型時改用不連續重複的短句。若設定 OpenAI，這些請求可能產生費用。心情與條件追問使用規則，例如「今天好累 → 好啊 → 太貴了 → $10」。只在本次對話傳遞前一輪的追問與商品條件，不會因為回答「好啊」而下單或寫入長期偏好。

### 推薦品質評估

執行 `npm run test:recommendation-eval`。GitHub Actions 也會執行相同檢查。腳本啟動本機 Express 和記憶體 SQLite，透過會員、偏好和聊天介面驗證 12 個固定情境，不使用付費模型或正式資料。

- 有合適商品時至少回傳一款，前兩筆都必須符合人工指定的可接受清單，且商品與價格須符合目錄。另檢查預算、排除恐怖遊戲、無符合商品和當次條件覆寫。
- 四組固定偏好用同一句「推薦一款遊戲」比較儲存前後，儲存後須全部命中且優於基準。明確指定類型的覆寫題另計。
- 任一必要條件失敗會阻擋 CI。結果是固定商品集的回歸測試，不代表真實使用者滿意度或生成式模型準確率。調整商品或價格時，需重新核對 `scripts/evaluate-recommendations.js` 的人工標註。

### AI 推薦偏好

登入個人帳號，在「我的遊戲偏好 → AI 推薦偏好」主動儲存類型與美元預算。下次問「推薦一款遊戲」會沿用設定，當次指定的類型或預算優先。可說「忽略偏好」暫時跳過，或在原處清除。此功能只儲存選定條件，不從對話自動擷取記憶。首頁本機偏好仍獨立。

例如輸入「我平常喜歡開放世界，不喜歡恐怖遊戲，預算大概 30 美元」，聊天室會用規則辨識支援的條件，顯示合併後的偏好供確認。只有按「記住」才更新帳號，按「這次就好」或直接繼續聊天都不會寫入。共用體驗帳號不提供此功能。

SQLite 使用既有 app_state；持久保存需掛載持久磁碟。PostgreSQL 請先執行 `npm run db:deploy` 建立 assistant_memory 表，再啟動新版服務。

## 技術棧

- Frontend：Next.js Pages Router、React、TypeScript、Tailwind CSS
- Backend：Express、TypeScript、JWT
- Persistence：SQLite demo persistence
- Payment：Stripe test mode、Demo 快速付款 fallback
- AI：OpenAI、Ollama fallback、Browser-side AI POC、local hybrid RAG
- Test：Jest、Playwright
- Deploy：Vercel frontend、Render / Node backend

## 本機啟動

```bash
npm install
npm run dev
```

啟動後：

- Frontend：http://localhost:3000
- Express API：http://localhost:4000

`npm run dev` 會先編譯 backend / server，再同時啟動 Express 與 Next.js。若遇到 `EADDRINUSE: address already in use :::4000`，代表 4000 port 已被舊的 Node process 佔用，可以先找出 PID 後關閉。

```powershell
netstat -ano | Select-String ':4000'
Stop-Process -Id <PID> -Force
```

## 環境變數

本機請複製範例檔，不要把真實 key commit 到 Git。

```powershell
Copy-Item .env.example .env.local
```

常用設定：

```env
PORT=4000
FRONTEND_BASE_URL=http://localhost:3000
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000

SECRET_KEY=local_demo_secret
ADMIN_USERNAME=admin
ADMIN_PASSWORD=admin

NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=

OPENAI_API_KEY=
OPENAI_CHAT_MODEL=gpt-4o-mini

OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5:7b-instruct

ENABLE_RAG_DEBUG=true
```

### 本機 Demo 設定

- `admin / admin` 只適合本機 demo，正式環境請改成安全密碼。
- 沒有 Stripe key 時，畫面仍可用 Demo 快速付款完成流程。
- 沒有 OpenAI / Ollama 時，AI 客服會使用固定客服 fallback，展示流程不會中斷。
- Ollama 是本機 fallback，不會自動出現在 Vercel / Render 正式環境。

### 正式部署注意事項

- Frontend 需要設定 `NEXT_PUBLIC_API_BASE_URL` 指向後端服務。
- Backend 需要設定 `FRONTEND_BASE_URL`、`SECRET_KEY`、`ADMIN_PASSWORD`。
- Stripe 正式化需要補 webhook 驗證，不能只靠前端回傳付款狀態。
- SQLite 與 local upload 只適合 demo，正式環境建議改 PostgreSQL / MySQL 與 Vercel Blob、S3 或 Cloudinary。
- AI 正式環境建議使用 hosted model，例如 OpenAI 或其他雲端模型服務。

## Demo 帳號

- 一般使用者：請從登入頁選擇 Demo 帳號，或自行註冊。
- 管理者：admin / admin，本機 demo 專用。

## 建議展示流程

1. 從首頁進入，展示商品列表與 AI 助理入口。
2. 從「AI 助理」開啟「按預算配遊戲」，選擇預算與款數。商品頁點「這款遊戲適合我嗎？」才會產生購買建議。
3. 將 2 到 3 個商品加入比較，展示 AI 商品比較 / 決策建議。
4. 加入購物車並前往 checkout。
5. 確認遊戲版本、金額與信箱，建立訂單後直接付款，不收運費。
6. 使用 Stripe 測試卡或 Demo 快速付款完成流程。
7. 進入「我的遊戲庫」查看已付款的遊戲。每帳號同款限購一份，不同版本不可重複買；未付款須先取消原訂單，退款後可重新購買。遊戲庫僅展示訂單權益，不提供下載或啟用碼。
8. 進入 admin dashboard 查看訂單與 AI 使用狀態。
9. 開啟 AI 商城客服，詢問付款、退款、遊戲庫、商品推薦或個人訂單問題。

### 商品工具呼叫

預設 `CATALOG_TOOL_PROVIDER=off`。開啟後，模型只負責從本次問題允許的工具中選擇一項：搜尋遊戲、個人推薦、查版本或比較商品。商城驗證工具名稱、單次呼叫和原始問題，使用現有查詢函式產生答案，不讓模型填寫售價或會員編號。這是單步唯讀工具呼叫，不是自動交易。原有購物車操作與訂單查詢仍由既有流程處理。

本機啟動 Ollama 並執行 `ollama pull qwen2.5:1.5b`。在 Express 的環境設定 `CATALOG_TOOL_PROVIDER=ollama`、`OLLAMA_TOOL_MODEL=qwen2.5:1.5b` 及 `OLLAMA_BASE_URL` 後重啟。使用本機免安裝快取時，依下方「本機向量實驗」啟動服務，位址為 `http://127.0.0.1:11439`。工具模型與向量模型不同，可獨立使用。執行 `npm run test:catalog-tools` 可在記憶體 SQLite 驗證工具與客服分流，需先於終端環境設定 Ollama 位址。

選配 `CATALOG_TOOL_PROVIDER=openai` 需設定 `OPENAI_API_KEY` 與支援工具呼叫的 `OPENAI_CHAT_MODEL`，可能產生費用。選擇工具時只傳問題及工具定義，不傳會員訂單。無效、逾時或多重呼叫會回到既有路由。回應可含 `tool` 和 `provider` 供驗收，畫面不顯示工具名稱。

### 瀏覽器語意搜尋

在「AI 購物助理」選擇「開啟語意搜尋」，等到顯示已開啟後，可試問「想跟一群人靠聊天抓出藏在我們之間的叛徒」。每次進入頁面預設關閉，首次需下載約 158 MB，建議使用 Wi-Fi，後續能否重用視瀏覽器快取而定。下載中、失敗或推論逾時時仍可一般搜尋。

- 前端以 Transformers.js、Web Worker、WASM 執行量化 multilingual-e5-small，不需 OpenAI、Ollama 或 GPU。Hugging Face 提供模型檔，不接收聊天內容。原始問題和 384 維問題向量會一起傳給商城後端，並非完全離線聊天。
- 後端依商品名稱、描述與玩法資料匹配預先計算的索引，過期或新增商品不使用舊向量。索引目前涵蓋 32 款內建遊戲。內建商品或模型調整時執行 `npm run search:browser-index`，連同產生的 `backend/browserIndex.json` 一起提交。此指令不會讀取營運資料庫。
- 部署時先更新 Express，再更新前端，不需要設定 `HYBRID_SEARCH`。部署環境需允許 Worker 載入同源 WASM 和下載模型。執行 `npm run dev` 或 Next 建置時會自動準備執行檔。
- 在 PowerShell 設定 `$env:TEST_BROWSER_MODEL='true'` 後執行 `npm run test:e2e -- e2e/browser-search.spec.ts` 可實測模型與備援。未設定時只測備援。

### 推薦回饋

登入後在 AI 助理點「推薦遊戲」，從商品旁的「推薦偏好」選擇回饋。「感興趣」提高該款排名，「不感興趣」降低排名，「不要再推薦」排除該款，但仍可主動搜尋和購買。可在「會員資料 → 我的遊戲偏好 → 管理推薦回饋」修改或取消。回饋依帳號保存，重開 Demo 會清除。

聊天、首頁與預算配遊戲共用商品權重。關閉首頁個人化後，首頁與預算規劃只保留排除規則。這是即時調整排序，不會訓練語言模型。

PostgreSQL 部署前執行 `npx prisma migrate deploy` 套用回饋表，建置前執行 `npx prisma generate`。SQLite 沿用既有儲存格式，不需手動建表。

執行 `npm run test:recommendations` 可驗證推薦排序、帳號隔離、回饋撤銷、已購排除、退款、預算追問和無符合結果的處理。測試檢查實際商品與價格，不代表真實玩家滿意度。

### 推薦模組

- `backend/recommendations/preferences.ts` 從會員資料和本機互動建立偏好，已購清單只採用已付款訂單。
- `catalog.ts` 統一已購與隱藏排除規則；聊天再依庫存、預算過濾。`criteria.ts` 解析問題，`ranking.ts` 排序，`explanations.ts` 整理理由，`products.ts` 組合商品回答。
- `services/playerPicks.ts` 產生首頁與預算規劃的候選清單，另排除購物車商品。各入口共用 `backend/recommendationFeedback.ts` 的回饋權重，排序仍依使用情境調整。

Stripe 測試卡：

- 卡號：`4242 4242 4242 4242`
- 到期日：任意未來日期
- CVC：任意 3 位數

## AI / RAG 設計

目前 AI 分成三層：

1. 商品決策：根據商品價格、類型、庫存、使用者偏好與互動紀錄產生購買建議。
2. 商品比較：將多個候選商品整理成優缺點、適合族群與建議選項。
3. AI 客服 / RAG：從商品資料、付款說明、退款規則、遊戲庫與帳號資訊中檢索，再產生回答。

商品搜尋預設以關鍵字、玩法描述與會員偏好排序，不需付費金鑰。選配 PostgreSQL + pgvector + Ollama 時，還能加入向量相似度。客服 FAQ 與政策文件仍使用原本的文字檢索。

```text
使用者問題
  -> catalog / FAQ / policy documents
  -> exact match / title match / content match / tags / intent scoring
  -> 選出 context
  -> OpenAI / Ollama / fallback 產生回答
  -> 回傳 grounded、sources、reply
```

- `npm run search:offline`：使用 25 款固定商品和 12 題繁中情境，回報第一名與前兩名命中率。這是規則回歸測試，不代表真實使用者滿意度，也不會呼叫模型。
- 向量搜尋：設定 `DATABASE_URL`，在支援 pgvector 的 PostgreSQL 完成遷移與商品匯入。Ollama 先執行 `ollama pull bge-m3`，必要時設定 `OLLAMA_BASE_URL`。執行 `npm run search:index` 建立索引，商品內容更新後再執行一次。
- 後端設定 `STORE_DB=postgres`、`HYBRID_SEARCH=true` 後重啟。執行 `npm run search:eval` 比較同一份資料庫商品的離線與向量結果。索引缺失或模型離線時，聊天仍可使用文字與玩法規則。

### 本機向量實驗

僅需本機 Ollama 提供 `bge-m3`，不需 Docker 或正式資料庫。首次安裝實驗依賴後，執行：

```powershell
npm install --prefix .cache/vector-check --no-save @electric-sql/pglite@0.6.4 @electric-sql/pglite-pgvector@0.2.0
ollama pull bge-m3
npm run search:holdout
```

預設連到 `http://127.0.0.1:11434`，可在執行前設定 `OLLAMA_BASE_URL`。實驗每次取 32 款內建商品重新產生 1024 維向量，寫入記憶體 PGlite + pgvector，結束即釋放。未連線正式 PostgreSQL，也不讀取會員紀錄。

若本機已有本次實驗的免安裝版快取，不需要重新下載。從專案根目錄在 PowerShell 執行下列指令（快取不會提交到 Git）：

```powershell
$env:OLLAMA_MODELS = "$PWD\.cache\ollama10\models"
$env:OLLAMA_HOST = "127.0.0.1:11439"
.\.cache\ollama10\ollama.exe serve
```

另開 PowerShell，設定 `$env:OLLAMA_BASE_URL = "http://127.0.0.1:11439"` 再執行 `npm run search:holdout`。測試後在第一個視窗按 Ctrl+C 停止服務。

使用 `scripts/search-holdout.json` 的 12 題新情境，直接測商品檢索：

| 方法 | 第一名命中 | 前兩名命中 |
| --- | ---: | ---: |
| 離線文字與玩法規則 | 5/12 | 7/12 |
| 純向量餘弦距離 | 12/12 | 12/12 |
| 現行混合排序 | 11/12 | 11/12 |

混合排序漏掉「魔法學校」的 Hogwarts Legacy。另測聊天意圖分類器，只有 3/12 題能直接進入商品檢索。上述比較不是端對端對話成功率，亦不能代表真實流量。保留本題庫作回歸檢查，後續調整後應另取新題衡量泛化。

### 聊天語意分流

啟動 Ollama、下載 `bge-m3` 後，在 Express 的環境設定 `HYBRID_SEARCH=true` 和 `OLLAMA_BASE_URL`，重啟後從 ChatPage 提問，例如「我想在西部當牛仔，騎馬到處走」。預設關閉。SQLite 展示模式會在第一次搜尋時將最多 100 款上架商品轉為向量，快取於程序記憶體；商品內容改變會重新計算。PostgreSQL 模式使用前述索引。沒有模型、服務逾時或停用時仍走原分類。

規則優先處理客服、訂單、比較和操作。尚未辨識的體驗描述，只有在商品相似度至少 0.50 且領先第二名至少 0.04 才轉為唯讀搜尋，仍套用預算、庫存及會員排除條件。這些閾值依本機測試調整，不是模型信心百分比。

設定好上述 Ollama 位址後，執行 `npm run search:router` 以記憶體 SQLite 透過 HTTP 驗證 12 題商品需求及 12 題反例。使用真實向量、不需生成模型。這組題目已用於分流校準，不再視為未見題。

## 測試

常用驗證：

```bash
npm run build:backend
npm run build:server
npm test -- --runInBand
npm run build
```

展示前快速驗收：

```bash
npm run test:showcase
```

GitHub Actions 可手動執行 `Showcase Check` workflow，會跑同一組展示驗收。

個別 E2E：

```bash
npm run test:e2e:demo
npm run test:e2e:ai
npm run test:e2e:admin-ai
npm run test:e2e:copy
```

RAG retrieval 評估：

```bash
npm run test:rag-eval
```

展示前 checklist 請看 [docs/pre-demo-checklist.md](./docs/pre-demo-checklist.md)。

## 已知限制

- SQLite 是 demo persistence，不是正式資料庫設計。
- 圖片上傳目前走 local disk，正式環境需要外部 object storage。
- Demo 快速付款只為了展示流程，正式付款應以 Stripe webhook 為準。
- Browser-side AI 是 POC，依瀏覽器支援度而定，正式環境仍建議使用 hosted model。
- RAG 目前尚未使用 embeddings / vector database。

## 面試輔助文件

- [README.INTERVIEW.md](./README.INTERVIEW.md)
- [docs/project-highlights.md](./docs/project-highlights.md)
- [docs/demo-script.md](./docs/demo-script.md)
- [docs/pre-demo-checklist.md](./docs/pre-demo-checklist.md)
- [docs/rag-evaluation.md](./docs/rag-evaluation.md)
- [docs/database-roadmap.md](./docs/database-roadmap.md)
- [docs/production-readiness.md](./docs/production-readiness.md)
