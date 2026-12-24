# tsushin-2d-metaverse（GAS バックエンド）

`gas/` は Google Apps Script プロジェクトです。認証トークンの発行（`doGet`）と、GitHub Pages のフロントエンドが呼び出す JSON API（`doPost`）を提供します。`gas/index.html` は廃止済みです。

## セットアップ

1. スプレッドシートを作成し、`.clinerules/20-sheets-schema.md` の列定義どおりにシートを作る
   `時間割` / `予約台帳` / `在室管理` / `教員マスタ` / `生徒マスタ` / `空間設定` / `アバター設定`
2. `gas/Code.js` の `GITHUB_PAGES_URL` を自分の GitHub Pages URL（末尾 `/` 付き）に変更
3. `gas/` で Apps Script にプッシュ

```bash
cd gas
clasp login          # 初回のみ
clasp push
```

4. スクリプトエディタ →「プロジェクトの設定」→ スクリプトプロパティに登録

| プロパティ | 値 |
|---|---|
| `SPREADSHEET_ID` | スプレッドシートの ID（URL の `/d/` と `/edit` の間） |

## デプロイ（2本立て）

同一プロジェクトを設定違いで2回デプロイします。**実行ユーザーは両方「自分」**（CacheService とスクリプトプロパティを共有するため）。

| # | 用途 | 次のユーザーとして実行 | アクセスできるユーザー | 設定先（`index.html`） |
|---|---|---|---|---|
| ① | API通信用 | 自分 | 全員 | `GAS_API_URL` |
| ② | 生徒ログイン入口用 | 自分 | （学校ドメイン）内の全員 | `GAS_LOGIN_URL` |

## 更新時

- コードを変更したら `clasp push` → 各デプロイの**バージョンを更新**（新規デプロイにすると URL が変わり `index.html` の書き換えが必要）
- ⚠️ **`clasp deploy -i <id>` は使わないこと**。Apps Script API の `deployments.update` には entryPoints（ウェブアプリの実行ユーザー・公開範囲）を渡すフィールドが無く、**既存デプロイのウェブアプリ設定が消えて URL が 404 になる**。バージョン更新は必ずエディタUI（デプロイ → デプロイを管理 → 鉛筆アイコン → バージョン選択 → デプロイ）で行う
- 既存デプロイの entryPoints が消えた場合、**鉛筆アイコンからの編集では復元できない**（バージョンだけ上がり 404 のまま）。新しいデプロイを作り直す：
  1. `gas/appsscript.json` の `webapp` を目的の設定にして `clasp push`（API用は `"access": "ANYONE_ANONYMOUS"`、ログイン用は `"access": "DOMAIN"`。`executeAs` は両方 `USER_DEPLOYING`）
  2. `clasp version "説明"` で新バージョンを作成
  3. エディタUI「新しいデプロイ」または Apps Script API `projects.deployments.create`（`versionNumber` を指定）でデプロイ作成 → **新しい URL が発行される**
  4. 新しい URL を `index.html` の `GAS_API_URL` / `GAS_LOGIN_URL` に反映して push（生徒に配布済みの旧ログイン URL は使えなくなるので周知が必要）
  5. 不要になった 404 の旧デプロイは削除する
- 手動実行用の関数: `createManualDocs()`（生徒用・教職員用マニュアル生成）、`createMigrationDoc()`（アカウント移行手順書生成）
- 詳細な API 契約は `.clinerules/10-api-contract.md`、変更時の検証手順は `.clinerules/40-gas-rules.md` を参照
