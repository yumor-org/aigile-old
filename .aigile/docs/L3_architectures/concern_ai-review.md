---
doc:
  id: 'arch:concern_ai-review'
  title: 'AI レビュー 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:ai-review'
      relation: 'implements'
  updated: '2026-04-21'
---

# AI レビュー 基本設計

## 1. 概要

[AI レビュー 要件](../L2_specifications/ai-review.md) を実現するための基本設計を定める。

タスク実装ワークフローの **Phase 4「レビュー＆自動マージ」** において、AI Coding Agent が差分・作業ログ・受け入れ条件をもとにコードレビューを実施する。
レビュー結果は `ReviewResult`（`approved` / `summary`）として後続のフェーズに渡され、マージゲート `ai-review` の判定に使用される。

## 2. 設計内容

### レビューフロー

```mermaid
sequenceDiagram
    participant Orch as TaskWorkflowOrchestrator
    participant RU as ReviewUseCase
    participant Git as IGitGateway
    participant PR as IPromptRenderer
    participant AI as IAIService

    Orch->>RU: execute(issue, designResult)
    RU->>Git: diffAgainstBase(baseBranch)
    Git-->>RU: diff (string)
    RU->>PR: render("review", { title, worklog, acceptanceCriteria, diff })
    PR-->>RU: prompt (string)
    RU->>AI: invoke(prompt, workingDir)
    AI-->>RU: aiResponse (string)
    Note over RU: approved = aiResponse に [error] が含まれないか判定
    RU->>Git: hasChanges()
    alt AI がレビュー中にファイルを修正した場合
        RU->>Git: commitAll("fix: address review findings")
        RU->>Git: push(branch)
    end
    RU-->>Orch: ReviewResult { approved, summary }
```

### ReviewUseCase の処理

1. `IGitGateway.diffAgainstBase()` でベースブランチとの差分を取得
2. `IPromptRenderer.render()` でレビュープロンプトを生成
3. `IAIService.invoke()` で AI にレビューを実行させる
4. AI レスポンスから承認判定を行う（`/\[error\]/i` の有無）
5. ファイル修正の有無を確認し、修正があればコミット・プッシュ
6. `ReviewResult` を返す

### ReviewResult とマージゲートの連携

```mermaid
flowchart LR
    RU["ReviewUseCase"] -->|"ReviewResult\n{ approved, summary }"| MG["AutoMergePullRequestUseCase"]
    MG -->|"ai-review ゲート\nreview.approved === true"| PASS["マージ実行"]
    MG -->|"approved: false"| BLOCK["マージブロック"]
```

マージゲートの設定方法については [マージゲート 基本設計](concern_merge-gate.md) を参照。

## 3. 設計上の決定事項

| 方針                         | 内容と理由                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **既存アーキテクチャの踏襲** | Clean Architecture に従い、`IGitGateway`・`IAIService`・`IPromptRenderer` 等の既存ポートを再利用する。新規ポートの追加を最小限に抑える。            |
| **シンプルな判定ロジック**   | `[error]` タグの有無のみで承認判定を行う（`const approved = !/\[error\]/i.test(aiResponse)`）。判定ロジックを単純に保ち、予測可能な挙動を維持する。 |
| **自動修正の安全性**         | AI による自動修正後も `[error]` 判定を再評価する。修正が不十分な場合はマージをブロックし、品質基準を維持する。                                      |
| **タイムアウト時の安全側倒** | 設計・実装フェーズまたはレビューフェーズのタイムアウト時は `approved: false` とし、未レビューのコードが自動マージされないようにする。               |
