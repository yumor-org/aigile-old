# aigile タスク実装ワークフロー 利用ガイド

## 概要

`aigile` は、GitHub Issue を入力として「Issue 解析→設計＆実装→PR 作成→レビュー」の4フェーズを自動実行するワークフローツールです。

## 前提条件

| ツール                   | バージョン | 用途                                            |
| ------------------------ | ---------- | ----------------------------------------------- |
| Node.js                  | 24+ (LTS)  | ランタイム                                      |
| `gh` CLI                 | 最新       | GitHub 操作（要認証）                           |
| `git`                    | 最新       | バージョン管理                                  |
| GitHub Copilot CLI / Claude CLI | 最新 | AI フェーズ実行（`aiVendor` で選択／要認証）   |
| PowerShell Core (`pwsh`) | 7+         | AI エージェントのシェル実行（Windows のみ必須） |

## セットアップ

### 必須ツールのインストール

```bash
# GitHub CLI（Issue / PR 操作に必要）
winget install --id GitHub.cli   # Windows
brew install gh                   # macOS

# GitHub 認証
gh auth login

# PowerShell Core（Windows のみ。gh copilot がシェル実行に pwsh.exe を必要とするため）
winget install Microsoft.PowerShell
# Pathが設定されるはずなのでPC再起動後、PowerSellを起動し `pwsh --version`  →  PowerShell 7.x.x と表示されれば OK

# AI Coding Agent CLI（AI フェーズに必要。aiVendor に応じていずれかをインストール）
# - GitHub Copilot を使う場合
npm install -g @github/copilot
# - Claude を使う場合
npm install -g @anthropic-ai/claude-code
```

### AI ベンダーの選択

aigile は裏で動く AI Coding Agent として **GitHub Copilot** と **Claude** をサポートしています。`.aigile/config.json` の `aiVendor` で切り替えてください（未指定時は `copilot`）。

```json
{
  "aiVendor": "claude"
}
```

| 値 | 既定の実行コマンド | 備考 |
| --- | --- | --- |
| `copilot`（既定） | `gh copilot -- --allow-all-tools -p` | `@github/copilot` の導入が必要。ローカルは `gh auth login`、CI は `GITHUB_TOKEN` (`permissions: models: read`) で実行可 |
| `claude` | `claude --dangerously-skip-permissions -p` | `@anthropic-ai/claude-code` の導入が必要。ローカルは `claude login`（個人サブスク）、CI は `ANTHROPIC_API_KEY` 必須 |

環境変数 `AIGILE_AI_VENDOR` でも上書きできます（CI などで一時的に切り替える用途を想定）。

上記既定コマンドで足りない場合は `aiCommand` で完全上書きできます（プロンプトは最後の引数として渡されます）。

```json
{
  "aiVendor": "claude",
  "aiCommand": "claude --dangerously-skip-permissions --model sonnet -p"
}
```

#### CI（GitHub Actions）での認証ガイド

aigile の各ワークフローは GitHub Actions 上で複数ユーザーのイベント（Issue 作成・PR コメント等）をトリガーに動作します。**個人ユーザーに紐づくサブスクリプション認証は CI での共用利用に適さない**ため、ベンダーごとに以下の経路を使用してください。

| ベンダー | CI での推奨認証 | 個人サブスクリプションでの CI 共用 |
| --- | --- | --- |
| `copilot` | `GITHUB_TOKEN`（`permissions: models: read`）。repo / org に紐づき複数ユーザー トリガーで利用可 | — |
| `claude` | **`ANTHROPIC_API_KEY`**（Anthropic API、組織課金） | ✗ 規約上不可。`claude login` の個人サブスクはローカル開発専用 |

`claude` を CI で利用する場合、aigile は実行時に `ANTHROPIC_API_KEY` が空でない値で設定されていることを確認し、未設定なら早期にエラーで停止します（規約違反となる構成での偶発的な実行を防ぐため）。

CI 環境は `GITHUB_ACTIONS=true` または `CI=true` で検知します。ローカル開発時はこのチェックは行われず、個人サブスクリプション（`claude login`）で動作します。

GitHub Actions の設定例:

```yaml
jobs:
  aigile-task:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write
      issues: write
      models: read  # copilot 利用時のみ必要
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm install -g @anthropic-ai/claude-code  # aiVendor=claude の場合
      - run: npx aigile task
        env:
          # aiVendor=claude の場合に必須（repo secret に保存）
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          # aiVendor=copilot の場合は GITHUB_TOKEN を使用
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

> **注意**: Claude Code CLI の個人サブスクリプション（Pro / Max プラン）は Anthropic の利用規約上「単一個人による利用」が前提です。複数ユーザーのイベントをトリガーに共用する CI/CD で個人ログインを使うと規約違反となるため、必ず `ANTHROPIC_API_KEY` を利用してください。最新の規約は Anthropic 公式サイトでご確認ください。

### セットアップ（GitHub App）

aigile が GitHub 上で行う操作（Issue 作成・PR 作成・コメント投稿など）は、専用の GitHub App アカウント（独自のアイコン・名前）として表示されます。これを有効にするには、リポジトリ管理者が以下を**手動で一度だけ**実施してください。

1. **GitHub App を作成する**
   GitHub の Settings > Developer settings > GitHub Apps > **New GitHub App** から作成し、任意の名前・アイコンを設定します（例: `monza-aigile` や `<organization>-aigile`）
2. **対象リポジトリにインストールする**
   作成した App をリポジトリにインストールします（ブラウザ操作が必要です）
3. **認証情報を設定に登録する**
   App ID / Installation ID / 秘密鍵参照を `.aigile/config.json` に設定し、秘密鍵の実値は環境変数または機密ストアに保存します

> GitHub App の作成とインストールは GitHub の UI（ブラウザ）操作が必要であり、CLI から完全に自動化することはできません。
> `aigile` という名前は GitHub 上のアカウント `@aigile` で使用されているため、GitHub App 名としては掛かづた別名を使用してください。

### セットアップ（GitHub リポジトリ）

導入先リポジトリで以下を実行してください。ラベルの登録・Issue/PR テンプレートのコピー・設定ファイルの作成をまとめて行います：

```bash
npx aigile setup-for-github-repository \
  --base-branch <base-branch> \
  --app-id <github-app-id> \
  --installation-id <github-app-installation-id> \
  --private-key-path <path-to-pem> \
  --anthropic-api-key <anthropic-api-key>
```

`--base-branch` を省略した場合は `develop` が使用されます。
`--app-id` / `--installation-id` / `--private-key-path` を省略した場合は対話プロンプトで入力を求められます。env 変数（`AIGILE_GITHUB_APP_ID` / `AIGILE_GITHUB_INSTALLATION_ID` / `AIGILE_GITHUB_APP_PRIVATE_KEY_PATH`）でも指定可能です。
GitHub App を後で設定したい場合は `--skip-github-app` を指定してください。CI 等の非対話環境では `--non-interactive` を併用し、未指定の値があれば失敗させます。

`--anthropic-api-key` は `aiVendor=claude` を CI で利用する場合に設定する Anthropic API キーです。値を渡すと `ANTHROPIC_API_KEY` という名前で GitHub Actions Secret に登録され、各ワークフローから利用可能になります。env 変数 `AIGILE_ANTHROPIC_API_KEY` でも指定できます。対話モードで未指定の場合は空欄入力でスキップでき、`--skip-anthropic-api-key` で明示的にスキップも可能です。非対話モード（`--non-interactive`）かつ未指定の場合はサイレントにスキップされます（GitHub App 認証情報のように失敗扱いとはなりません）。

実行内容：

1. **ラベルの登録** — aigile が使用する GitHub ラベルをリポジトリに作成
2. **セットアップ PR の作成** — 以下の変更をまとめて 1 つの PR として作成
   - `.gitignore` に `node_modules/` を追加
   - `.github/ISSUE_TEMPLATE/` と `.github/PULL_REQUEST_TEMPLATE/` にテンプレートファイルをコピー
   - `.aigile/config.json` を作成し `baseBranch` と（指定時は） `githubApp` ブロックを設定
3. **GitHub App Private Key の登録**（`--skip-github-app` を指定しない場合）— 指定された PEM ファイルの内容を `AIGILE_GITHUB_APP_PRIVATE_KEY` という名前で **リポジトリの GitHub Actions Secret** に登録（`gh secret set` 経由）。値はサブプロセスの標準入力経由で渡されるため、引数やプロセスリスト・一時ファイルには残りません。
4. **Anthropic API Key の登録**（`--anthropic-api-key` を指定した場合または対話入力した場合）— 受け取った API キーを `ANTHROPIC_API_KEY` という名前で **リポジトリの GitHub Actions Secret** に登録します。指定がない・スキップ指定の場合は登録しません。

### ビルド

```bash
npm install
npm run build
npm link
```

### 導入先リポジトリでのセットアップ

```bash
cd /path/to/your-project

# aigile をリンク（aigile 側で npm link 実行済みが前提）
npm link aigile

# ラベル登録・Issue/PR テンプレート追加・設定ファイル作成をまとめて実行
npx aigile setup-for-github-repository --base-branch <base-branch>
# 例: npx aigile setup-for-github-repository --base-branch develop
```

セットアップ後の `.aigile/config.json` の例（`--app-id` / `--installation-id` / `--private-key-path` を指定して実行した場合）：

```json
{
  "baseBranch": "develop",
  "githubApp": {
    "appId": "123456",
    "installationId": "7890123",
    "privateKeyRef": "github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY"
  }
}
```

`appId` / `installationId` は秘密情報ではないため commit されます。`privateKeyRef` は **値そのものではなく Secret への参照** で、PEM 本体は GitHub Actions Secret（`AIGILE_GITHUB_APP_PRIVATE_KEY`）にセットアップ時に自動登録されます。

> **重要**: `baseBranch` にはリポジトリの開発用ベースブランチ（`develop` など）を設定してください。  
> `npx aigile task` 実行時に、このブランチの最新をチェックアウト・プルしてから実装用ブランチを作成します。

### 登録されるラベル一覧

セットアップコマンドにより、以下のラベルがリポジトリに作成されます：

#### Task Issue ステータス（タスク固有のステータスラベル）

| ラベル名                         | 色    | 説明         |
| -------------------------------- | ----- | ------------ |
| `aigile:task:status:ready`       | 🟢 緑 | 実装着手可能 |
| `aigile:task:status:in-progress` | 🟡 黄 | 実装中       |
| `aigile:task:status:in-review`   | 🔵 青 | レビュー中   |

#### 優先度（Story/Task Issue 共通の優先度ラベル）

| ラベル名                               | 色    | 説明               |
| -------------------------------------- | ----- | ------------------ |
| `aigile:issue:priority:P0-immediately` | 🔴 赤 | 最優先（即時対応） |
| `aigile:issue:priority:P1-high`        | 🟠 橙 | 優先度: 高         |
| `aigile:issue:priority:P2-medium`      | 🟡 黄 | 優先度: 中         |
| `aigile:issue:priority:P3-low`         | 🟢 緑 | 優先度: 低         |

#### Issue タイプ

| ラベル名                  | 色    | 説明                   |
| ------------------------- | ----- | ---------------------- |
| `aigile:issue:type:story` | 🔵 青 | Issue 種別: ストーリー |
| `aigile:issue:type:task`  | 🔵 青 | Issue 種別: タスク     |

#### Story Issue ステータス

Story Issue は `aigile:story:status:ready` ラベルを手動で付与することでワークフローの対象となります。
以降、要求整理→要件定義→基本設計→タスク分解の各フェーズに応じてラベルが遷移します。

| ラベル名                             | 色    | 説明             |
| ------------------------------------ | ----- | ---------------- |
| `aigile:story:status:ready`          | 🟢 緑 | ワークフロー対象 |
| `aigile:story:status:req-reviewing`  | 🟡 黄 | 要求整理中       |
| `aigile:story:status:req-fixed`      | 🟢 緑 | 要求整理完了     |
| `aigile:story:status:spec-reviewing` | 🟡 黄 | 要件定義中       |
| `aigile:story:status:spec-fixed`     | 🟢 緑 | 要件定義完了     |
| `aigile:story:status:arch-reviewing` | 🟡 黄 | 基本設計中       |
| `aigile:story:status:arch-fixed`     | 🟢 緑 | 基本設計完了     |

#### Story Issue ラベルの状態遷移

```
（ラベルなし）
    ↓ ユーザーが手動で付与
aigle:story:status:ready
    ↓ 要求整理ワークフロー開始
aigle:story:status:req-reviewing
    ↓ 要求整理完了（PR マージ）
aigle:story:status:req-fixed
    ↓ 要件定義ワークフロー開始
aigle:story:status:spec-reviewing
    ↓ 要件定義完了（PR マージ）
aigle:story:status:spec-fixed
    ↓ 基本設計ワークフロー開始
aigle:story:status:arch-reviewing
    ↓ 基本設計完了（PR マージ）
aigle:story:status:arch-fixed
    ↓ タスク分解実行
(タスク分解後、各 Task Issue に aigile:task:status:ready が付与される)
```

## GitHub Actions での実行

aigile のすべてのコマンドは GitHub Actions の `workflow_dispatch` ワークフローとして実行できます。`setup-for-github-repository` コマンドを実行すると、以下のワークフローが `.github/workflows/` に自動配置されます。

### 必要なシークレット・変数の設定

リポジトリの Settings > Secrets and variables から以下を設定してください：

| 種別     | 名前                            | 値                                                                              |
| -------- | ------------------------------- | ------------------------------------------------------------------------------- |
| Variable | `AIGILE_GITHUB_APP_ID`          | GitHub App の App ID（`.aigile/config.json` の `githubApp.appId` と一致させる） |
| Secret   | `AIGILE_GITHUB_APP_PRIVATE_KEY` | GitHub App の秘密鍵（PEM 形式）                                                 |

### 各ワークフローの実行方法

GitHub の Actions タブから、または `gh workflow run` コマンドで実行します。

| ワークフロー                         | 対応コマンド                     | inputs                             |
| ------------------------------------ | -------------------------------- | ---------------------------------- |
| `aigile-task.yml`                    | `aigile task`                    | `issue_number`（省略時は自動選択） |
| `aigile-decompose.yml`               | `aigile decompose`               | `issue_number`（必須）             |
| `aigile-organize-requirements.yml`   | `aigile organize-requirements`   | `reviewer`（省略可）               |
| `aigile-organize-specifications.yml` | `aigile organize-specifications` | なし                               |
| `aigile-consider-architecture.yml`   | `aigile consider-architecture`   | なし                               |
| `aigile-review-response.yml`         | `aigile review-response`         | `pr_number`（必須）                |

```bash
# gh CLI での実行例
gh workflow run aigile-task.yml -f issue_number=42
gh workflow run aigile-decompose.yml -f issue_number=10
gh workflow run aigile-review-response.yml -f pr_number=55
gh workflow run aigile-organize-requirements.yml
```

### 認証の仕組み

| 用途                                 | トークン                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| `git push`（ブランチ作成・プッシュ） | GitHub App トークン（`actions/create-github-app-token` で生成）              |
| `gh` CLI 操作（Issue・PR 作成等）    | `GITHUB_TOKEN`（`contents: write`, `issues: write`, `pull-requests: write`） |
| `gh copilot`（AI 実行）              | `GITHUB_TOKEN`（`models: read`）                                             |
| aigile 内部の GitHub App 認証        | `AIGILE_GITHUB_APP_PRIVATE_KEY` シークレット                                 |

> `models: read` 権限は Copilot のサブスクリプションが Organization または個人アカウントに設定されている場合に有効です。
> GitHub Actions では `gh` のバージョンを固定してインストールし、組み込みの `gh copilot` コマンドを利用します（拡張 `github/gh-copilot` のインストールは行いません）。

---

## ローカルでの実行（従来の方法）

```bash
# 基本的な使い方
npx aigile task <issue-number>

# オプション付き
npx aigile task 23 --base-branch develop

# ヘルプ
npx aigile --help
```

## オプション

| オプション               | 説明                                   | デフォルト                             |
| ------------------------ | -------------------------------------- | -------------------------------------- |
| `--ai-timeout <ms>`      | AI タイムアウト (ms)                   | `1800000`                              |
| `--base-branch <branch>` | ベースブランチ（設定ファイルより優先） | `.aigile/config.json` の値 → `develop` |

## 設定ファイル

リポジトリルートに `.aigile/config.json` を配置することで、コマンドラインオプションを省略できます：

```json
{
  "baseBranch": "develop",
  "productOwner": "your-github-username",
  "githubApp": {
    "appId": "123456",
    "installationId": "7890123",
    "privateKeyRef": "env:AIGILE_GITHUB_APP_PRIVATE_KEY",
    "apiBaseUrl": "https://api.github.com"
  }
}
```

| フィールド                 | 説明                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `baseBranch`               | タスク実装時にベースとするブランチ名                                                                                 |
| `productOwner`             | L1/L2/L3 ドキュメント整理PRのデフォルトレビュアー（GitHub ユーザー名）。CLI の `--reviewer` オプションが優先されます |
| `githubApp.appId`          | GitHub App の App ID                                                                                                 |
| `githubApp.installationId` | 対象リポジトリにインストールした GitHub App の Installation ID                                                       |
| `githubApp.privateKeyRef`  | 秘密鍵の参照先。`env:{変数名}` または `github-secret:{secret名}` を指定し、秘密鍵の実値は保存しません                |
| `githubApp.apiBaseUrl`     | GitHub Enterprise Server などで API ベース URL を変更したい場合のみ指定                                              |

優先順位（高い順）: CLI オプション `--base-branch` > `.aigile/config.json` > 環境変数 `AI_WORKFLOW_BASE_BRANCH` > デフォルト（`develop`）

> **重要**: GitHub 書き込み系コマンドは `githubApp` 設定がない、必須項目が不足している、または `env:` で参照した秘密鍵環境変数が未設定の場合は開始前に失敗します。個人の `gh auth login` へフォールバックしません。

## 環境変数

| 変数                       | 説明                 |
| -------------------------- | -------------------- |
| `AI_WORKFLOW_AI_TIMEOUT`   | AI タイムアウト (ms) |
| `AI_WORKFLOW_BASE_BRANCH`  | ベースブランチ       |
| `AI_WORKFLOW_TEST_COMMAND` | テスト実行コマンド   |
| `AI_WORKFLOW_LINT_COMMAND` | リンター実行コマンド |

## ワークフローの流れ

### Phase 1: Issue 解析

Task Issue の内容をパースし、構造化データに変換します。Issue ラベルを `aigile:task:status:in-progress` に更新します。

### Phase 2: 設計＆実装

AI Coding Agent を呼び出し、設計と実装を一括実行します。フィーチャーブランチを作成し、変更をコミット・プッシュします。

### Phase 3: PR 作成

設計・変更内容を含む PR を作成し、Issue ラベルを `aigile:task:status:in-review` に更新します。

### Phase 4: レビュー

AI にコードレビューを依頼し、問題があれば修正を適用します。レビュー完了後、承認ステータスとサマリーを PR コメントとして自動投稿します。

## Task Issue の書き方

[`.github/ISSUE_TEMPLATE/task-issue.yml`](../.github/ISSUE_TEMPLATE/task-issue.yml) テンプレートに従って以下のセクションを記載してください：

- **タスク概要**（必須）
- **要件**（必須）
- **受け入れ条件**（必須）
- **技術コンテキスト**（任意）
- **親ストーリー Issue 番号**（任意）

## アーキテクチャ

Clean Architecture に基づき、4層で構成されています：

- **Domain Layer** — エンティティ・Value Object
- **Application Layer** — Use Case・Port (interface)
- **Infrastructure Layer** — gh/git CLI 実行・テンプレート展開
- **Adapter Layer** — CLI・設定

依存性逆転により、Infrastructure 層はテスト時にモック差し替え可能です。
