---
doc:
  id: 'arch:concern_story-workflow'
  title: 'ストーリーワークフロー 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:story-workflow'
      relation: 'implements'
    - ref: 'spec:document-management'
      relation: 'constrained_by'
    - ref: 'spec:github-app-identity'
      relation: 'constrained_by'
  updated: '2026-04-21'
---

# ストーリーワークフロー 基本設計

## 1. 概要

[ストーリーワークフロー 要件](../L2_specifications/story-workflow.md) を実現するための基本設計を定める。

本ワークフローは以下の 2 つの独立したサブワークフローで構成される:

| サブワークフロー         | CLI コマンド                                     | オーケストレーター           |
| ------------------------ | ------------------------------------------------ | ---------------------------- |
| **ドキュメント作成支援** | `npx aigile story <story-issue-number>`     | `StoryWorkflowOrchestrator`  |
| **タスク分解**           | `npx aigile decompose <story-issue-number>` | `DecomposeStoryOrchestrator` |

GitHub 上で発生する Issue / PR / ラベル / コメントの書き込み操作は、[GitHub App 操作主体 基本設計](concern_github-app-identity.md) で定義した共通認証コンテキストを用いて実行する。

## 2. 設計内容

### 2.1 ドキュメント作成支援ワークフロー

#### 処理フロー

```mermaid
flowchart TD
    S1["CLI: npx aigile story <number>"]
    S1A["GitHub App 認証コンテキスト解決"]
    S2["Phase 1: Story Issue 取得\nIIssueGateway.fetchIssue"]
    S3["Phase 2: ドキュメント生成\nGenerateDocumentsUseCase\n(IAIService)"]
    S4{"Phase 3: 整合性検証\nValidateDocConsistencyUseCase"}
    S5["Phase 4: アーキレビュー PR 作成\nCreateArchReviewPRUseCase\n(IPullRequestGateway)"]
    E1["エラーログ出力\n終了コード 1"]

    S1 --> S1A --> S2
    S2 --> S3
    S3 --> S4
    S4 -- 検証 OK --> S5
    S4 -- 検証 NG --> E1
    S5 --> DONE["PR URL を出力して完了"]
```

#### コンポーネント構成

```mermaid
classDiagram
    class StoryWorkflowCommand {
        +run(storyIssueNumber, options)
    }
    class StoryWorkflowOrchestrator {
        +execute(storyIssueNumber) Promise~void~
    }
    class GenerateDocumentsUseCase {
        +execute(storyIssue) Promise~GeneratedDocuments~
    }
    class ValidateDocConsistencyUseCase {
        +execute(docs) Promise~ValidationResult~
    }
    class CreateArchReviewPRUseCase {
        +execute(docs, storyIssue) Promise~PullRequest~
    }

    StoryWorkflowCommand --> StoryWorkflowOrchestrator
    StoryWorkflowOrchestrator --> GenerateDocumentsUseCase
    StoryWorkflowOrchestrator --> ValidateDocConsistencyUseCase
    StoryWorkflowOrchestrator --> CreateArchReviewPRUseCase
```

#### GenerateDocumentsUseCase の設計

AI に Story Issue の内容を渡し、L1/L2/L3 の各ドキュメントを一括生成させる。

AI への入力（プロンプト）:

- Story Issue のタイトル・本文
- [ドキュメント管理 要件](../L2_specifications/document-management.md) に定めるテンプレート（各層の形式）
- 既存ドキュメントの一覧（重複・衝突回避のため）

AI への出力仕様:

- 生成する各ファイルのパスと内容を構造化フォーマット（JSON または Markdown fence）で返す
- `SimplePromptRenderer` が `generate-docs.prompt.md` テンプレートを展開してプロンプトを組み立てる

生成ドキュメントのパス規則:

| 層          | パス                                                    |
| ----------- | ------------------------------------------------------- |
| L1 要求     | `.aigile/docs/L1_requirements/{feature-name}.md`   |
| L2 要件     | `.aigile/docs/L2_specifications/{feature-name}.md` |
| L3 基本設計 | `.aigile/docs/L3_architectures/concern_{name}.md`  |

#### ValidateDocConsistencyUseCase の設計

生成されたドキュメントのフロントマターを解析し、以下を検証する:

| 検証項目           | 検証内容                                                              |
| ------------------ | --------------------------------------------------------------------- |
| フロントマター形式 | `doc.id`・`doc.type`・`doc.status`・`doc.derives_from` が存在すること |
| 依存方向           | L2 が L1 を、L3 が L2 を参照していること（逆参照がないこと）          |
| 参照先の存在       | `derives_from` に記載されたドキュメント ID が実際に存在すること       |

検証は `IDocValidator` ポートで抽象化し、`FrontmatterDocValidator` が実装する。

#### アーキレビュー PR の設計

| 項目        | 値                                                                   |
| ----------- | -------------------------------------------------------------------- |
| ブランチ名  | `story/{storyIssueNumber}/arch-review`                               |
| PR タイトル | `[アーキレビュー] {Story Issue タイトル}`                            |
| PR 本文     | 生成ドキュメント一覧・Story Issue リンク・レビュー観点チェックリスト |

PR 作成、Story Issue への紐付けコメント、ラベル更新はすべて GitHub App コンテキストを使って実行し、実行ユーザーの `gh` ログイン状態に依存しない。

---

### 2.2 タスク分解ワークフロー

#### 処理フロー

```mermaid
flowchart TD
    D1["CLI: npx aigile decompose <number>"]
    D1A["GitHub App 認証コンテキスト解決"]
    D2["Phase 1: Story Issue 取得\nIIssueGateway.fetchIssue"]
    D3["Phase 2: 関連ドキュメント収集\nCollectRelatedDocsUseCase\n(FrontmatterDocCollector)"]
    D4{"Phase 3: 充足性チェック\nValidateDocSufficiencyUseCase"}
    D5["Phase 4: 実装計画立案\nPlanTasksUseCase\n(IAIService)"]
    D6{"--dry-run?"}
    D7["Phase 5: Task Sub-Issue 作成\nCreateTaskIssuesUseCase\n(IIssueGateway)"]
    E1["不足項目を全列挙してログ出力\n終了コード 1"]

    D1 --> D1A --> D2
    D2 --> D3
    D3 --> D4
    D4 -- 充足 --> D5
    D4 -- 不足 --> E1
    D5 --> D6
    D6 -- Yes --> PREV["実装計画プレビュー表示\n終了コード 0"]
    D6 -- No --> D7
    D7 --> DONE["作成 Task Issue 一覧を出力\n完了"]
```

#### コンポーネント構成

```mermaid
classDiagram
    class DecomposeCommand {
        +run(storyIssueNumber, options)
    }
    class DecomposeStoryOrchestrator {
        +execute(storyIssueNumber, options) Promise~void~
    }
    class CollectRelatedDocsUseCase {
        +execute(storyIssueNumber) Promise~CollectedDocuments~
    }
    class ValidateDocSufficiencyUseCase {
        +execute(docs) Promise~SufficiencyResult~
    }
    class PlanTasksUseCase {
        +execute(storyIssue, docs) Promise~TaskPlan[]~
    }
    class CreateTaskIssuesUseCase {
        +execute(storyIssueNumber, plans) Promise~TaskIssue[]~
    }
    class IDocCollector {
        <<interface>>
        +collectForStory(storyIssueNumber) Promise~CollectedDocuments~
    }
    class FrontmatterDocCollector {
        +collectForStory(storyIssueNumber) Promise~CollectedDocuments~
    }

    DecomposeCommand --> DecomposeStoryOrchestrator
    DecomposeStoryOrchestrator --> CollectRelatedDocsUseCase
    DecomposeStoryOrchestrator --> ValidateDocSufficiencyUseCase
    DecomposeStoryOrchestrator --> PlanTasksUseCase
    DecomposeStoryOrchestrator --> CreateTaskIssuesUseCase
    CollectRelatedDocsUseCase --> IDocCollector
    IDocCollector <|.. FrontmatterDocCollector
```

#### フロントマター依存グラフによるドキュメント収集

`FrontmatterDocCollector` は `derives_from` を下流方向へ再帰的に辿り、Story Issue に関連するドキュメントを自動収集する:

```
story:#42（入力）
  └── req:search-feature (derives_from: story:#42)      ← L1 収集
        └── spec:search-feature (derives_from: req:...) ← L2 収集
              ├── arch:concern_search (derives_from: spec:...) ← L3 収集
              └── arch:concern_xxx (constrained_by: ...)      ← L3 収集
```

#### Task Issue 作成の設計

- `IIssueGateway` に `createSubIssue(parentNumber, body)` メソッドを追加し、`gh issue create --parent` で Sub-Issue を作成する
- 各 Task Issue に `aigile:issue:type:task` および `aigile:task:status:ready` ラベルを付与する
- 既存 Sub-Issue を確認し、重複作成を防ぐ（べき等性の確保）
- Task Issue 作成・Sub-Issue 紐付け・ラベル付与は GitHub App アカウント主体で実行し、GitHub 上で aigile の操作であることを識別可能にする

#### Story Issue ラベル管理の設計

Story Issue のステータスは `aigile:story:status:*` ラベルで管理する。各ワークフローコマンドの実行前後でラベルを遷移させる:

- `organize-requirements` 開始時: `ready` → `req-reviewing`、完了（PR マージ）時: → `req-fixed`
- `organize-specifications` 開始時: `req-fixed` → `spec-reviewing`、完了（PR マージ）時: → `spec-fixed`
- `consider-architecture` 開始時: `spec-fixed` → `arch-reviewing`、完了（PR マージ）時: → `arch-fixed`

ラベルの遷移は `IIssueGateway.updateLabels` を使用して、前のステータスラベルの除去と新しいステータスラベルの付与を同時に行う。

### 2.3 レイヤー配置（新規追加分）

```
src/
  adapter/
    cli/
      StoryWorkflowCommand.ts          ← story サブコマンド
      DecomposeCommand.ts              ← decompose サブコマンド
  application/
    ports/
      IDocCollector.ts                 ← ドキュメント収集ポート（新規）
      IDocValidator.ts                 ← ドキュメント検証ポート（新規）
    usecases/
      GenerateDocumentsUseCase.ts      ← AI によるドキュメント一括生成
      ValidateDocConsistencyUseCase.ts ← 整合性検証
      CreateArchReviewPRUseCase.ts     ← アーキレビュー PR 作成
      CollectRelatedDocsUseCase.ts     ← 関連ドキュメント収集
      ValidateDocSufficiencyUseCase.ts ← 充足性検証
      PlanTasksUseCase.ts              ← AI による実装計画立案
      CreateTaskIssuesUseCase.ts       ← Task Sub-Issue 一括作成
    StoryWorkflowOrchestrator.ts       ← ドキュメント作成支援オーケストレーター
    DecomposeStoryOrchestrator.ts      ← タスク分解オーケストレーター
  infrastructure/
    docs/
      FrontmatterDocCollector.ts       ← フロントマター解析・依存グラフ収集
      FrontmatterDocValidator.ts       ← フロントマター整合性検証
  prompts/
    generate-docs.prompt.md            ← L1/L2/L3 ドキュメント生成プロンプト
    decompose.prompt.md                ← タスク分解プロンプト
```

## 3. 設計上の決定事項

| 決定事項                                               | 内容と理由                                                                                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **サブワークフローを独立した CLI コマンドに分離**      | ドキュメント生成とタスク分解はライフサイクルが異なる（前者はアーキレビューPRのマージを待つ必要がある）。独立したコマンドにすることで、それぞれを必要なタイミングで実行できる。 |
| **ドキュメント整合性検証を生成直後に実施**             | AI が誤った依存方向のドキュメントを生成した場合、PR 作成前に検出する。誤ったドキュメントが `docs/` に混入しないよう、早期フィードバックを提供する。                            |
| **フロントマター依存グラフによるドキュメント収集**     | タスク分解時に関連ドキュメントを手動管理せず、`derives_from` を辿って自動収集する。Story Issue との紐付けが `derives_from` に明示されているため、正確な収集が可能。            |
| **`IDocCollector` / `IDocValidator` ポートの新規追加** | ファイルシステム依存のロジックをインフラ層に隔離し、UseCase をテスト可能にする。                                                                                               |
| **`IIssueGateway.createSubIssue` の追加**              | gh CLI の `--parent` オプションを使用した Sub-Issue 作成を既存ポートの拡張として実装し、新ポートの追加を避ける。                                                               |
| **AI の出力形式の明示**                                | `GenerateDocumentsUseCase` が AI に対してファイルパスと内容を構造化フォーマットで返すよう指示することで、出力のパースを安定させる。                                            |
| **べき等性の確保（decompose）**                        | 同一 Story Issue に対して `decompose` を再実行した場合、既存 Sub-Issue を確認して重複作成を防ぐ。ネットワークエラー等でのリトライを安全にする。                                |
| **GitHub App 認証を開始時に解決**                      | PR 作成・コメント投稿・ラベル更新・Task Issue 作成の主体を統一するため、ワークフロー開始時に認証コンテキストを解決し、後続の Gateway 処理へ共有する。                           |
