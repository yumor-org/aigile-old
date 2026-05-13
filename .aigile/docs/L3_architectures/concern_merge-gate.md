---
doc:
  id: 'arch:concern_merge-gate'
  title: 'マージゲート 基本設計'
  type: 'architecture'
  status: 'active'
  derives_from:
    - ref: 'spec:merge-gate'
      relation: 'implements'
  updated: '2026-04-08'
---

# マージゲート 基本設計

## 1. 概要

[マージゲート 要件](../L2_specifications/merge-gate.md) を実現するための基本設計を定める。

Strategy パターンで個々のゲートを独立した `MergeGate` に分離し、設定ファイルに宣言したゲートの配列を上から順に評価する。
すべてのゲートを通過した場合のみ PR をマージする（AND 結合）。
ゲートの追加は `MergeGate` インターフェースの実装と `MergeGateFactory` への登録のみで完了する（UseCase の変更不要）。

## 2. 設計内容

### コンポーネント構成

```mermaid
classDiagram
    class AutoMergePullRequestUseCase {
        +gates: MergeGate[]
        +execute(pr, review) Promise~void~
    }
    class MergeGate {
        <<interface>>
        +name: string
        +evaluate(context) Promise~GateResult~
    }
    class WorkflowGate {
        +name: string
        +evaluate(context) Promise~GateResult~
    }
    class AIReviewGate {
        +name: string
        +evaluate(context) Promise~GateResult~
    }
    class RequiredChecksGate {
        +name: string
        +evaluate(context) Promise~GateResult~
    }
    class MergeGateFactory {
        +create(configs) MergeGate[]
    }

    AutoMergePullRequestUseCase --> MergeGate
    MergeGate <|.. WorkflowGate
    MergeGate <|.. AIReviewGate
    MergeGate <|.. RequiredChecksGate
    MergeGateFactory --> MergeGate
```

### ゲート評価フロー

```mermaid
flowchart TD
    A[AutoMergePullRequestUseCase.execute] --> B{ゲートが残っているか}
    B -- ゲートなし --> C[PR コメント: 全条件クリア]
    C --> D[prGateway.merge]
    D --> E[完了]
    B -- 次のゲート --> F[gate.evaluate context]
    F --> G{result.passed?}
    G -- No --> H["PR コメント: gate failed + reason"]
    H --> Z[マージスキップ]
    G -- Yes --> B
```

### レイヤー配置

```
src/
  application/
    ports/
      IMergeGate.ts              ← MergeGate / MergeGateContext / GateResult インターフェース
    usecases/
      AutoMergePullRequestUseCase.ts  ← MergeGate[] を順次評価
  infrastructure/
    merge-gates/
      WorkflowGate.ts            ← GitHub Actions ワークフロー完了待ち
      AIReviewGate.ts            ← review.approved を判定（純ロジック）
  adapter/
    config/
      MergeGateFactory.ts        ← 設定 → MergeGate[] 変換
  composition.ts                 ← Factory 呼び出し & DI
```

### 組み込みゲート一覧

| ゲート種別        | クラス               | 説明                                                                  |
| ----------------- | -------------------- | --------------------------------------------------------------------- |
| `ai-review`       | `AIReviewGate`       | `review.approved === true` を要求（[詳細](concern_ai-review.md)）     |
| `workflow`        | `WorkflowGate`       | 指定 GitHub Actions ワークフローの成功を待つ                          |
| `required-checks` | `RequiredChecksGate` | GitHub Branch Protection の Required Status Checks を待つ（将来拡張） |

## 3. 設計上の決定事項

| 決定事項                         | 内容と理由                                                                                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Strategy パターンの採用**      | 各ゲートを独立した `MergeGate` 実装として分離することで、UseCase を変更せず新ゲート種別を追加できる。開放閉鎖原則（OCP）に従い拡張性を確保する。                           |
| **逐次評価（AND 結合）**         | ゲートは記述順に逐次評価し、失敗した時点でマージをスキップする。並列評価は行わない。コストの低いゲート（`ai-review` 等）を先頭に配置することを推奨する。                   |
| **Factory による生成**           | `MergeGateFactory` が設定ファイルの `mergeGate` 配列から `MergeGate[]` を生成する。DI は `composition.ts` の composition root で行い、UseCase はゲートの具体型を知らない。 |
| **デフォルト設定の安全側倒**     | セットアップ時に生成する `ci-for-aigile.yml` は**必ず失敗する**プレースホルダー。各プロジェクトの実際の CI に置き換えるまで自動マージが成功しない設計とする。         |
| **`required-checks` は将来拡張** | GitHub Branch Protection との連携は複雑さが高いため初期実装スコープ外とし、インターフェースのみ定義する。                                                                  |
