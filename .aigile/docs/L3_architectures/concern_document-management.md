---
doc:
  id: 'arch:concern_document-management'
  title: 'ドキュメント管理 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:document-management'
      relation: 'implements'
  updated: '2026-04-08'
---

# ドキュメント管理 基本設計

## 1. 概要

[ドキュメント管理 要件](../L2_specifications/document-management.md) を実現するための基本設計を定める。

Story Issue を起点とした要求/要件/基本設計ドキュメント生成から、アーキレビュー PR 経由の人によるレビュー、Task Issue 分解に至る一連のワークフローを規定する。
また、フロントマターの `derives_from` による依存グラフ構築、課題への対処方針、および段階的な導入ロードマップを定める。

## 2. 設計内容

### ドキュメント駆動ワークフロー全体像

```mermaid
flowchart LR
    A["L0 要望\n(ワークフロー外)"] --> B["Story Issue\n(要求の入力)"]
    B --> B2["L1 要求ドキュメント\n(SSoT 追加・修正)"]
    B2 --> C["L2 要件ドキュメント\n+ L3 基本設計"]
    C --> D["アーキレビュー PR\n(人がレビュー)"]
    D --> E["Task Issue 分解\n(実装計画)"]
    E --> F["タスク実装\nワークフロー"]
    F --> G["コード + テスト\n(コードが正)"]
```

### ストーリー分解ワークフロー（詳細）

```mermaid
flowchart TD
    S1["Story Issue 受領"] --> S2["要求分析\n(受け入れ条件の明確化)"]
    S2 --> S2b["要求ドキュメント追加・修正\n(.aigile/docs/L1_requirements/{feature}.md)"]
    S2b --> S3["要件ドキュメント生成・更新\n(.aigile/docs/L2_specifications/{feature}.md)"]
    S3 --> S4["基本設計ドキュメント生成・更新\n(.aigile/docs/L3_architectures/concern_{name}.md)"]
    S4 --> S5["アーキレビュー PR 作成"]
    S5 --> S6{"人によるアーキレビュー"}
    S6 -- 承認 --> S7["PR マージ\n(PR が ADR の役割)"]
    S6 -- 修正要求 --> S2b
    S7 --> S8["Task Issue 分解"]
    S8 --> S9["各 Task Issue に\n実装計画・受け入れ条件を記述"]
```

#### Step 1: Story Issue → 要求ドキュメント

AI が Story Issue の内容を分析し、要求ドキュメントを**追加または修正**する:

- **新機能の場合**: `.aigile/docs/L1_requirements/{feature}.md` を新規作成
- **既存機能の変更の場合**: 該当する要求ドキュメントを更新（SSoT の維持）
- 要求ドキュメントには**検証可能な受け入れ条件**を必ず含める
- フロントマターで `derives_from: story:#番号` を宣言し、起源を追跡可能にする

#### Step 2: 要求ドキュメント → 要件ドキュメント

CLI コマンド: `npx aigile organize-specifications`

- `.aigile/docs/L2_specifications/{feature}.md` にシステム要件を整理
- フロントマターで要求ドキュメントへの依存を宣言

#### Step 3: 要件ドキュメント → 基本設計ドキュメント

CLI コマンド: `npx aigile consider-architecture`

- `.aigile/docs/L3_architectures/concern_{name}.md`（または `container_{name}.md`）に設計内容を記述
- フロントマターで要件ドキュメントへの依存を宣言
- 既存の基本設計ドキュメントとの整合性を確認
- Mermaid ダイアグラムで設計を必ず図示する

#### Step 4: アーキレビュー PR

生成されたドキュメントをアーキレビュー PR として作成する。**人がレビュー**を行い、以下を確認:

- 要求に対する要件の妥当性
- 設計の適切性・既存システムとの整合性

> PR 上の議論・決定がそのまま ADR（Architecture Decision Record）の役割を果たす。
> ドキュメント自体は「今正しい情報」のみを記載する SSoT として維持する。

#### Step 5: Task Issue 分解

マージされたドキュメントをもとに AI が Task Issue を生成する。詳細は [ストーリーワークフロー 基本設計](concern_story-workflow.md) を参照。

### 依存グラフの例

フロントマターの `derives_from` を解析することで、ドキュメント間の依存グラフを構築できる:

```
story:#42 (入力トリガー)
  └── req:search-feature (要求 / SSoT)  [implements]
        └── spec:search-feature (要件)  [implements]
              ├── arch:concern_search (基本設計)  [implements]
              └── arch:concern_xxx (制約)  [constrained_by]
```

## 3. 設計上の決定事項

| 決定事項                                 | 内容と理由                                                                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **アーキ方針準拠の多層ガードレール**     | 人によるアーキレビュー → AI レビュー（実装時）→ CI/自動テストの 3 層で準拠を担保する。単一のレビュー機構に依存せず、複数の安全網を設ける。                                                  |
| **実装中の仕様不明点はエスカレーション** | Task Issue 内で解決できない仕様変更が必要な問題は、Story Issue に `blocked` ラベルでエスカレーションする。人の判断後に要件/基本設計ドキュメントを更新し、再度アーキレビュー PR を作成する。 |
| **Spike による Feasibility 検証**        | 技術的に不確実な場合は Spike Task Issue（タイムボックス付き PoC）を作成して検証する。Spike 結果は基本設計ドキュメントに反映し、Spike のコードは使い捨てとする。                             |
| **Phase 1（現在）の範囲**                | フロントマター依存宣言の導入、ドキュメントテンプレートの整備、ワークフローへの統合。                                                                                                        |
| **Phase 2（将来）の方向性**              | フロントマター解析による依存グラフの自動構築。AI レビュー時のコンテキスト自動注入（関連アーキテクチャドキュメントの自動特定）。                                                             |
| **Phase 3（将来）の方向性**              | 変更影響分析の自動化（CoDD の `codd impact` に相当）。ドキュメント変更時に影響を受けるコード・テスト・Task Issue の自動特定。                                                               |
