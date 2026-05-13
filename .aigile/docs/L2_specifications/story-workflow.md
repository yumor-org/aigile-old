---
doc:
  id: 'spec:story-workflow'
  title: 'ストーリーワークフロー 要件'
  type: 'spec'
  status: 'active'
  derives_from:
    - ref: 'req:story-workflow'
      relation: 'implements'
    - ref: 'req:github-app-identity'
      relation: 'constrained_by'
  updated: '2026-04-21'
---

# ストーリーワークフロー 要件

## 1. 概要

[ストーリーワークフロー 要求](../L1_requirements/story-workflow.md) を実現するためのシステム要件を定義する。

本ワークフローは以下の 2 つのサブワークフローで構成される。
GitHub 上で作成・更新される Issue、PR、コメント、ラベルの操作主体は、[GitHub App 操作主体 要件](github-app-identity.md) に従って GitHub App アカウントへ統一する。

| サブワークフロー         | CLI コマンド                                     | 役割                                                                                         |
| ------------------------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| **ドキュメント作成支援** | `npx aigile story <story-issue-number>`     | Story Issue をもとに L1/L2/L3 ドキュメントを AI が生成し、アーキレビュー PR を作成する       |
| **タスク分解**           | `npx aigile decompose <story-issue-number>` | マージ済みドキュメントをもとに AI が実装計画を立案し、Task Issue を Sub-Issue として作成する |

## 2. 機能要件

### 2.1 ドキュメント作成支援ワークフロー

#### 2.1.1 入力

| 入力               | ソース     | 説明                                   |
| ------------------ | ---------- | -------------------------------------- |
| `storyIssueNumber` | CLI 引数   | 対象 Story Issue の番号                |
| Story Issue 本文   | GitHub API | タイトル・本文（実現したい内容の記述） |

#### 2.1.2 ワークフローのフロー

1. Story Issue の内容（タイトル・本文）を GitHub API から取得する
2. Story Issue の内容を AI に渡し、以下の 3 種のドキュメントを生成する:
   - `.aigile/docs/L1_requirements/{feature-name}.md` — L1 要求ドキュメント
   - `.aigile/docs/L2_specifications/{feature-name}.md` — L2 要件ドキュメント
   - `.aigile/docs/L3_architectures/` 配下の 1 ファイル以上 — L3 基本設計ドキュメント
3. 生成されたドキュメントのフロントマターが正しいフォーマットであることを検証する
4. ドキュメント間の整合性（依存方向・derives_from の参照先の存在）を検証する
5. 検証エラーがある場合はエラー内容をログに出力し、ワークフローを終了コード 1 で終了する
6. feature ブランチを作成し、生成ドキュメントをコミット・プッシュする
7. アーキレビュー PR を作成し、Story Issue との紐付けをコメントする

#### 2.1.3 生成ドキュメントの仕様

生成する各ドキュメントは [ドキュメント管理 要件](document-management.md) に定めるテンプレートに従うこと。

| 層          | フロントマターの `derives_from`                                   |
| ----------- | ----------------------------------------------------------------- |
| L1 要求     | 対象 Story Issue（`story:#番号`）を `implements` で参照           |
| L2 要件     | 対応する L1 要求ドキュメント（`req:{id}`）を `implements` で参照  |
| L3 基本設計 | 対応する L2 要件ドキュメント（`spec:{id}`）を `implements` で参照 |

#### 2.1.4 整合性検証ルール

AI が生成したドキュメントに対して、以下を検証すること:

| 検証項目           | 内容                                                                  |
| ------------------ | --------------------------------------------------------------------- |
| フロントマター形式 | `doc.id`・`doc.type`・`doc.status`・`doc.derives_from` が存在すること |
| 依存方向           | L2 が L1 を、L3 が L2 を参照していること（逆方向の参照がないこと）    |
| 参照先の存在       | `derives_from` に記載されたドキュメントが実際に存在すること           |

#### 2.1.5 アーキレビュー PR の仕様

| 項目           | 内容                                                                       |
| -------------- | -------------------------------------------------------------------------- |
| ブランチ名     | `story/{story-issue-number}/arch-review`                                   |
| PR タイトル    | `[アーキレビュー] {Story Issue タイトル}`                                  |
| PR 本文        | 生成ドキュメントの概要、Story Issue への参照、レビュー観点のチェックリスト |
| ベースブランチ | `.aigile/config.json` の `baseBranch`                                 |

### 2.2 タスク分解ワークフロー

#### 2.2.1 入力

| 入力                  | ソース         | 説明                                                    |
| --------------------- | -------------- | ------------------------------------------------------- |
| `storyIssueNumber`    | CLI 引数       | 対象 Story Issue の番号                                 |
| `--dry-run`           | CLI オプション | Task Issue を作成せず、実装計画のプレビューのみ出力する |
| Story Issue 本文      | GitHub API     | タイトル・本文                                          |
| L1/L2/L3 ドキュメント | `docs/` 配下   | マージ済みドキュメント一式                              |

#### 2.2.2 ワークフローのフロー

1. Story Issue の内容を GitHub API から取得する
2. `docs/` 配下のドキュメントのフロントマター（`derives_from`）を解析し、指定 Story Issue に関連するドキュメントを依存グラフを下流方向へ再帰的に辿って収集する（`constrained_by` 参照も対象に含める）
3. ドキュメント充足性チェックを実施し、不合格の場合は不足項目を全て列挙したログを出力して終了コード 1 で終了する
4. Story Issue の内容と収集したドキュメントを AI に渡し、実装計画を立案する
5. `--dry-run` の場合は作成予定 Task Issue のタイトル・概要をプレビュー表示して終了する
6. 実装計画に基づき、1 つ以上の Task Issue を GitHub 上に作成する
7. 作成した Task Issue を Story Issue の Sub-Issue として紐付ける
8. 各 Task Issue に `aigile:issue:type:task` および `aigile:task:status:ready` ラベルを付与する

#### 2.2.3 ドキュメント充足性チェック

以下のチェック項目をすべて検証すること。不合格の場合は Task Issue を作成せず、終了コード 1 で終了すること（1 つ見つけた時点で中断せず、全項目を列挙する）:

| チェック項目           | 条件                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| 要求ドキュメントの存在 | Story Issue に対応する `.aigile/docs/L1_requirements/` のドキュメントが 1 つ以上存在する |
| 受け入れ条件の記載     | 要求ドキュメントに `AC-` で始まる受け入れ条件が 1 つ以上記載されている                        |
| 要件ドキュメントの存在 | 対応する `.aigile/docs/L2_specifications/` のドキュメントが 1 つ以上存在する             |
| ドキュメントの status  | 関連ドキュメントのフロントマター `status` が `active` である                                  |

#### 2.2.4 AI への入力

AI 実装計画の立案に以下を渡すこと:

| データ                   | 内容                                         |
| ------------------------ | -------------------------------------------- |
| Story Issue              | タイトル・本文                               |
| 収集した L1 ドキュメント | 要求ドキュメント全文                         |
| 収集した L2 ドキュメント | 要件ドキュメント全文                         |
| 収集した L3 ドキュメント | 基本設計ドキュメント全文                     |
| リポジトリ構造           | ディレクトリツリー（実装コンテキストの補助） |

#### 2.2.5 Task Issue の仕様

作成する Task Issue は、タスク実装ワークフロー（`npx aigile task`）が解析できる形式に従うこと。

| セクション              | 必須/任意 | 内容                                           |
| ----------------------- | --------- | ---------------------------------------------- |
| タスク概要              | 必須      | このタスクで実装する内容の概要                 |
| 要件                    | 必須      | 実装すべき機能要件の箇条書き                   |
| 受け入れ条件            | 必須      | `- [ ] AC-xxx: ...` 形式の検証可能な条件       |
| 技術コンテキスト        | 任意      | 実装に必要な技術的背景・制約・参照ドキュメント |
| 親ストーリー Issue 番号 | 必須      | `#{storyIssueNumber}` 形式で記載               |

#### 2.2.6 Task Issue の粒度ガイドライン

AI への指示として、以下の粒度ガイドラインをプロンプトに含めること:

- 1 つの Task は独立してレビュー・マージ可能な単位とする
- 実装・テスト・コミットを含めた作業が概ね 1 セッションで完結できる規模とする
- 依存関係のある Task は分割し、実行順序を Task 概要に記載する

#### 2.2.7 べき等性

同一 Story Issue に対して再実行した場合、既存 Sub-Issue を確認し、重複する Task Issue を作成しないよう考慮すること。

### 2.3 Story Issue のステータス管理とタイプ識別

[ストーリーワークフロー 要求 §3.3](../L1_requirements/story-workflow.md) の要求を GitHub ラベルで実現する。

#### 2.3.1 Issue タイプラベル

Issue のタイプ識別には以下の GitHub ラベルを使用する:

| ラベル名                       | 用途                    |
| ------------------------------ | ----------------------- |
| `aigile:issue:type:story` | Story Issue であること |
| `aigile:issue:type:task`  | Task Issue であること  |

Issue テンプレートにより、Issue 作成時に自動付与される。

#### 2.3.2 ワークフロー対象の判定

- `aigile:issue:type:story` ラベルだけでは対象を判定しない
- ユーザーが `aigile:story:status:ready` ラベルを明示的に付与した Issue のみがワークフローの入力となる
- 要求整理（`organize-requirements`）は `aigile:story:status:ready` ラベルが付与された open 状態の Story Issue を対象とする

#### 2.3.3 Story Issue ステータスラベルの状態遷移

Story Issue の計画フェーズは以下の GitHub ラベルで表現し、ワークフロー実行に連動して自動遷移する:

```
（ラベルなし）
    ↓ ユーザーが手動で付与
aigile:story:status:ready
    ↓ 要求整理ワークフロー開始
aigile:story:status:req-reviewing
    ↓ 要求整理完了（PR マージ）
aigile:story:status:req-fixed
    ↓ 要件定義ワークフロー開始
aigile:story:status:spec-reviewing
    ↓ 要件定義完了（PR マージ）
aigile:story:status:spec-fixed
    ↓ 基本設計ワークフロー開始
aigile:story:status:arch-reviewing
    ↓ 基本設計完了（PR マージ）
aigile:story:status:arch-fixed
```

| ラベル                                    | 遷移タイミング                                            |
| ----------------------------------------- | --------------------------------------------------------- |
| `aigile:story:status:ready`          | ユーザーが手動で付与。ワークフロー対象であることを示す    |
| `aigile:story:status:req-reviewing`  | `organize-requirements` 実行開始時                        |
| `aigile:story:status:req-fixed`      | 要求整理 PR マージ後                                      |
| `aigile:story:status:spec-reviewing` | `organize-specifications` 実行開始時                      |
| `aigile:story:status:spec-fixed`     | 要件定義 PR マージ後                                      |
| `aigile:story:status:arch-reviewing` | `consider-architecture` 実行開始時                        |
| `aigile:story:status:arch-fixed`     | 基本設計 PR マージ後。タスク分解（`decompose`）の入力条件 |

遷移時は `IIssueGateway.updateLabels` を使用し、前のステータスラベルの除去と新しいステータスラベルの付与を同時に行うこと。

## 3. 非機能要件

| 項目             | 要件                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **タイムアウト** | AI 実行フェーズのタイムアウトは設定可能とする（デフォルト: `AI_WORKFLOW_AI_TIMEOUT` 環境変数または `--ai-timeout` オプション）                            |
| **冪等性**       | 同一の Story Issue に対して複数回実行しても、既存ドキュメントを上書きするか、既存 PR/Issue が存在する場合はスキップまたは更新する形でエラーにならないこと |
| **ログ出力**     | 各ステップの開始・完了・エラーをログに出力すること                                                                                                        |
| **終了コード**   | 正常終了は `0`、異常終了（ドキュメント不足・検証エラー等）は `1` で終了すること                                                                           |

## 4. UI 要件

本要件は CLI ツールのワークフローに関するものであり、画面 UI は存在しない。

以下の CLI 出力を行うこと:

| 場面                 | 出力内容                                           |
| -------------------- | -------------------------------------------------- |
| ドキュメント生成完了 | 生成されたファイルのパス一覧                       |
| 整合性検証エラー     | エラーの種類と該当ドキュメントのパス               |
| PR 作成完了          | 作成された PR の URL                               |
| ドキュメント不足     | 不足しているドキュメントの種類と期待されるパス     |
| Task Issue 作成完了  | 作成された Task Issue の番号・タイトル・URL の一覧 |

## 5. 制約条件

- 既存の Clean Architecture（Ports & Adapters）のレイヤー構成に従うこと
- GitHub API アクセスは既存の `IGitHubGateway` ポートを通じて行うこと
- AI 実行は既存の `IAIService` ポートを通じて行うこと
- 生成ドキュメントの形式は [ドキュメント管理 要件](document-management.md) のテンプレートに準拠すること
- `.aigile/config.json` の `baseBranch` をベースブランチとして使用すること
