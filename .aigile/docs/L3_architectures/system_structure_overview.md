---
doc:
  id: 'arch:system_structure_overview'
  title: 'システム全体構成'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:document-management'
      relation: 'implements'
    - ref: 'spec:story-workflow'
      relation: 'implements'
    - ref: 'spec:task-workflow'
      relation: 'implements'
    - ref: 'spec:ai-review'
      relation: 'implements'
    - ref: 'spec:merge-gate'
      relation: 'implements'
    - ref: 'spec:pr-review-response'
      relation: 'implements'
    - ref: 'spec:github-app-identity'
      relation: 'implements'
    - ref: 'arch:concern_document-management'
      relation: 'extends'
    - ref: 'arch:concern_story-workflow'
      relation: 'extends'
    - ref: 'arch:concern_task-workflow'
      relation: 'extends'
    - ref: 'arch:concern_ai-review'
      relation: 'extends'
    - ref: 'arch:concern_merge-gate'
      relation: 'extends'
    - ref: 'arch:concern_pr-review-response'
      relation: 'extends'
    - ref: 'arch:concern_github-app-identity'
      relation: 'extends'
  updated: '2026-04-21'
---

# システム全体構成

## 1. 概要

`aigile` は、GitHub Issue を起点として AI がソフトウェア開発の計画・実装・レビュー・マージを支援する CLI ツールである。

以下の 2 つのワークフローを提供する:

| ワークフロー                | CLI コマンド                                                                                  | 概要                                                                    |
| --------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| **ストーリーワークフロー**  | `npx aigile story` / `decompose`                                                         | Story Issue → ドキュメント生成 → アーキレビュー → Task Issue 分解       |
| **タスク実装ワークフロー**  | `npx aigile task`                                                                        | Task Issue → 設計＆実装 → PR 作成 → AI レビュー → 自動マージ            |
| **ドキュメント整理**        | `npx aigile organize-requirements` / `organize-specifications` / `consider-architecture` | L1/L2/L3 各層のドキュメントを AI が整理し PR を作成                     |
| **PR レビューコメント対応** | `npx aigile review-response`                                                             | PR のレビューコメントを AI が解析し、コード修正またはコメント返信を実行 |

## 2. システム構成

### ユーザーとシステムの全体像

```mermaid
C4Context
    title aigile システム全体構成

    Person(user, "開発者", "Story/Task Issue を作成・管理する")

    System(aiworkflow, "aigile CLI", "Story Issue 起点のドキュメント生成、Task Issue 起点の実装・マージを自動化する")

    System_Ext(github, "GitHub", "Issue / PR / Actions / Branch Protection")
    System_Ext(ai, "AI Agent\n(GitHub Copilot CLI)", "コード生成・レビュー・ドキュメント生成を担う")

    Rel(user, aiworkflow, "CLI コマンドを実行")
    Rel(aiworkflow, github, "gh CLI 経由で Issue / PR / CI を操作")
    Rel(aiworkflow, ai, "gh copilot CLI 経由でプロンプトを送信")
    Rel(user, github, "Story Issue / Task Issue を作成\nアーキレビュー PR をレビュー")
```

### ワークフロー連携図

```mermaid
flowchart LR
    subgraph Story["ストーリーワークフロー"]
        SI["Story Issue\n（要求チケット）"]
        DG["ドキュメント生成\nnpx aigile story"]
        AR["アーキレビュー PR\n（人がレビュー・マージ）"]
        DC["タスク分解\nnpx aigile decompose"]
        TI["Task Issue 群\n（実装チケット）"]

        SI --> DG --> AR --> DC --> TI
    end

    subgraph Task["タスク実装ワークフロー"]
        P1["Phase 1: Issue 解析"]
        P2["Phase 2: 設計＆実装"]
        P3["Phase 3: PR 作成"]
        P4["Phase 4: レビュー＆自動マージ"]

        TI --> P1 --> P2 --> P3 --> P4
    end

    subgraph Docs["ドキュメント（docs/）"]
        L1["L1 要求\n.aigile/docs/L1_requirements/"]
        L2["L2 要件\n.aigile/docs/L2_specifications/"]
        L3["L3 基本設計\n.aigile/docs/L3_architectures/"]
        L1 --> L2 --> L3
    end

    DG -.->|生成| Docs
    DC -.->|参照| Docs
    P2 -.->|参照| Docs
```

## 3. コンテナ構成

```mermaid
C4Container
    title aigile コンテナ構成

    Person(user, "開発者")

    Container(cli, "CLI アダプター", "TypeScript / Node.js", "コマンドライン引数のパース・設定読み込み・DI composition root")
    Container(app, "アプリケーション層", "TypeScript", "UseCase・Port インターフェース・オーケストレーター")
    Container(domain, "ドメイン層", "TypeScript", "エンティティ・Value Object・ドメインエラー")
    Container(infra, "インフラ層", "TypeScript", "GitHub App 認証・gh CLI・git CLI・ファイルシステム・ロガー")
    Container(prompts, "プロンプトテンプレート", "Markdown", "AI に渡すプロンプトの雛形")

    System_Ext(github, "GitHub")
    System_Ext(ai, "AI Agent (Copilot CLI)")

    Rel(user, cli, "npx aigile <command>")
    Rel(cli, app, "UseCase を呼び出す")
    Rel(app, domain, "エンティティを操作")
    Rel(app, infra, "Port インターフェース経由")
    Rel(infra, github, "gh CLI 経由")
    Rel(infra, ai, "gh copilot CLI 経由")
    Rel(app, prompts, "IPromptRenderer 経由でテンプレート読み込み")
```

## 4. 設計ドキュメント一覧

### 横断的関心事

| ドキュメント                                                     | 対応する機能                                        |
| ---------------------------------------------------------------- | --------------------------------------------------- |
| [ドキュメント管理 基本設計](concern_document-management.md)      | ドキュメント体系・依存グラフ・ワークフロー全体像    |
| [ストーリーワークフロー 基本設計](concern_story-workflow.md)     | ドキュメント生成・タスク分解の 2 サブワークフロー   |
| [タスク実装ワークフロー 基本設計](concern_task-workflow.md)      | 4フェーズの実装ワークフロー全体オーケストレーション |
| [AI レビュー 基本設計](concern_ai-review.md)                     | タスク実装 Phase 4 のレビューフェーズ               |
| [マージゲート 基本設計](concern_merge-gate.md)                   | タスク実装 Phase 4 の自動マージ判定                 |
| [PRレビューコメント対応 基本設計](concern_pr-review-response.md) | PR レビューコメントへの AI による自動対応           |
| [GitHub App 操作主体 基本設計](concern_github-app-identity.md) | aigile による GitHub 操作の主体統一と表示者識別 |

## 5. GitHub App 操作主体

aigile が GitHub 上で行う操作（Issue 作成・PR 作成・コメント投稿など）はすべて、**GitHub App 専用のアイコン・名前**として表示される。これにより、AI による自動操作であることがチームメンバーに明確に伝わり、人間の操作と区別できる。

各ワークフローは実行開始時に GitHub App の認証コンテキストを解決し、Issue / PR / コメント / ラベル / マージ / push を同一主体で実行する。

詳細は [GitHub App 操作主体 基本設計](concern_github-app-identity.md) を参照。
