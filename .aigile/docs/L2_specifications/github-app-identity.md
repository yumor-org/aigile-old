---
doc:
  id: 'spec:github-app-identity'
  title: 'GitHub App 操作主体 要件'
  type: 'spec'
  status: 'active'
  derives_from:
    - ref: 'req:github-app-identity'
      relation: 'implements'
  updated: '2026-04-21'
---

# GitHub App 操作主体 要件

## 1. 概要

[GitHub App 操作主体 要求](../L1_requirements/github-app-identity.md) を実現するためのシステム要件を定義する。
本要件は、Story / Task / PRレビューコメント対応を含む GitHub 連携ワークフロー全体に共通する操作主体、設定管理、認証失敗時の挙動を規定する。

## 2. 機能要件

### 2.1 設定スキーマ（`.aigile/config.json`）

```jsonc
{
  "githubApp": {
    "appId": "123456",
    "installationId": "7890123",
    "privateKeyRef": "env:AIGILE_GITHUB_APP_PRIVATE_KEY",
    "apiBaseUrl": "https://api.github.com"
  }
}
```

| 項目             | 必須 | 説明                                                       |
| ---------------- | ---- | ---------------------------------------------------------- |
| `appId`          | Yes  | GitHub App の識別子                                        |
| `installationId` | Yes  | 対象リポジトリに対する GitHub App Installation の識別子    |
| `privateKeyRef`  | Yes  | GitHub App の秘密鍵そのものではなく、秘密鍵の参照先        |
| `apiBaseUrl`     | No   | GitHub Enterprise Server 等を利用する場合の API ベース URL |

- `privateKeyRef` は秘密鍵の値そのものを保持せず、`env:{変数名}` や `github-secret:{secret名}` のような参照のみを保持すること
- `githubApp` 設定が存在しない場合、GitHub 書き込み操作を開始してはならないこと

### 2.2 認証情報の解決

- GitHub 上の書き込み操作を行う前に、`githubApp` 設定から GitHub App の秘密鍵と Installation 情報を解決し、Installation Token を取得すること
- `privateKeyRef` の解決先は、実行環境の機密情報ストアまたは環境変数であること
- 解決した Installation Token は、その実行中の GitHub API 呼び出しと GitHub への push に一貫して使用すること
- 設定不足、秘密鍵取得失敗、Installation Token 取得失敗のいずれかが発生した場合は、GitHub 操作を開始せず明示的な設定エラーとして扱うこと
- 上記エラー時に、`gh` のログイン状態やユーザー個人アカウントへフォールバックしてはならないこと

### 2.3 操作主体の統一

以下の操作は、GitHub App に紐づくアカウントを主体として実行すること:

| 操作カテゴリ                         | 要件                                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Issue / Sub-Issue 作成・更新・ラベル | Story / Task ワークフローで作成・更新・ラベル付与される Issue は GitHub App 主体で反映される |
| PR 作成・コメント投稿・返信          | PR 作成、レビュー結果コメント、レビュー返信コメントは GitHub App 主体で投稿される             |
| PR マージ                            | 自動マージ時のマージ実行主体は GitHub App アカウントである                                   |
| Git commit / push                    | コミット author / committer と push 認証は、ローカルの `git config` を継承せず明示的に設定する |

- GitHub 上で表示されるログイン名または表示名により、aigile の操作であることを人が識別できること
- コミット author / committer は、GitHub App 運用用に定義した bot identity を使用し、ユーザーのグローバル `git config` を参照しないこと

### 2.4 操作主体の識別情報

- 実行時に解決した GitHub App の actor 情報（少なくとも `login`）を、各ワークフローが参照できること
- PRレビューコメント対応ワークフローは、解決した actor `login` を用いて自己コメントを除外できること
- ワークフローが GitHub 上に記録した操作について、人のコメントや操作と AI Agent の操作を区別できること

### 2.5 ワークフロー横断での適用

| ワークフロー          | GitHub App 主体で実行する主な操作                                     |
| --------------------- | ---------------------------------------------------------------------- |
| `story` / `decompose` | Story Issue の参照、Task Issue 作成、PR 作成、コメント投稿、ラベル更新 |
| `task`                | Issue ラベル更新、PR 作成、レビュー結果コメント投稿、自動マージ        |
| `review-response`     | レビュー返信投稿、対応結果コメント投稿、修正コミット push              |

- ワークフローごとに別の認証方式や別アカウントを使い分けてはならないこと
- GitHub App の設定解決ロジックは、GitHub 連携ワークフローから共通に利用できること

### 2.6 異常時の挙動

- `githubApp` 設定が不足している場合は、不足項目（`appId` / `installationId` / `privateKeyRef` 等）を具体的にログ出力して終了コード `1` で終了すること
- GitHub App の actor 情報を解決できず、自己コメント除外や監査表示に必要な情報が不足する場合は、処理を継続せず設定不備として扱うこと
- 認証失敗時に、ユーザーの `gh auth login` 状態の変更やグローバル `git config` の書き換えを試みてはならないこと

## 3. 非機能要件

| 項目             | 要件                                                                     |
| ---------------- | ------------------------------------------------------------------------ |
| **監査性**       | どの GitHub App / Installation を使用したかをログで追跡できること        |
| **秘密情報管理** | 秘密鍵の実値を設定ファイル・ログ・PR コメントへ出力しないこと            |
| **一貫性**       | 同一実行内の GitHub 書き込み操作がすべて同じ GitHub App 主体で行われること |

## 4. UI 要件

本要件は CLI ツールの GitHub 連携に関するものであり、画面 UI は存在しない。

以下の CLI 出力を行うこと:

| 場面         | 出力内容                                                                    |
| ------------ | --------------------------------------------------------------------------- |
| 設定解決完了 | `GitHub App 認証を使用します: appId={appId}, installationId={installationId}` |
| 設定不備     | 不足または解決できなかった設定項目と参照名                                  |
| 認証失敗     | Installation Token 取得失敗の理由                                           |

## 5. 制約条件

- GitHub 書き込み操作は `IGitHubGateway` / `IPullRequestGateway` / `IIssueGateway` 等の既存ポートを通じて行うこと
- GitHub App の秘密鍵は `.aigile/config.json` に平文で保存しないこと
- GitHub 操作主体の実現のために、ユーザー個人の `gh` 認証状態やグローバル `git config` への依存を追加してはならないこと

## 6. 受け入れ条件

- [ ] AC-001: `.aigile/config.json` で GitHub App 利用に必要な非機密設定を定義できる
- [ ] AC-002: GitHub App の秘密情報は設定ファイルに保存されず、参照先のみが保持される
- [ ] AC-003: Issue 作成、PR 作成、コメント投稿、ラベル付与、マージ等の GitHub 操作が GitHub 上で aigile 専用アカウントによるものとして識別できる
- [ ] AC-004: 実行ユーザーの `gh` 認証状態やローカルの `git config` を変更しても、aigile の GitHub 操作主体はユーザー個人アカウントに変化しない
- [ ] AC-005: GitHub App 設定または秘密情報が不足している場合、ユーザー個人アカウントへフォールバックせず設定不備として明示的に失敗する
- [ ] AC-006: `story` / `task` / `review-response` の各 GitHub 連携ワークフローで、同一の GitHub App 設定が一貫して適用される
