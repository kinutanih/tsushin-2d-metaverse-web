# 40. GAS（gas/Code.js）実装ルールと検証手順

## 前提

- 実行環境: Apps Script（V8）。スプレッドシートは `PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')` + `SpreadsheetApp.openById()` で開く。**ID をコードに直書きしない**
- エントリポイントは `doGet`（トークン発行→GitHub Pages へ遷移）と `doPost`（JSON API）の2つのみ
- 新しい関数を追加したら `doPost` の `switch` に case を足し、フロントの `callGasApi` と `10-api-contract.md` も同時更新
- `doGet` は認証完了ページ（「2Dメタバース教室へ入る」ボタン）を HTML で返す。ここに SPA 本体を入れない（SPA は GitHub Pages 配信）

## 規約

- **業務上の失敗は throw せず** `{success:false, message:'日本語の理由'}` を返す
- 想定外の例外は各関数の `catch` で `{success:false, message:e.message}` に変換。`doPost` の `catch` は最後の砦として `サーバーエラー: ...`
- シート書き込みを伴う処理は `LockService.getScriptLock()` + `waitLock(5000〜10000)`、`finally { if (lock.hasLock()) lock.releaseLock(); }` で解放（`waitLock` 失敗時に `releaseLock` が例外を投げて `サーバーエラー` に化けるのを防ぐ）
- 「在室管理」シートの取得は `ensureRoomSheet(ss)` を使う（無ければ作成・見出し行を補正）
- 値の比較は必ず `String(x).trim()`。行削除ループは**下から**
- 教員判定は `isTeacherEmail(ss, email)` のみ。boolean を引数で受け取る関数を作らない
- 削除系は「token から解決したメール」で所有者を検証する（例: `leavePeerRoom(peerId, email)`）
- 日時は `Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy/MM/dd HH:mm')` 等。トークンは `Utilities.getUuid()`、`CacheService.getScriptCache()` に `AUTH_<token>` = email を TTL 21600 秒で保存し、アクセス毎に延長
- 権限が必要な action は「token のメール」を信頼する。リクエストボディのメールは使わない
- 列位置のマジックナンバーは `20-sheets-schema.md` と一致させる
- GAS 側に座標計算・描画・チャット処理を足さない（PeerJS の担当）

## デプロイ手順（変更時）

1. `gas/` で `clasp push`
2. スクリプトプロパティ `SPREADSHEET_ID` が設定されていることを確認
3. デプロイを2つ管理する
   - API用: 実行ユーザー「自分」 / アクセス「全員」→ `index.html` の `GAS_API_URL`
   - ログイン入口用: 実行ユーザー「自分」 / アクセス「（学校ドメイン）内の全員」→ `index.html` の `GAS_LOGIN_URL`
4. コード変更後は**既存デプロイのバージョンを更新**する（新規デプロイだと URL が変わり、`index.html` の書き換えが必要になる）
   - ⚠️ 更新は**エディタUI**（デプロイ → デプロイを管理 → 鉛筆 → バージョン選択 → デプロイ）で行う。**`clasp deploy -i` は禁止**: API の `UpdateDeploymentRequest` に entryPoints が無いため、実行するとウェブアプリ設定（実行ユーザー・公開範囲）が消えて URL が 404 になる
   - entryPoints が消えたら**鉛筆編集では戻らない**（バージョンだけ上がる）。`gas/appsscript.json` の `webapp`（`{executeAs:'USER_DEPLOYING', access:'ANYONE_ANONYMOUS'}` : API用 / `'DOMAIN'` : ログイン用）を設定 → `clasp push` → 新バージョン作成 → `projects.deployments.create` かUIの「新しいデプロイ」で作成し、**新URLを `index.html` に反映**する（旧URLは 404 のまま。旧デプロイは削除）
   - `gas/appsscript.json` の `webapp` はAPI/CLIからデプロイを作る際に必要（既定は `ANYONE_ANONYMOUS`）
5. `gas/index.html` は廃止。復活させない

## 検証（変更後に必ず実行）

```bash
# 1) GAS の構文チェック
node --check gas/Code.js

# 2) index.html のインライン script の構文チェック
node -e "const fs=require('fs');const m=fs.readFileSync('index.html','utf8').match(/<script>([\s\S]*)<\/script>/);new Function(m[1]);console.log('index.html OK')"

# 3) doPost 経由の回帰テスト（SpreadsheetApp / CacheService 等をモックした簡易ハーネス）
node /tmp/gas-harness.js
```

- ハーネスの観点: 認証（`authError`）／`getInitialData` の権限差分（生徒は `attendees` が空）／`updateAttendance` の教員権限と入力検証（不正な status・見出し行・存在しない行・`予約済` 以外）／`saveRoomPreset` の `meetUrl` 保持とクリア／`leavePeerRoom` の所有者検証／`syncPeerRoom` の在室登録／`logout`
- `action` を追加したらハーネスにもテストを1件以上追加する
- ハーネスはリポジトリ外（`/tmp`）に置く。リポジトリにコミットしない

## よくある落とし穴

- 行番号と配列添字の混同（`rowIndex` はシート行番号＝添字+1）
- `getDataRange().getValues()` の結果を書き換えてもシートには反映されない（`setValue` が必要）
- `CacheService` は最長6時間（21600秒）が上限。それ以上にしない
- `doPost` で `e.postData` が undefined になるケース（GET アクセス等）は try/catch で `サーバーエラー` になる。フロントは必ず POST する
