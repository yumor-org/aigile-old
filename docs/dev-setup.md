# 開発環境セットアップガイド

## 1. 前提条件

| ツール  | バージョン |
| ------- | ---------- |
| Node.js | 24+        |
| Git     | 最新       |
| VS Code | 最新       |

## 2. リポジトリのクローンと依存関係のインストール

```bash
git clone <repository-url>
cd monza-aigile
npm install
```

## 3. VS Code 拡張機能のインストール

以下の拡張機能をインストールしてください：

| 拡張機能                      | ID                       | 用途                         |
| ----------------------------- | ------------------------ | ---------------------------- |
| **Prettier - Code formatter** | `esbenp.prettier-vscode` | コードフォーマット           |
| **ESLint**                    | `dbaeumer.vscode-eslint` | リント（コード品質チェック） |

### インストール方法

#### VS Code の GUI から

1. サイドバーの拡張機能アイコン（四角形）をクリック
2. 検索欄に ID を入力（例: `esbenp.prettier-vscode`）
3. 「インストール」をクリック

#### コマンドラインから

```bash
code --install-extension esbenp.prettier-vscode
code --install-extension dbaeumer.vscode-eslint
```

## 4. VS Code プロジェクト設定

`.vscode/settings.json` はリポジトリに含まれており、以下が自動で有効になります：

- **保存時に自動フォーマット**（Prettier）
- **保存時に ESLint 自動修正**

追加の設定は不要です。

## 5. ビルドとテスト

```bash
# ビルド
npm run build

# テスト
npm test

# 型チェックのみ
npm run typecheck
```

## 6. コード品質コマンド

```bash
# ESLint チェック
npm run lint

# ESLint 自動修正
npm run lint:fix

# Prettier でフォーマット適用
npm run format

# フォーマットチェック（CI 向け）
npm run format:check
```

## 7. 開発ワークフロー

1. ファイルを編集し保存 → Prettier + ESLint が自動で適用される
2. コミット前に確認:
   ```bash
   npm run typecheck && npm run lint && npm run format:check
   ```
3. 問題があれば修正:
   ```bash
   npm run lint:fix && npm run format
   ```

## 8. aigile 設定ファイル

本リポジトリの開発では `.aigile/config.json` が設定ファイルとして使用されます。

```json
{
  "baseBranch": "aigile-dev",
  "productOwner": "your-github-username",
  "githubApp": {
    "appId": "123456",
    "installationId": "7890123",
    "privateKeyRef": "env:AIGILE_GITHUB_APP_PRIVATE_KEY"
  }
}
```

- `baseBranch`: aigile がタスク実装時にベースとするブランチ名
- このリポジトリでは `aigile-dev` ブランチをベースとして開発を行います
- `productOwner`: L1/L2/L3 ドキュメント整理PRのデフォルトレビュアーに指定する GitHub ユーザー名。CLI の `--reviewer` オプションが指定された場合はそちらが優先されます
- `githubApp.appId`: GitHub App の App ID
- `githubApp.installationId`: 対象リポジトリにインストールした GitHub App の Installation ID
- `githubApp.privateKeyRef`: 秘密鍵の参照先。`env:{変数名}` または `github-secret:{secret名}` を指定し、秘密鍵の実値は設定ファイルへ保存しません

<!-- ## 9. PullRequest の auto merge 設定（TODO）

将来的に、
- プロジェクトごとに設定したCI/CDがパスしなければマージ不可
- プロジェクトごとに設定したCI/CDがパスしたらPRを自動マージ
するような設定の追加を検討します。
