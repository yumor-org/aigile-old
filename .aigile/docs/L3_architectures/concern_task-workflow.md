---
doc:
  id: 'arch:concern_task-workflow'
  title: 'タスク実装ワークフロー 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:task-workflow'
      relation: 'implements'
    - ref: 'spec:github-app-identity'
      relation: 'constrained_by'
  updated: '2026-04-21'
---

# タスク実装ワークフロー 基本設計

## 1. 概要

[タスク実装ワークフロー 要件](../L2_specifications/task-workflow.md) を実現するための基本設計を定める。

`npx aigile task <issue-number>` を起点として、Issue 解析 → 設計＆実装 → PR 作成 → レビュー＆自動マージの 4 フェーズを直列に実行する。
各フェーズは `TaskWorkflowOrchestrator` が制御し、それぞれ独立した UseCase として実装する。
GitHub 上の書き込み操作と git の commit / push は、[GitHub App 操作主体 基本設計](concern_github-app-identity.md) で定義した共通認証コンテキストを通じて実行する。

AI レビューの詳細設計は [AI レビュー 基本設計](concern_ai-review.md)、
マージゲートの詳細設計は [マージゲート 基本設計](concern_merge-gate.md) を参照。

## 2. 設計内容

### ワークフロー全体フロー

```mermaid
sequenceDiagram
    participant CLI as TaskWorkflowCommand
    participant Auth as GitHubAppAuthenticator
    participant Orch as TaskWorkflowOrchestrator
    participant P1 as ParseIssueUseCase
    participant P2 as DesignAndImplementUseCase
    participant P3 as CreatePullRequestUseCase
    participant P4R as ReviewUseCase
    participant P4M as AutoMergePullRequestUseCase

    CLI->>Auth: GitHub App 認証コンテキスト解決
    Auth-->>CLI: GitHubAppExecutionContext
    CLI->>Orch: execute(issueNumber, context)
    Orch->>P1: execute(issueNumber)
    P1-->>Orch: TaskIssue
    Orch->>P2: execute(issue)
    P2-->>Orch: DesignAndImplementation
    Orch->>P3: execute(issue, designResult)
    P3-->>Orch: PullRequest
    Orch->>P4R: execute(issue, designResult)
    P4R-->>Orch: ReviewResult
    Orch->>P3: postReviewComment(pr, review)
    alt autoMerge.enabled
        Orch->>P4M: execute(pr, review)
    end
```

### コンポーネント構成

```mermaid
classDiagram
    class TaskWorkflowCommand {
        +run(issueNumber, options)
    }
    class TaskWorkflowOrchestrator {
        +execute(issueNumber, context) Promise~void~
    }
    class ParseIssueUseCase {
        +execute(issueNumber) Promise~TaskIssue~
    }
    class DesignAndImplementUseCase {
        +execute(issue) Promise~DesignAndImplementation~
    }
    class CreatePullRequestUseCase {
        +execute(issue, designResult) Promise~PullRequest~
    }
    class ReviewUseCase {
        +execute(issue, designResult) Promise~ReviewResult~
    }
    class AutoMergePullRequestUseCase {
        +execute(pr, review) Promise~void~
    }

    TaskWorkflowCommand --> TaskWorkflowOrchestrator
    TaskWorkflowOrchestrator --> ParseIssueUseCase
    TaskWorkflowOrchestrator --> DesignAndImplementUseCase
    TaskWorkflowOrchestrator --> CreatePullRequestUseCase
    TaskWorkflowOrchestrator --> ReviewUseCase
    TaskWorkflowOrchestrator --> AutoMergePullRequestUseCase
```

### フェーズ詳細

#### Phase 1: Issue 解析（ParseIssueUseCase）

```mermaid
flowchart TD
    A[issueNumber 受け取り] --> B[IIssueGateway.fetchIssue]
    B --> C{必須セクション検証}
    C -- 不足あり --> D[エラーログ + 終了コード 1]
    C -- OK --> E[Issue ラベルを in-progress に更新]
    E --> F[TaskIssue エンティティ返却]
```

Task Issue の本文から以下のセクションを抽出し `TaskIssue` エンティティに変換する:

| セクション見出し             | フィールド               | 必須 |
| ---------------------------- | ------------------------ | ---- |
| `## タスク概要`              | `summary`                | Yes  |
| `## 要件`                    | `requirements`           | Yes  |
| `## 受け入れ条件`            | `acceptanceCriteria`     | Yes  |
| `## 技術コンテキスト`        | `technicalContext`       | No   |
| `## 親ストーリー Issue 番号` | `parentStoryIssueNumber` | No   |

#### Phase 2: 設計＆実装（DesignAndImplementUseCase）

```mermaid
flowchart TD
    A[baseBranch を fetch・checkout] --> B[feature ブランチ作成]
    B --> C[IPromptRenderer でプロンプト生成]
    C --> D[IAIService.invoke タイムアウト付き]
    D --> E{タイムアウト?}
    E -- Yes --> F[WorkflowError timedOut=true を throw]
    E -- No --> G[変更をコミット・プッシュ]
    G --> H[DesignAndImplementation エンティティ返却]
```

ブランチ名は `BranchName` Value Object が Issue 番号とタイトルから生成する:

```
task/{issueNumber}/{kebab-case-title}
```

作業ログは `TeeLogger` により `.aigile/worklog/task_{issueNumber}.txt` にリアルタイム書き込みされ、レビューフェーズで参照される。

#### Phase 3: PR 作成（CreatePullRequestUseCase）

AI がコミット差分と TaskIssue をもとに PR 本文を生成し、`IPullRequestGateway.create()` で PR を作成する。
PR 作成後、Issue ラベルを `in-review` に更新する。

#### Phase 4: レビュー＆自動マージ

- `ReviewUseCase` がコード差分・作業ログ・受け入れ条件をもとに AI レビューを実行する（詳細: [AI レビュー 基本設計](concern_ai-review.md)）
- レビュー結果を PR コメントとして投稿する
- `autoMerge.enabled` が `true` の場合、`AutoMergePullRequestUseCase` がマージゲートを評価してマージする（詳細: [マージゲート 基本設計](concern_merge-gate.md)）
- Phase 1 のラベル更新、Phase 3 の PR 作成、Phase 4 のレビュー結果投稿・マージ、およびレビュー中の修正 commit / push は同一の GitHub App コンテキストを用いて実行する

### タイムアウト処理

```mermaid
flowchart TD
    A[Phase 2 タイムアウト] --> B[WorkflowError timedOut=true]
    B --> C[Phase 3 PR 作成スキップ]
    C --> D[ReviewResult approved=false で設定]
    D --> E[マージゲートによりブロック]

    F[Phase 4 レビュー タイムアウト] --> G[ReviewResult approved=false で設定]
    G --> E
```

### レイヤー配置

```
src/
  adapter/
    cli/
      TaskWorkflowCommand.ts        ← CLI エントリーポイント（task / setup サブコマンド）
    config/
      WorkflowConfig.ts             ← 設定読み込み（JSON / 環境変数 / CLI オプション）
      MergeGateFactory.ts           ← 設定 → MergeGate[] 変換
  application/
    ports/
      IAIService.ts
      IGitGateway.ts
      IIssueGateway.ts
      ILabelGateway.ts
      IPullRequestGateway.ts
      IPromptRenderer.ts
      ILogger.ts
      IMergeGate.ts
    usecases/
      ParseIssueUseCase.ts
      DesignAndImplementUseCase.ts
      CreatePullRequestUseCase.ts
      ReviewUseCase.ts
      AutoMergePullRequestUseCase.ts
      PickNextIssueUseCase.ts       ← issue-number 省略時の自動選択
      SetupRepositoryUseCase.ts
    TaskWorkflowOrchestrator.ts     ← 4フェーズのオーケストレーション
  domain/
    entities/
      TaskIssue.ts
      DesignAndImplementation.ts
      PullRequest.ts
      ReviewResult.ts
    value-objects/
      IssueNumber.ts
      BranchName.ts
      CommitMessage.ts
    errors/
      WorkflowError.ts              ← フェーズ・タイムアウト情報付きエラー
  infrastructure/
    github-app/
      GitHubAppAuthenticator.ts      ← GitHub App 設定解決・Installation Token 取得
      SecretResolver.ts              ← privateKeyRef から秘密鍵参照を解決
    ai/
      CliAIService.ts               ← gh copilot CLI ラッパー
    git/
      GitCliGateway.ts
    github/
      GhCliIssueGateway.ts
      GhCliLabelGateway.ts
      GhCliPullRequestGateway.ts
    logger/
      TeeLogger.ts                  ← コンソール + ファイルへの二重出力
      ConsoleLogger.ts
    merge-gates/
      AIReviewGate.ts
      WorkflowGate.ts
    prompt/
      SimplePromptRenderer.ts
    shell/
      BashRunner.ts
  composition.ts                    ← DI composition root
  main.ts                           ← CLI エントリーポイント
  prompts/                          ← AI プロンプトテンプレート（Markdown）
  templates/                        ← GitHub セットアップ用ファイル
```

## 3. 設計上の決定事項

| 決定事項                                      | 内容と理由                                                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Orchestrator パターン**                     | `TaskWorkflowOrchestrator` が 4 フェーズを直列に制御する。各 UseCase はフェーズ単位で独立しており、単体テストが容易。                          |
| **タイムアウト時の安全側倒**                  | タイムアウトは `WorkflowError(timedOut: true)` として伝播し、`approved: false` に帰結する。未レビューのコードが自動マージされない設計。        |
| **TeeLogger による二重ログ**                  | コンソール出力と `.aigile/worklog/` ファイルへの同時書き込みにより、リアルタイム確認と後続フェーズ（AI レビュー）でのログ参照を両立する。 |
| **Value Object による型安全性**               | `IssueNumber`・`BranchName`・`CommitMessage` で入力値を検証し、不正な値がドメイン内に混入しない。                                              |
| **composition.ts を composition root に集約** | 全依存関係の組み立てを 1 ファイルに集約し、UseCase がインフラ実装を知らない構造を維持する。テスト時はここのみ差し替える。                      |
| **GitHub App 認証をワークフロー全体で共有**   | Issue ラベル更新、PR 作成、レビューコメント投稿、マージ、修正後 push の主体を一貫させるため、開始時に解決した GitHub App コンテキストを全フェーズで再利用する。 |
| **ユーザー環境から git 主体を切り離す**       | commit author / committer と push 認証をグローバル `git config` や個人 `gh auth` に依存させると操作主体がぶれるため、実行ごとに bot identity を明示設定する。 |
