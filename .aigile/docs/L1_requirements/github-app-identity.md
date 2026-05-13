---
doc:
  id: 'req:github-app-identity'
  title: 'GitHub App 操作主体 要求'
  type: 'requirement'
  status: 'active'
  derives_from:
    - ref: 'story:#2'
      relation: 'implements'
  updated: '2026-04-21'
---

# GitHub App 操作主体 要求

## 1. 背景と目的

現在の aigile による GitHub 操作は、`gh` コマンドの認証状態やローカルの `git config` に依存し、
Issue・PR・コメント・ラベル付与などの操作がユーザー本人のものとして見えてしまう場合がある。

本要求は、aigile が GitHub 上で行う操作の主体を、ユーザー個人のアカウントではなく
aigile 専用の GitHub App に紐づくアカウントとして一貫して扱うための方針を定める。
これにより、ユーザーの操作と AI Agent の操作を明確に区別し、監査性と運用上の分かりやすさを確保する。

## 2. ユーザー体験

ユーザー（開発者・プロジェクトオーナー）は以下の体験を得る:

1. aigile の設定ファイルで、GitHub App 利用に必要な非機密設定を定義できる
2. aigile を実行すると、GitHub 上に記録される操作主体が aigile 専用アカウントとして表示される
3. ユーザー自身のコメントや操作と、aigile によるコメントや操作を GitHub 上で容易に見分けられる
4. 実行環境ごとに `gh` のログイン状態や `git config` が異なっていても、aigile の GitHub 操作主体はぶれない

## 3. 要求事項

### 3.1 操作主体の一貫性

- aigile が実行する GitHub 上の操作は、aigile 専用の GitHub App に紐づくアカウントを主体として実行できること
- 対象となる操作には、少なくとも Issue 作成、PR 作成、コメント投稿、ラベル付与、マージその他 GitHub 上で aigile の操作主体として認識される操作を含むこと
- ユーザーは GitHub 上の表示によって、その操作が aigile によるものであることを識別できること

### 3.2 設定管理

- 設定ファイルにて、GitHub App 利用に必要な非機密情報を設定できること
- GitHub App の秘密情報は設定ファイルに記載せず、GitHub Secrets 等の機密情報ストアで管理できること
- 設定ファイルは、機密情報そのものではなく、必要に応じて参照先や識別子のみを保持できること

### 3.3 ユーザー環境からの独立

- aigile の GitHub 操作主体は、実行ユーザーの `gh` 認証状態やローカルの `git config` の表示名・メールアドレスに依存しないこと
- GitHub App 設定が利用できない場合、ユーザー個人のアカウントにフォールバックせず、設定不備として明示的に扱えること

### 3.4 ワークフロー横断での適用

- 本要求は、Story / Task / PR レビューコメント対応を含む aigile の GitHub 連携ワークフロー全体に一貫して適用できること
- ワークフローごとに異なる操作主体が混在せず、aigile の GitHub 操作主体が統一されること

## 4. 受け入れ条件

- [ ] AC-001: 設定ファイルで GitHub App 利用に必要な非機密設定を定義できる
- [ ] AC-002: GitHub App の秘密情報は設定ファイルに保存されず、GitHub Secrets 等の機密情報ストアで管理される
- [ ] AC-003: aigile が実行した Issue 作成、PR 作成、コメント投稿、ラベル付与等の GitHub 操作が、GitHub 上で aigile 専用アカウントによるものとして識別できる
- [ ] AC-004: 実行ユーザーの `gh` 認証状態やローカルの `git config` を変更しても、aigile の GitHub 操作主体はユーザー個人アカウントに変化しない
- [ ] AC-005: GitHub App 設定または秘密情報が不足している場合、aigile はユーザー個人アカウントにフォールバックせず、設定不備として明示的に扱う
- [ ] AC-006: Story / Task / PR レビューコメント対応を含む GitHub 連携ワークフローで、aigile の操作主体が一貫して適用される

## 5. スコープ外

- GitHub App 自体の作成手順や GitHub 側での権限付与作業
- GitHub Secrets 等の機密情報ストアの具体的な作成・配布手順
- ユーザー本人が手動で行う GitHub 操作の主体管理
