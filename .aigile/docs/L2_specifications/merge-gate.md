---
doc:
  id: 'spec:merge-gate'
  title: 'マージゲート 要件'
  type: 'spec'
  status: 'active'
  derives_from:
    - ref: 'req:task-workflow'
      relation: 'implements'
  updated: '2026-04-08'
---

# マージゲート 要件

## 1. 概要

[マージゲート 要求](../L1_requirements/merge-gate.md) を実現するためのシステム要件を定義する。
設定スキーマ、各ゲート種別のパラメータ、ゲート評価ルール、デフォルト設定を規定する。

## 2. 機能要件

### 2.1 設定スキーマ

```jsonc
// .aigile/config.json
{
  "autoMerge": {
    "enabled": true,
    "mergeGate": [
      {
        "type": "ai-review",
      },
      {
        "type": "workflow",
        "workflowName": "ci",
      },
    ],
  },
}
```

- `mergeGate` 配列の**記述順に評価**されること
- 先にコストの低いゲートを配置することを推奨
- `mergeGate` を省略した場合はゲートなし（`enabled: true` でも無条件マージ）として動作すること
- 同じ `type` のゲートを複数並べることができること

### 2.2 TypeScript 型定義

```typescript
export interface MergeGateConfig {
  type: string;
  [key: string]: unknown;
}

export interface AutoMergeConfig {
  enabled: boolean;
  mergeGate?: MergeGateConfig[];
}
```

### 2.3 MergeGate インターフェース

```typescript
export interface MergeGateContext {
  pr: PullRequest;
  review: ReviewResult;
}

export interface GateResult {
  passed: boolean;
  reason: string;
}

export interface MergeGate {
  /** ゲートの一意識別名（ログ・設定キーに使用） */
  readonly name: string;
  /** ゲートを評価し、マージ可否を返す */
  evaluate(context: MergeGateContext): Promise<GateResult>;
}
```

### 2.4 組み込みゲート種別

#### `ai-review`

| パラメータ | 型            | 必須 | 説明       |
| ---------- | ------------- | ---- | ---------- |
| `type`     | `"ai-review"` | Yes  | ゲート種別 |

追加パラメータなし。AI レビューの `review.approved === true` を判定する。
AI レビューの仕組みについては [AI レビュー 要件](ai-review.md) を参照。

#### `workflow`

| パラメータ       | 型           | 必須 | デフォルト | 説明                                                                       |
| ---------------- | ------------ | ---- | ---------- | -------------------------------------------------------------------------- |
| `type`           | `"workflow"` | Yes  | —          | ゲート種別                                                                 |
| `workflowName`   | `string`     | Yes  | —          | GitHub Actions ワークフロー名（例: `"ci"`, `"deploy"`, `"e2e-tests.yml"`） |
| `timeoutMs`      | `number`     | No   | `1800000`  | ワークフロー完了待ちタイムアウト (ms)                                      |
| `pollIntervalMs` | `number`     | No   | `30000`    | ポーリング間隔 (ms)                                                        |

#### `required-checks`（将来拡張）

| パラメータ | 型                  | 必須 | 説明       |
| ---------- | ------------------- | ---- | ---------- |
| `type`     | `"required-checks"` | Yes  | ゲート種別 |

GitHub Branch Protection の Required Status Checks 完了を待つ。初期実装ではスコープ外。

### 2.5 ゲート評価ルール

```typescript
// ゲート評価の動作概要:
const context: MergeGateContext = { pr, review };
for (const gate of this.gates) {
  const result = await gate.evaluate(context);
  if (!result.passed) {
    await prGateway.addComment(
      pr.number,
      `Auto-merge skipped: gate "${gate.name}" did not pass. ${result.reason}`,
    );
    return;
  }
}
await prGateway.addComment(pr.number, 'All auto-merge conditions met. Merging...');
await prGateway.merge(pr.number);
```

### 2.6 デフォルト設定

`setup-for-github-repository` コマンドで生成する `.aigile/config.json` には、以下のデフォルト `autoMerge` 設定を含めること:

```json
{
  "autoMerge": {
    "enabled": true,
    "mergeGate": [
      { "type": "ai-review" },
      { "type": "workflow", "workflowName": "ci-for-aigile" }
    ]
  }
}
```

- `ai-review` と `ci-for-aigile` ワークフローゲートをデフォルトゲートとする
- セットアップ時に `.github/workflows/ci-for-aigile.yml` も同時に生成される。このワークフローは**必ず失敗する**プレースホルダーとして設定されており、各プロジェクトの実際の CI ワークフローに置き換えるまで自動マージが成功しない
- `enabled: true` をデフォルトとし、AI レビューで承認され、かつ `ci-for-aigile` ワークフローが成功した PR は自動マージされる

## 3. 非機能要件

| 項目             | 要件                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------- |
| **拡張性**       | `MergeGate` インターフェースの実装と Factory への登録のみで新ゲート種別を追加できること |
| **ログ出力**     | 各ゲートの評価結果（通過/不通過）とその理由をログ出力すること                           |
| **タイムアウト** | `workflow` ゲートのタイムアウトとポーリング間隔が設定可能であること                     |

## 4. UI 要件

本要件は CLI ツールのマージゲート機能に関するものであり、画面 UI は存在しない。

ゲート評価結果は PR コメントとして GitHub 上に投稿される:

- 全ゲート通過時: `All auto-merge conditions met. Merging...`
- ゲート失敗時: `Auto-merge skipped: gate "{gate.name}" did not pass. {result.reason}`

## 5. 制約条件

- 既存の Clean Architecture（Ports & Adapters）のレイヤー構成に従うこと
- ゲート評価は逐次（上から順に）実行すること。並列実行は行わない
- `IPullRequestGateway` を使用した GitHub API 操作に依存すること

---

## 付録: 設定例

### 例 1: CI ワークフローのみ

```json
{
  "autoMerge": {
    "enabled": true,
    "mergeGate": [{ "type": "workflow", "workflowName": "ci" }]
  }
}
```

### 例 2: AI レビュー承認 + CI（推奨順序）

```json
{
  "autoMerge": {
    "enabled": true,
    "mergeGate": [{ "type": "ai-review" }, { "type": "workflow", "workflowName": "ci" }]
  }
}
```

`ai-review` を先に評価することで、レビュー不承認の場合に CI 待ちを回避できる。

### 例 3: 複数のワークフロー

```json
{
  "autoMerge": {
    "enabled": true,
    "mergeGate": [
      { "type": "ai-review" },
      { "type": "workflow", "workflowName": "ci" },
      { "type": "workflow", "workflowName": "e2e-tests" }
    ]
  }
}
```

同じ `type` のゲートを複数配置できる。CI・CD・カスタムワークフローを問わず、GitHub Actions の任意のワークフローを指定できる。

### 例 4: 自動マージ無効

```json
{
  "autoMerge": {
    "enabled": false
  }
}
```
