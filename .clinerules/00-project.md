# 00. プロジェクト概要と守るべき前提

## 何を作っているか

通信制高校向け「オンラインスクーリング＋2Dメタバース教室」。**完全無料（¥0）運用が絶対条件**。

- フロントエンド: リポジトリ直下 `index.html` の単一ファイルSPA（GitHub Pages 配信）
- バックエンド: `gas/Code.js`（Google Apps Script Webアプリ。Google スプレッドシートがDB）
- リアルタイム通信: PeerJS 1.5.4（WebRTC メッシュ）。GAS は Peer ID の交換（シグナリング）のみ

## ファイル構成（勝手に増やさない）

- `index.html` … アプリ本体（CSS/JS込み・ビルド不要・npm 不使用）
- `gas/Code.js` / `gas/appsscript.json` / `gas/.clasp.json` … `gas/` で `clasp push`
- `SPECIFICATION.md` … 仕様の唯一の正
- `README.md` / `README_GAS.md` … 概要と GAS デプロイ手順
- `.clinerules/` … このディレクトリ（実装ルール・API契約・シート定義）

※ `gas/index.html` は廃止済み（旧・HtmlService 配信の名残）。復活させない。

## デプロイ構成（2本立て・両方「自分として実行」）

| # | 用途 | アクセスできるユーザー | 設定先 |
|---|---|---|---|
| ① | API通信用 | 全員 | `index.html` の `GAS_API_URL` |
| ② | 生徒ログイン入口用 | 学校ドメイン内 | `index.html` の `GAS_LOGIN_URL` |

同一 GAS プロジェクトなので CacheService・スクリプトプロパティ（`SPREADSHEET_ID`）は共有される。

## 認証（トークンSSO）

1. ② の `doGet` が `Session.getActiveUser().getEmail()` を取得し `AUTH_<uuid>` を CacheService に保存（6時間）
2. `GITHUB_PAGES_URL?token=...` へ遷移。フロントは `sessionStorage`（キー `schooling_token`）に保存
3. 全API呼び出しで `token` 必須。`doPost` が検証し、アクセス毎に期限を6時間延長
4. 期限切れは `{success:false, authError:true}` → フロントが `GAS_LOGIN_URL` へリダイレクト
5. 「🚪 下校」で `logout`（トークン削除・在室行削除・sessionStorage消去）

## 変更前に必ず行うこと

1. `SPECIFICATION.md` と本ディレクトリ（特に `10-api-contract.md`）を読む
2. action の追加・変更は **フロント・GAS・`10-api-contract.md` の3箇所を同時に**更新
3. シートの列を変える場合は **GAS の添字・`20-sheets-schema.md`・`SPECIFICATION.md` §7** を同時更新（列追加は末尾のみ）
4. 変更後に `40-gas-rules.md` の検証コマンドを実行

## 用語

- **ゾーン**: 2D空間の部屋。`type:'Meet'`（講義・Meetリンク）または `'P2P'`（交流・音声/カメラ）
- **廊下**: どのゾーンにも属さない領域。`zoneId = 'corridor'`
- **在室管理シート**: PeerID とメールの対応表。PeerJS のシグナリング専用（GAS 経由・45秒間隔）
- **出席区分**: 予約台帳 F列。`未確定` / `出席` / `遅刻` / `欠席`
- **状態**: 予約台帳 E列。`予約済` / `キャンセル`
- **表示名**: `getDisplayName()` = `myAvatar.nickname` 優先、空なら本名
