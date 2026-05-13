---
doc:
  id: 'arch:concern_github-app-identity'
  title: 'GitHub App 操作主体 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:github-app-identity'
      relation: 'implements'
  updated: '2026-04-21'
---

# GitHub App 操作主体 基本設計

## 1. 概要

[GitHub App 操作主体 要件](../L2_specifications/github-app-identity.md) を実現するための基本設計を定める。

aigile が GitHub 上で行う Issue / PR / コメント / ラベル / マージ / push などの書き込み操作は、ワークフローごとに別実装を持たず、**1 回の実行開始時に解決した GitHub App の認証コンテキスト**を全処理で共有する。
これにより、GitHub 上の表示主体、自己コメント除外、git の author / committer、API 認証を一貫させ、ユーザー個人の `gh auth login` 状態やグローバル `git config` に依存しない。

## 2. 設計内容

### 共通認証コンテキスト

各 GitHub 連携ワークフローは開始時に `GitHubAppExecutionContext` を解決し、以降の GitHub API 呼び出し・コメント投稿・push で共通利用する。

| フィールド           | 用途                                                                 |
| -------------------- | -------------------------------------------------------------------- |
| `appId`              | 監査ログ出力、および GitHub App JWT 発行元の識別                     |
| `installationId`     | 対象リポジトリ向け Installation Token の取得                         |
| `apiBaseUrl`         | GitHub Enterprise Server を含む GitHub API 宛先の統一                |
| `installationToken`  | `IGitHubGateway` / `IPullRequestGateway` / `IIssueGateway` の認証     |
| `actorLogin`         | 自己コメント除外、および GitHub 上の操作主体の識別                   |
| `gitAuthorName`      | コミット author / committer の明示設定                              |
| `gitAuthorEmail`     | コミット author / committer の明示設定                              |
| `pushCredential`     | feature ブランチ push 用の一時認証情報                               |

```mermaid
sequenceDiagram
    participant CLI as Workflow Command
    participant CFG as WorkflowConfig
    participant RES as SecretResolver
    participant APP as GitHubAppAuthenticator
    participant CTX as GitHubAppExecutionContext
    participant GH as GitHub Gateway群
    participant GIT as GitCliGateway

    CLI->>CFG: githubApp 設定を取得
    CFG-->>CLI: appId / installationId / privateKeyRef / apiBaseUrl
    CLI->>RES: privateKeyRef を解決
    RES-->>CLI: private key
    CLI->>APP: Installation Token と actor を解決
    APP-->>CTX: token / actorLogin / audit metadata
    CLI->>GH: context を注入して API 呼び出し
    CLI->>GIT: context を注入して commit / push
```

### 認証解決フロー

```mermaid
flowchart TD
    A["workflow start"] --> B[".aigile/config.json の githubApp を検証"]
    B --> C{"必須項目あり?"}
    C -- No --> E["不足項目を列挙して終了コード 1"]
    C -- Yes --> D["privateKeyRef を SecretResolver で解決"]
    D --> F{"秘密鍵解決成功?"}
    F -- No --> E
    F -- Yes --> G["GitHub App JWT を生成"]
    G --> H["Installation Token を取得"]
    H --> I["App actor 情報(login)を取得"]
    I --> J["GitHubAppExecutionContext を生成"]
    J --> K["各 Gateway / Git 操作へ注入"]
```

- `privateKeyRef` は `env:{変数名}` / `github-secret:{secret名}` のような参照のみを保持し、秘密鍵実値は設定ファイルに保存しない
- `githubApp` 設定不足、秘密鍵解決失敗、Installation Token 取得失敗、actor 情報解決失敗のいずれでも **ユーザー個人アカウントへフォールバックせず** 失敗として終了する
- 認証解決ログは `appId` / `installationId` / `apiBaseUrl` を出力対象とし、秘密鍵実値や token はログへ出力しない

### ワークフロー横断での適用先

| ワークフロー          | GitHub App コンテキストを利用する主な処理                                               |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `story` / `decompose` | Story / Task Issue の作成・更新、ラベル遷移、アーキレビュー PR 作成、関連コメント投稿    |
| `task`                | Issue ラベル更新、PR 作成、レビュー結果コメント投稿、マージ、レビュー修正後の push       |
| `review-response`     | 処理中マーカー投稿、レビュー返信、対応結果サマリー投稿、修正コミットの push              |

### Gateway / Git への注入方法

GitHub API 系 Gateway は `GitHubAppExecutionContext` から取得した Installation Token と `apiBaseUrl` を使って実行する。
`gh` CLI を併用する場合も、ユーザーのログイン状態ではなく、**その実行に限った環境変数または一時設定**として token を渡す。

git の commit / push は以下の方針で行う。

| 対象             | 設計方針                                                                 |
| ---------------- | ------------------------------------------------------------------------ |
| author/committer | グローバル `git config` を参照せず、実行単位のローカル設定または環境変数で明示 |
| push 認証        | Installation Token を用いた一時 credential を使用                           |
| 後処理           | 実行完了後に一時 credential を破棄し、永続的なユーザー設定変更を残さない      |

### actor 情報の共有

自己コメント除外や監査ログで利用するため、`actorLogin` はすべての GitHub 連携ワークフローから参照可能にする。
`review-response` では `actorLogin` とレビューコメント投稿者を比較して自己コメントを除外し、他ワークフローでは GitHub 上の表示主体確認およびログ出力に利用する。

## 3. 設計上の決定事項

| 決定事項                          | 内容と理由                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **実行単位で認証を 1 回だけ解決** | ワークフロー途中で認証方式や actor が変わると自己コメント除外・監査性・push 主体が不整合になるため、開始時に共通コンテキストを確定し全処理で共有する。 |
| **個人認証へのフォールバック禁止** | `gh auth login` や既存の個人トークンへフォールバックすると、GitHub 上の表示主体がユーザー個人に変化し要件違反となるため、設定不足時は明示的に失敗させる。 |
| **秘密情報は参照で管理**          | `.aigile/config.json` に秘密鍵の実値を置かず、`privateKeyRef` から機密情報ストアを解決することで、設定ファイルと PR に秘密情報が残らないようにする。 |
| **git identity を明示設定**       | commit author / committer と push 認証をユーザー環境から切り離し、GitHub 上の履歴と表示主体を App 運用用 bot identity に統一する。 |
| **actorLogin を共通公開**         | `review-response` の自己コメント除外と各ワークフローの監査ログに同じ識別子を使えるよう、actor 情報は共通コンテキストとして保持する。 |
