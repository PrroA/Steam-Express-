# Database Roadmap

## 第九階段：商品擴充與混合搜尋

SQLite 啟動時會一次性補入 25 款遊戲，依名稱去重，不覆蓋現有資料。首次啟動前可設定 SEED_POPULAR_GAMES=false 跳過。價格與庫存為展示值，圖片由 Steam 提供。PostgreSQL 請在匯入舊資料後執行 `npm run db:seed-games`，可重複執行。以下指令需要在終端設定 DATABASE_URL（指向目標開發庫）。

選用語意搜尋時，使用已安裝 pgvector 的 PostgreSQL。若使用 Docker，先停止原本占用 5433 的服務，再啟動獨立資料卷（不含原本資料）：

```powershell
docker compose -f compose.yaml -f compose.vector.yaml up -d --wait postgres
npm run db:generate
npm run db:deploy
# 需要匯入舊快照時，在 seed 之前執行
npm run db:seed-games
ollama pull bge-m3
npm run search:index
$env:STORE_DB = 'postgres'
$env:HYBRID_SEARCH = 'true'
npm run search:eval
npm run dev
```

Ollama 必須在後端可連線的位置執行，預設為 http://127.0.0.1:11434，可設定 OLLAMA_BASE_URL。索引指令需要建立 vector extension 的權限。商品名稱、描述或玩法變更時重跑 search:index；舊內容不參與向量加分，價格與庫存變更不必重建。小型商品庫使用精確餘弦距離搜尋。

客服的搜尋、推薦與購買判斷將查詢文字送至 /api/embed，不附帶會員紀錄。模型或向量表不可用時只用關鍵字與個人化分數。search:eval 用五題比較前兩名命中率，未開 HYBRID_SEARCH 時只評估關鍵字，開啟後缺少向量會報錯。這是小型回歸題組，不代表真實流量準確率。

## 第八階段：客服與商城資料

PostgreSQL 模式下，/chat/rag 每次讀取上架商品與已驗證會員的購物車、收藏及訂單摘要。未登入只能使用公開資料，失效憑證需重新登入。推薦只將已付款商品視為購買紀錄。詢問「商品名稱＋價格和庫存」可直接取得可購買版本，訂單狀態也不依賴外部模型。購物助理儲存前會再檢查商品及會員購物車版本，發生衝突時請重新確認。

執行下方的 test:pg-checkout 時請使用獨立空庫。測試不呼叫模型，會驗證詢價、售完與取消後回補、購物車、個人化推薦和會員隔離。

## 第七階段：PostgreSQL 會員

STORE_DB=postgres 時，註冊、登入、個人資料、收藏與密碼重設都使用 PostgreSQL，不再要求 SQLite 有對應會員。切換資料庫後請重新登入。管理員需從可信的 SQLite 快照匯入，ADMIN_PASSWORD 不會修改已匯入的密碼。新庫要匯入快照時，請先匯入再註冊或開 Demo，否則匯入工具會拒絕非空資料庫。

升級前確認帳號及非空 Email 在去除頭尾空白、轉成小寫後沒有重複，否則第五個 migration 會失敗。登入仍區分帳號大小寫。重設信沿用 SMTP 設定，連結有效 15 分鐘，只能使用一次。僅測試環境或明確設定 NODE_ENV=development 及 EXPOSE_RESET_TOKEN=true 的本機可在回應取得連結。密碼變更後舊登入失效。

每次 Demo 登入都建立獨立體驗會員，不共用訂單。舊體驗資料尚無自動清除機制，未付款訂單仍會占用庫存。舊版 demo_user 不會自動指派給新訪客。

## 第六階段：切換商城 API（本機驗證）

預設 STORE_DB=sqlite。先用同一份 SQLite 快照匯入會員、商品和版本（見下方匯入步驟），舊訂單和購物車不會移轉。已匯入的開發庫只需更新 schema。PowerShell 範例：

```powershell
# DATABASE_URL 必須指向專用的本機開發庫
npm run db:generate
npm run db:deploy
$env:STORE_DB = 'postgres'
$env:PG_DEMO_PAY = 'true'
npm run dev
```

登入已匯入的會員，從商品頁加購、結帳，在訂單中心取消並檢查庫存。購物車回傳 checkoutKey，結帳時必須帶回；修改購物車會換新值。扣庫存、建立訂單及清空購物車在同一筆交易完成。重送舊訂單的識別碼只會取得原訂單。

商品、購物車、訂單查詢、取消及管理員訂單列表走 PostgreSQL。只有非 production 且 PG_DEMO_PAY=true 才開放模擬付款與退款。Stripe、物流、交易紀錄、後台統計及再次購買尚未接入。評論仍讀取原有狀態。請勿用於正式流量。

切回時停止服務、設定 `$env:STORE_DB = 'sqlite'` 並重啟。兩邊不會同步交易，也不會在連線失敗時自動換庫。

## 第四階段：PostgreSQL 結帳交易

`backend/prismaCheckout.ts` 的 checkoutPostgres 接受 Prisma Client、已驗證的會員 ID、商品及版本 ID 與數量。相同版本先合併，再依固定順序鎖定商品並按剩餘庫存條件扣減。金額由資料庫版本價格計算，滿 6000 分免運，否則加 500 分。訂單保存當時的商品名、版本名和單價。任一步失敗便整筆回滾。

驗證請使用獨立空白測試庫，勿指向正式或開發資料庫。PowerShell 在新的終端執行，將 TEST_DATABASE_URL 指向已建立的測試庫：

```powershell
$env:TEST_DATABASE_URL = 'postgresql://gogo:REPLACE_ME@127.0.0.1:5433/gogo_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
npm run db:deploy
Remove-Item Env:DATABASE_URL
npm run test:pg-checkout
```

測試會新增及清除測試資料，序號仍會遞增。HTTP 測試會實際註冊、登入、驗證 JWT、重設密碼及操作購物車和訂單，不寄送郵件。

## 第二階段：商品 Repository

商品列表、搜尋、詳情、後台維護及願望清單的商品查詢，透過 `GameRepository` 存取。預設由 `backend/registerRoutes.ts` 注入共用記憶體狀態搭配 SQLite 的實作。管理員儲存失敗時還原商品，結帳與退款仍能讀到同一份庫存。

完成下方第一階段匯入後，在暫停商城寫入的情況執行 `npm run db:check-catalog`，用 Prisma 唯讀核對商品、價格、上下架、版本順序及庫存。比對失敗會回傳非零結束碼，不會自動修復或覆寫資料。

只設定 DATABASE_URL 不會切換線上流量，需另外選擇 STORE_DB。

這份文件整理目前 demo persistence 如何正式化。目標是讓專案未來能從 SQLite JSON state 過渡到 PostgreSQL / Prisma，同時保留現有前端流程與 API shape。

## 現況

目前後端使用 `better-sqlite3`，把整個 `AppState` 依 key 存進單一 `app_state` table：

- `users`
- `messages`
- `reviews`
- `carts`
- `orders`
- `wishlists`
- `resetTokens`
- `games`

另外 AI 使用紀錄已先獨立到 `ai_usage_events` table，作為正式化前的小步切分。這讓 admin 的 AI 命中率、備用回覆率與平均回覆時間重開 server 後仍可保留，也讓未來搬到 PostgreSQL 時有明確表結構方向。

這個做法適合 demo：

- 本機容易啟動。
- 不需要額外資料庫服務。
- 重新整理或重開 server 後，訂單與商品狀態仍能保留。

但正式環境會遇到限制：

- 無法有效查詢與關聯，例如某使用者最近訂單、某商品銷售量。
- 難做 migration、索引、報表與權限控管。
- 多 instance 部署時，local SQLite / local upload 不適合共用狀態。

## 正式化目標

第一階段建議使用 PostgreSQL + Prisma。原因：

- schema 清楚，適合面試時說明資料模型。
- migration 可追蹤。
- 後續可加 `pgvector` 做 RAG embeddings。
- Vercel / Render / Neon / Supabase 都容易部署。

## 建議資料表

### users

存使用者與基本資料。

欄位方向：

- `id`
- `username`
- `password_hash`
- `role`
- `email`
- `registered_at`
- `default_full_name`
- `default_phone`
- `default_address`
- `default_payment_method`

對應目前：

- `AppState.users`
- `User`

### games

存商品主資料。

欄位方向：

- `id`
- `name`
- `description`
- `base_price`
- `image_url`
- `is_active`
- `created_at`
- `updated_at`

對應目前：

- `AppState.games`
- `Game`

### game_variants

存商品版本、價格與庫存。

欄位方向：

- `id`
- `game_id`
- `name`
- `price`
- `stock`
- `created_at`
- `updated_at`

對應目前：

- `Game.variants`

### carts

購物車 header。

欄位方向：

- `id`
- `user_id`
- `created_at`
- `updated_at`

### cart_items

購物車明細。

欄位方向：

- `id`
- `cart_id`
- `game_id`
- `variant_id`
- `quantity`

對應目前：

- `AppState.carts[userId]`
- `CartItem`

### orders

訂單主資料。

欄位方向：

- `id`
- `user_id`
- `total`
- `status`
- `fulfillment_status`
- `stock_restored`
- `created_at`
- `updated_at`

狀態維持現有穩定值：

- `pending`
- `payment_failed`
- `paid`
- `cancelled`
- `refunded`

出貨狀態：

- `pending_shipment`
- `shipped`
- `delivered`

對應目前：

- `AppState.orders[userId]`
- `Order`

### order_items

訂單商品明細。

欄位方向：

- `id`
- `order_id`
- `game_id`
- `variant_id`
- `name_snapshot`
- `variant_name_snapshot`
- `unit_price_snapshot`
- `quantity`
- `line_total`

重點是保留 snapshot。即使商品之後改名或改價，舊訂單仍能顯示當時購買內容。

### order_status_events

訂單狀態歷程。

欄位方向：

- `id`
- `order_id`
- `status`
- `note`
- `created_at`

對應目前：

- `Order.statusHistory`

### payment_records

付款紀錄。

欄位方向：

- `id`
- `order_id`
- `provider`
- `provider_payment_id`
- `status`
- `paid_at`
- `raw_event`

正式 Stripe webhook 會寫入這張表，再更新 `orders.status`。

### shipping_records

出貨紀錄。

欄位方向：

- `id`
- `order_id`
- `carrier`
- `tracking_number`
- `shipped_at`
- `delivered_at`

對應目前：

- `Order.shippingDetails`

### wishlists

願望清單。

欄位方向：

- `user_id`
- `game_id`
- `created_at`

對應目前：

- `AppState.wishlists[userId]`

### reviews

商品評論。

欄位方向：

- `id`
- `game_id`
- `user_id`
- `content`
- `created_at`

對應目前：

- `AppState.reviews[gameId]`

### ai_usage_events

AI 使用紀錄。

欄位方向：

- `id`
- `request_id`
- `user_id`
- `mode`
- `grounded`
- `provider`
- `source_count`
- `status_code`
- `duration_ms`
- `message_preview`
- `created_at`

對應目前：

- `backend/aiUsageLog.ts`
- SQLite `ai_usage_events`

這張表可以支援 admin dashboard 的資料命中率、備用回覆率與平均回覆時間。

### rag_documents

RAG 文件主表。

欄位方向：

- `id`
- `type`
- `title`
- `content`
- `metadata`
- `updated_at`

文件來源：

- 商品 catalog
- 付款 FAQ
- 退款政策
- 配送說明
- 帳號與願望清單說明

### rag_document_embeddings

第二階段才需要。用於 pgvector。

欄位方向：

- `id`
- `document_id`
- `embedding`
- `model`
- `created_at`

## 建議導入順序

1. 先建立 Prisma schema，但保留現有 route API shape。
2. 先搬 `users`、`games`、`game_variants`。
3. 再搬 `carts`、`orders`、`order_items`、`order_status_events`。
4. 補 Stripe webhook，讓付款狀態由 `payment_records` 驅動。
5. 將目前 SQLite `ai_usage_events` 搬到 PostgreSQL，讓 admin 指標成為正式資料。
6. 建 `rag_documents`，把目前 static knowledge 正式資料化。
7. 最後再導入 `pgvector` 與 embeddings。

## 面試說法

> 目前 SQLite 是 demo persistence，我刻意先讓完整流程跑順。正式化時我會先用 PostgreSQL / Prisma 拆出 users、games、orders、order_items、ai_usage_events 和 rag_documents。這樣既能保留現有 API，又能開始做 migration、查詢、報表、RAG evaluation 和 pgvector。

## 不建議現在就做的事

- 不建議直接重寫所有 routes。
- 不建議一次導入 Prisma、pgvector、Stripe webhook、object storage。
- 不建議先做大型資料搬遷，因為目前展示版重點是穩定 demo flow。

建議採取小步替換：先 schema，再逐步替換 persistence。

正式部署前的整體工程檢查請看 [production-readiness.md](./production-readiness.md)。
## 第一階段實作與本機驗證

已建立 users、games、game_variants。商城仍以 SQLite 為主，匯入是單次快照，沒有雙寫或同步。訂單、購物車、付款及 AI 紀錄尚未搬遷。每款遊戲的版本 ID 可重複使用，版本順序由 position 保存，價格一律存美元分。

本機需先啟動 Docker Desktop。在專案根目錄的 `.env` 加入以下兩行，將兩處 REPLACE_ME 換成同一組自行產生的英數密碼。Prisma CLI 與匯入工具讀取 `.env`，商城原有的 `.env.local` 不必更動。不要提交密碼。

```dotenv
POSTGRES_PASSWORD=REPLACE_ME
DATABASE_URL=postgresql://gogo:REPLACE_ME@127.0.0.1:5433/gogo
```

```sh
npm ci
docker compose up -d --wait postgres
npm run db:generate
npm run db:deploy
npm run db:import
```

最後一行只讀取 `data/gogo.sqlite`（可用 SQLITE_DB_PATH 指定快照），檢查格式並顯示筆數。若沒有資料，先在商城建立帳號並停止服務。確認 DATABASE_URL 指向本機專用空庫、來源已備份，再執行 `npm run db:import -- --apply`。使用者資料包含密碼雜湊與聯絡資訊，勿匯入公開或共用資料庫。

三張表同一交易寫入，已有資料時拒絕執行。匯入後再執行相同指令應被拒絕。可用 `docker compose exec postgres psql -U gogo -d gogo -c "SELECT count(*) FROM game_variants;"` 比對版本總數。結束時用 `docker compose stop postgres` 保留資料。

## 第五階段：結帳重送與庫存回補

每次新結帳產生一個 checkoutKey，連點或逾時重試沿用同一個值。交易先鎖定會員列，再依會員與識別碼查單；商品版本及合計數量相同就回傳原訂單，內容不同則拒絕。舊訂單允許空值，新結帳必填。

待付款或付款失敗可重試付款或取消，只有已付款可退款。取消與退款會鎖定訂單，在同一交易內回補庫存並更新狀態。重送相同狀態不重複回補。這是訂單紀錄，不會呼叫 Stripe 扣款或退款。

將 TEST_DATABASE_URL 指向已套用 migration 的獨立測試庫，執行 `npm run build:backend` 和 `node scripts/test-pg-checkout.js` 驗證雙連線競爭。
