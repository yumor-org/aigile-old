---
doc:
  id: 'spec:task-workflow'
  title: 'タスク実装ワークフロー 要件'
  type: 'spec'
  status: 'active'
  derives_from:
    - ref: 'req:task-workflow'
      relation: 'implements'
    - ref: 'req:github-app-identity'
      relation: 'constrained_by'
  updated: '2026-04-21'
---

# タスク実装ワークフロー 要件

## 1. 概要

[タスク実装ワークフロー 要求](../L1_requirements/task-workflow.md) を実現するためのシステム要件を定義する。

ワークフローは以下の 4 フェーズで構成される。各フェーズは直列に実行され、いずれかのフェーズが失敗した場合は後続フェーズを実行しない。
Issue ラベル更新、PR 作成、レビュー結果コメント投稿、自動マージなど GitHub 上の書き込み操作は、[GitHub App 操作主体 要件](github-app-identity.md) に従って GitHub App アカウントへ統一する。

| フェーズ | 名称                     | 内容                                                                |
| -------- | ------------------------ | ------------------------------------------------------------------- |
| Phase 1  | **Issue 解析**           | Task Issue を取得・パースし、構造化データに変換する                 |
| Phase 2  | **設計＆実装**           | AI Coding Agent が実装し、feature ブランチにコミット・プッシュする  |
| Phase 3  | **PR 作成**              | 実装内容をまとめた PR を作成する                                    |
| Phase 4  | **レビュー＆自動マージ** | AI がコードをレビューし、マージゲートを通過した PR を自動マージする |

サブシステムの詳細仕様は以下を参照:

- AI レビューの詳細: [AI レビュー 要件](ai-review.md)
- マージゲートの詳細: [マージゲート 要件](merge-gate.md)

## 2. 機能要件

### 2.1 CLI インターフェース

```bash
npx aigile task <issue-number> [options]
```

| 引数・オプション         | 必須 | デフォルト           | 説明                       |
| ------------------------ | ---- | -------------------- | -------------------------- |
| `<issue-number>`         | Yes  | —                    | 実行する Task Issue の番号 |
| `--base-branch <branch>` | No   | config.json → `main` | ベースブランチ             |
| `--ai-timeout <ms>`      | No   | `1800000`            | AI 実行タイムアウト (ms)   |

優先順位（高い順）: CLI オプション > `.aigile/config.json` > 環境変数 > デフォルト値

| 環境変数                  | 対応するオプション |
| ------------------------- | ------------------ |
| `AI_WORKFLOW_BASE_BRANCH` | `--base-branch`    |
| `AI_WORKFLOW_AI_TIMEOUT`  | `--ai-timeout`     |

### 2.2 設定ファイルスキーマ（`.aigile/config.json`）

```jsonc
{
  "baseBranch": "main", // ベースブランチ（必須）
  "autoMerge": {
    "enabled": true, // 自動マージの有効/無効
    "mergeGate": [
      // マージゲートの定義（省略時は無条件マージ）
      { "type": "ai-review" },
      { "type": "workflow", "workflowName": "ci" },
    ],
  },
}
```

### 2.3 Phase 1: Issue 解析

#### 入力

| 項目          | ソース     | 説明                                 |
| ------------- | ---------- | ------------------------------------ |
| `issueNumber` | CLI 引数   | 対象 Task Issue の番号               |
| Issue 本文    | GitHub API | タイトル・本文（各セクションを含む） |

#### Task Issue のパース仕様

以下のセクションを Issue 本文から抽出・構造化すること:

| セクション見出し             | フィールド名             | 必須 |
| ---------------------------- | ------------------------ | ---- |
| `## タスク概要`              | `summary`                | Yes  |
| `## 要件`                    | `requirements`           | Yes  |
| `## 受け入れ条件`            | `acceptanceCriteria`     | Yes  |
| `## 技術コンテキスト`        | `technicalContext`       | No   |
| `## 親ストーリー Issue 番号` | `parentStoryIssueNumber` | No   |

必須セクションが欠けている場合はエラーログを出力し、終了コード 1 で終了すること。

#### Issue ラベル更新

フェーズ開始時に Issue ラベルを `aigile:task:status:in-progress` に更新すること。

### 2.4 Phase 2: 設計＆実装

#### ブランチ命名規則

```
task/{issueNumber}/{kebab-case-title}
```

例: `task/42/add-user-search-feature`

- ベースブランチの最新をフェッチ・チェックアウト後、feature ブランチを作成する
- 実装完了後、変更をコミット・プッシュする

#### コミットメッセージ規則

```
{変更の要約}

refs #{issueNumber}
```

#### AI への入力

AI Coding Agent に以下を渡すこと:

| データ           | 内容                                         |
| ---------------- | -------------------------------------------- |
| タスク概要       | `TaskIssue.summary`                          |
| 要件             | `TaskIssue.requirements`                     |
| 受け入れ条件     | `TaskIssue.acceptanceCriteria`               |
| 技術コンテキスト | `TaskIssue.technicalContext`（存在する場合） |

#### 作業ログ

AI の実行ログを `.aigile/worklog/task_{issueNumber}.txt` に保存すること。このログは Phase 4 のレビューで参照される。

#### タイムアウト処理

`--ai-timeout` で指定した時間内に完了しない場合:

- タイムアウトをログに記録する
- Phase 3（PR 作成）はスキップする
- Phase 4 のレビュー結果を `approved: false` として扱い、マージゲートがブロックする

### 2.5 Phase 3: PR 作成

#### PR 仕様

| 項目           | 内容                                               |
| -------------- | -------------------------------------------------- |
| タイトル       | Task Issue のタイトルを引用                        |
| 本文           | 設計内容・変更概要・`Closes #{issueNumber}` を含む |
| ベースブランチ | `config.json` の `baseBranch`                      |
| ヘッドブランチ | Phase 2 で作成した feature ブランチ                |

#### Issue ラベル更新

PR 作成後に Issue ラベルを `aigile:task:status:in-review` に更新すること。

### 2.6 Phase 4: レビュー＆自動マージ

#### AIレビュー

AI Coding Agent がコード差分・作業ログ・受け入れ条件をもとにレビューを実行する。
レビューの入力・判定ロジック・出力形式の詳細は [AI レビュー 要件](ai-review.md) を参照。

#### 自動マージ

レビュー完了後、設定ファイルで定義したマージゲートを順に評価し、全通過時に PR を自動マージする。
マージゲートの設定スキーマ・ゲート種別・評価ルールの詳細は [マージゲート 要件](merge-gate.md) を参照。

## 3. 非機能要件

| 項目             | 要件                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------- |
| **終了コード**   | 正常終了は `0`、異常終了（Issue 解析失敗・タイムアウト等）は `1` で終了すること        |
| **ログ出力**     | 各フェーズの開始・完了・エラーをコンソールに出力すること                               |
| **冪等性**       | 同一 Issue に対して再実行した場合、既存のブランチ・PR が存在しても安全に処理できること |
| **タイムアウト** | AI 実行のタイムアウト時間を CLI オプションまたは環境変数で設定できること               |

### Issue ラベルの状態遷移

```
（ラベルなし）
    ↓ ワークフロー開始
aigile:task:status:in-progress
    ↓ PR 作成完了
aigile:task:status:in-review
```

## 4. UI 要件

本要件は CLI ツールのワークフローに関するものであり、画面 UI は存在しない。

以下の CLI 出力を行うこと:

| 場面         | 出力内容                              |
| ------------ | ------------------------------------- |
| Phase 開始   | `[Phase N] {フェーズ名} 開始`         |
| Phase 完了   | `[Phase N] {フェーズ名} 完了`         |
| PR 作成完了  | 作成された PR の URL                  |
| レビュー結果 | `approved: true/false` および summary |
| マージ完了   | `Auto-merge: PR #{number} merged`     |
| エラー       | エラーの種類と原因を具体的に出力      |

## 5. 制約条件

- 既存の Clean Architecture（Ports & Adapters）のレイヤー構成に従うこと
- GitHub 操作は `IGitHubGateway` / `IPullRequestGateway` ポートを通じて行うこと
- Git 操作は `IGitGateway` ポートを通じて行うこと
- AI 実行は `IAIService` ポートを通じて行うこと
- プロンプト生成は `IPromptRenderer` ポートを通じて行うこと
