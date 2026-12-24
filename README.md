# tsushin-2d-metaverse-web

通信制高校向け「オンラインスクーリング参加予約」＋「2Dメタバース教室」。**完全無料（¥0）**で運用できる構成。

## 構成

| ディレクトリ / ファイル | 役割 |
|---|---|
| `index.html` | フロントエンド本体（単一ファイルSPA。GitHub Pages で配信） |
| `gas/` | Google Apps Script（認証トークン発行 + JSON API。データはスプレッドシート） |
| `SPECIFICATION.md` | 仕様書（唯一の正） |
| `.clinerules/` | 実装ルール・API契約・シート定義・検証手順（AI支援開発用） |

## 技術スタック

- フロント: HTML5 Canvas / Vanilla JS / CSS（ビルド不要）
- 認証: Google Workspace SSO（GAS `doGet` が一時トークンを発行 → GitHub Pages へリダイレクト）
- バックエンド: Google Apps Script（`doPost` の JSON API、`Content-Type: text/plain` でCORSプリフライト回避）
- DB: Google スプレッドシート（時間割 / 予約台帳 / 在室管理 / 教員マスタ / 生徒マスタ / 空間設定 / アバター設定）
- リアルタイム: PeerJS 1.5.4 (WebRTC)。シグナリングのみ GAS の「在室管理」シート経由

## セットアップ概要

1. スプレッドシートを作成し、上記シートを用意（列定義は `.clinerules/20-sheets-schema.md`）
2. `gas/Code.js` 冒頭の `GITHUB_PAGES_URL` を自分の GitHub Pages URL に変更
3. `gas/` で `clasp push` → スクリプトプロパティ `SPREADSHEET_ID` を設定
4. デプロイを2つ作成（詳細は `README_GAS.md`）
   - API用: 実行ユーザー「自分」/ アクセス「全員」→ `index.html` の `GAS_API_URL`
   - ログイン入口用: 実行ユーザー「自分」/ アクセス「学校ドメイン内」→ `index.html` の `GAS_LOGIN_URL`
5. `index.html` を GitHub Pages に公開し、生徒にはログイン入口用の URL を配布

## 変更時のチェック

```bash
node --check gas/Code.js
node -e "const fs=require('fs');const m=fs.readFileSync('index.html','utf8').match(/<script>([\s\S]*)<\/script>/);new Function(m[1]);console.log('index.html OK')"
```

> 旧構成の `gas/index.html`（GAS の HtmlService で SPA を配信する方式）は廃止し、GitHub Pages 配信に一本化しました。
