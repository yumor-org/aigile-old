---
doc:
  id: 'arch:concern_pr-review-response'
  title: 'PRレビューコメント対応 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:pr-review-response'
      relation: 'implements'
    - ref: 'spec:github-app-identity'
      relation: 'constrained_by'
  updated: '2026-04-21'
---

# PRレビューコメント対応 基本設計

## 1. 概要

[PRレビューコメント対応 要件](../L2_specifications/pr-review-response.md) を実現するための基本設計を定める。

`npx aigile review-response <pr-number>` を起点として、PR に投稿されたレビューコメントを収集・解析し、
コード修正またはコメント返信（あるいは両方）を実行した後、対応結果サマリーを PR コメントとして報告する。
`ReviewResponseOrchestrator` が一連の処理を制御し、各ステップを独立した UseCase として実装する。
GitHub 上の処理開始マーカー、返信コメント、結果サマリー、修正後 push は、[GitHub App 操作主体 基本設計](concern_github-app-identity.md) で定義した共通認証コンテキストで実行する。

## 2. 設計内容

### ワークフロー全体フロー

```mermaid
sequenceDiagram
    participant CLI as ReviewResponseCommand
    participant Auth as GitHubAppAuthenticator
    participant Orch as ReviewResponseOrchestrator
    participant CC as CollectReviewCommentsUseCase
    participant DC as CheckDuplicateProcessingUseCase
    participant AI as AnalyzeReviewCommentsUseCase
    participant EX as ExecuteReviewResponseUseCase
    participant RP as ReportReviewResponseUseCase
    participant PR as IPullRequestGateway
    participant Git as IGitGateway
    participant AIS as IAIService

    CLI->>Auth: GitHub App 認証コンテキスト解決
    Auth-->>CLI: GitHubAppExecutionContext
    CLI->>Orch: execute(prNumber, options, context)
    Orch->>CC: execute(prNumber)
    CC->>PR: getPullRequest(prNumber)
    CC->>PR: getReviewComments(prNumber)
    CC-->>Orch: ReviewComment[]（自己コメント除外済み）
    Orch->>DC: check(prNumber)
    DC->>PR: getComments(prNumber)
    alt 処理中マーカーあり
        DC-->>Orch: already processing
        Orch-->>CLI: スキップして終了コード 0
    end
    DC->>PR: addComment(processingMarker)
    Orch->>AI: execute(pr, diff, comments)
    AI->>Git: diffAgainstBase(baseBranch)
    AI->>AIS: invoke(prompt)
    AI-->>Orch: CommentAction[]
    Orch->>EX: execute(actions)
    EX->>Git: commitAll / push（fix+reply の場合）
    EX->>PR: replyToComment（reply / fix+reply / unable）
    EX-->>Orch: ExecutionResult[]
    Orch->>RP: execute(prNumber, results)
    RP->>PR: addComment(resultSummary)
    RP->>PR: deleteComment(processingMarker)
```

### コンポーネント構成

```mermaid
classDiagram
    class ReviewResponseCommand {
        +run(prNumber, options)
    }
    class ReviewResponseOrchestrator {
        +execute(prNumber, options, context) Promise~void~
    }
    class CollectReviewCommentsUseCase {
        +execute(prNumber) Promise~ReviewComment[]~
    }
    class CheckDuplicateProcessingUseCase {
        +check(prNumber) Promise~DuplicateCheckResult~
        +markProcessing(prNumber) Promise~string~
        +markDone(prNumber, markerCommentId) Promise~void~
    }
    class AnalyzeReviewCommentsUseCase {
        +execute(pr, diff, comments) Promise~CommentAction[]~
    }
    class ExecuteReviewResponseUseCase {
        +execute(actions) Promise~ExecutionResult[]~
    }
    class ReportReviewResponseUseCase {
        +execute(prNumber, results) Promise~void~
    }

    ReviewResponseCommand --> ReviewResponseOrchestrator
    ReviewResponseOrchestrator --> CollectReviewCommentsUseCase
    ReviewResponseOrchestrator --> CheckDuplicateProcessingUseCase
    ReviewResponseOrchestrator --> AnalyzeReviewCommentsUseCase
    ReviewResponseOrchestrator --> ExecuteReviewResponseUseCase
    ReviewResponseOrchestrator --> ReportReviewResponseUseCase
```

### 処理フロー（詳細）

```mermaid
flowchart TD
    A["CLI: npx aigile review-response <pr-number>"]
    B["Phase 1: PR 情報・レビューコメント収集\nCollectReviewCommentsUseCase"]
    C["自己コメント除外\n（Bot/App アカウントのコメントを除外）"]
    D{"Phase 2: 重複処理防止チェック\nCheckDuplicateProcessingUseCase"}
    E["処理開始マーカー投稿\n<!-- aigile:review-response:processing -->"]
    F["Phase 3: コメント解析\nAnalyzeReviewCommentsUseCase\n（IAIService）"]
    G{"--dry-run?"}
    H["対応方針をコンソール表示して終了"]
    I["Phase 4: 対応実行\nExecuteReviewResponseUseCase"]
    J["Phase 5: 結果報告\nReportReviewResponseUseCase"]
    K["処理開始マーカー削除\n完了マーカー付き結果サマリー投稿"]
    SKIP["スキップして終了コード 0"]
    ERR["エラーログ出力\n終了コード 1"]

    A --> B
    B --> C
    C --> D
    D -- 処理中マーカーあり --> SKIP
    D -- マーカーなし --> E
    E --> F
    F --> G
    G -- Yes --> H
    G -- No --> I
    I --> J
    J --> K
    K --> DONE["完了"]
    B -- APIエラー --> ERR
    F -- タイムアウト --> ERR2["タイムアウトを PR コメントに投稿\n終了コード 1"]
```

### 自己コメントの除外

`CollectReviewCommentsUseCase` は取得したコメントのうち、ワークフロー実行時に解決した `GitHubAppExecutionContext.actorLogin` が投稿者 login と一致するものを処理対象から除外する。
自己コメント判定は GitHub App 認証解決後に一度だけ確定した actor 情報を用い、実行環境の `GITHUB_ACTOR` やユーザー個別設定に依存しない。

### コメント解析（AnalyzeReviewCommentsUseCase）

AI には以下の情報を `review-response.prompt.md` テンプレート経由で渡す:

| データ               | ソース         |
| -------------------- | -------------- |
| PR 差分              | `IGitGateway.diffAgainstBase()` |
| レビューコメント一覧 | `IPullRequestGateway.getReviewComments()` |
| コメントスレッド構造 | `IPullRequestGateway.getReviewComments()` |

AI は各コメントに対して以下のいずれかのアクションを返す:

| アクション  | 説明                                                               |
| ----------- | ------------------------------------------------------------------ |
| `fix+reply` | コードを修正した上で、対応内容を返信コメントとして投稿する         |
| `reply`     | コメントとして説明・提案を返信する                                 |
| `skip`      | AI Agent 向けの指示でないため処理をスキップする                    |
| `unable`    | 対応できない（スコープ外・情報不足等）。その旨をコメントで返信する |

### 対応実行（ExecuteReviewResponseUseCase）

```mermaid
flowchart TD
    A[CommentAction[] を受け取り] --> B{アクション種別}
    B -- fix+reply --> C[IAIService でファイル修正]
    C --> D["git commitAll\n'fix: address review comments\nrefs #prNumber'"]
    D --> E[git push]
    E --> F[IPullRequestGateway.replyToComment]
    B -- reply --> F
    B -- unable --> G["IPullRequestGateway.replyToComment\n（対応不可の理由を返信）"]
    B -- skip --> H[何もしない]
    F --> I[ExecutionResult 記録]
    G --> I
    H --> I
```

- `fix+reply` アクションが複数ある場合、修正はすべて完了してから1つのコミットにまとめる
- コミットメッセージ: `fix: address review comments\n\nrefs #{prNumber}`
- `--dry-run` モードでは、コミット・プッシュ・コメント投稿を行わずアクション判定結果をコンソールに出力して終了する
- コメント返信と結果報告はすべて同一の GitHub App actor として投稿し、レビューアーが AI Agent の操作を識別できるようにする

### レイヤー配置

```
src/
  adapter/
    cli/
      ReviewResponseCommand.ts          ← review-response サブコマンド
  application/
    usecases/
      CollectReviewCommentsUseCase.ts   ← PR レビューコメント収集・自己コメント除外
      CheckDuplicateProcessingUseCase.ts ← 重複処理防止マーカー管理
      AnalyzeReviewCommentsUseCase.ts   ← AI によるコメント解析
      ExecuteReviewResponseUseCase.ts   ← コード修正・コメント返信の実行
      ReportReviewResponseUseCase.ts    ← 対応結果サマリー PR コメント投稿
    ReviewResponseOrchestrator.ts       ← 各フェーズのオーケストレーション
  domain/
    entities/
      ReviewComment.ts                  ← レビューコメントエンティティ
      CommentAction.ts                  ← アクション判定結果（fix+reply/reply/skip/unable）
      ExecutionResult.ts                ← 実行結果
  prompts/
    review-response.prompt.md           ← コメント解析用 AI プロンプトテンプレート
  infrastructure/
    github-app/
      GitHubAppAuthenticator.ts         ← GitHub App 設定解決・actor 情報取得
```

## 3. 設計上の決定事項

| 決定事項                                        | 内容と理由                                                                                                                                                                  |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Orchestrator パターンの踏襲**                 | 既存の `TaskWorkflowOrchestrator` / `StoryWorkflowOrchestrator` と同様に、`ReviewResponseOrchestrator` が各 UseCase を順次制御する。フェーズ単位でのテストが容易になる。   |
| **重複処理防止をマーカーコメントで管理**        | ロックファイルやデータベースを使わず、PR コメント（HTML コメント）をマーカーとして使用することで、インフラ依存を最小化しつつ冪等性を確保する。                              |
| **自己コメント除外を収集フェーズに集約**        | 自己コメントの除外ロジックを `CollectReviewCommentsUseCase` に閉じることで、後続の UseCase は「外部レビュアーのコメントのみ」を受け取るシンプルな責務を持つ。actor 判定も同じ場所に集中させる。 |
| **複数の `fix+reply` は1コミットにまとめる**    | 複数ファイルの修正を1つのコミットにまとめることで、コミット履歴を整理し、差分の追跡を容易にする。                                                                          |
| **既存ポートの再利用**                          | `IPullRequestGateway`・`IGitGateway`・`IAIService`・`IPromptRenderer` の既存ポートを再利用し、新規ポートの追加を最小限に抑える。Clean Architecture の原則を維持する。      |
| **自動マージはスコープ外**                      | 本ワークフローはレビューコメントへの対応のみを担い、マージは行わない。マージ処理は `AutoMergePullRequestUseCase`（タスク実装ワークフロー）の責務である。                   |
| **タイムアウト時は PR コメントで通知**          | AI 実行タイムアウト時は、処理が停止した旨を PR コメントとして投稿する。レビュアーが状況を把握できるよう、サイレントに失敗しない設計とする。                                |
| **GitHub App actor を唯一の自己判定基準にする** | App の login を共通認証コンテキストから取得し、処理マーカー・返信・集計コメントも同じ主体で投稿することで、自己コメント除外と監査表示を一貫させる。                         |
