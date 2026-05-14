import { cp, mkdir, access, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IGitGateway } from '../ports/IGitGateway.js';
import type { ILabelGateway, LabelDefinition } from '../ports/ILabelGateway.js';
import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { ISecretGateway } from '../ports/ISecretGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import { CommitMessage } from '../../domain/value-objects/CommitMessage.js';

const APP_PRIVATE_KEY_SECRET_NAME = 'AIGILE_GITHUB_APP_PRIVATE_KEY';
const ANTHROPIC_API_KEY_SECRET_NAME = 'ANTHROPIC_API_KEY';

export interface GitHubAppSetupInputs {
  appId: string;
  installationId: string;
  privateKeyPemContent: string;
}

const LABELS: LabelDefinition[] = [
  // Task Issue ステータス
  { name: 'aigile:task:status:ready', color: '0E8A16', description: '実装着手可能' },
  { name: 'aigile:task:status:in-progress', color: 'FBCA04', description: '実装中' },
  { name: 'aigile:task:status:in-review', color: '1D76DB', description: 'レビュー中' },
  // 優先度（Story/Task 共通）
  {
    name: 'aigile:issue:priority:P0-immediately',
    color: 'B60205',
    description: '優先度: 最優先（即時対応）',
  },
  { name: 'aigile:issue:priority:P1-high', color: 'D93F0B', description: '優先度: 高' },
  { name: 'aigile:issue:priority:P2-medium', color: 'FBCA04', description: '優先度: 中' },
  { name: 'aigile:issue:priority:P3-low', color: '0E8A16', description: '優先度: 低' },
  // Story Issue ステータス
  {
    name: 'aigile:story:status:ready',
    color: '0E8A16',
    description: 'ストーリー: ワークフロー対象',
  },
  {
    name: 'aigile:story:status:req-reviewing',
    color: 'FBCA04',
    description: 'ストーリー: 要求整理中',
  },
  {
    name: 'aigile:story:status:req-fixed',
    color: '0E8A16',
    description: 'ストーリー: 要求整理完了',
  },
  {
    name: 'aigile:story:status:spec-reviewing',
    color: 'FBCA04',
    description: 'ストーリー: 要件定義中',
  },
  {
    name: 'aigile:story:status:spec-fixed',
    color: '0E8A16',
    description: 'ストーリー: 要件定義完了',
  },
  {
    name: 'aigile:story:status:arch-reviewing',
    color: 'FBCA04',
    description: 'ストーリー: 基本設計中',
  },
  {
    name: 'aigile:story:status:arch-fixed',
    color: '0E8A16',
    description: 'ストーリー: 基本設計完了',
  },
  // Issue タイプ
  { name: 'aigile:issue:type:story', color: 'C5DEF5', description: 'Issue 種別: ストーリー' },
  { name: 'aigile:issue:type:task', color: 'BFD4F2', description: 'Issue 種別: タスク' },
];

const SETUP_BRANCH = 'feat/aigile-setup';
const SETUP_COMMIT_MSG = 'feat: aigile のセットアップ';
const SETUP_PR_TITLE = 'feat: aigile のセットアップ';
const SETUP_PR_BODY = `## 概要

aigle のセットアップファイルを追加します。

### 変更内容

- \`.gitignore\` — \`node_modules/\` を追加
- \`.github/ISSUE_TEMPLATE/task-issue.yml\` — Task Issue テンプレート
- \`.github/ISSUE_TEMPLATE/story-issue.yml\` — Story Issue テンプレート
- \`.github/PULL_REQUEST_TEMPLATE/task.md\` — Pull Request テンプレート
- \`.github/actions/aigile-setup-gh/action.yml\` — aigile 用 gh 固定版インストール + gh copilot 利用可能化の composite action
- \`.github/workflows/ci-for-aigile.yml\` — プレースホルダー CI ワークフロー（必ず失敗。各プロジェクトの CI に置き換えてください）
- \`.github/workflows/aigile-task.yml\` — タスク実装ワークフロー（GitHub Actions）
- \`.github/workflows/aigile-decompose.yml\` — ストーリー分解ワークフロー（GitHub Actions）
- \`.github/workflows/aigile-organize-requirements.yml\` — 要求整理ワークフロー（GitHub Actions）
- \`.github/workflows/aigile-organize-specifications.yml\` — 要件定義ワークフロー（GitHub Actions）
- \`.github/workflows/aigile-consider-architecture.yml\` — 基本設計ワークフロー（GitHub Actions）
- \`.github/workflows/aigile-review-response.yml\` — レビュー対応ワークフロー（GitHub Actions）
- \`.aigile/config.json\` — aigile 設定ファイル`;

const WORKFLOW_FILES = [
  'ci-for-aigile.yml',
  'aigile-task.yml',
  'aigile-decompose.yml',
  'aigile-organize-requirements.yml',
  'aigile-organize-specifications.yml',
  'aigile-consider-architecture.yml',
  'aigile-review-response.yml',
] as const;

const ACTION_FILES = ['aigile-setup-gh/action.yml'] as const;

export class SetupRepositoryUseCase {
  constructor(
    private readonly gitGateway: IGitGateway,
    private readonly labelGateway: ILabelGateway,
    private readonly prGateway: IPullRequestGateway,
    private readonly secretGateway: ISecretGateway,
    private readonly logger: ILogger,
    private readonly config: {
      templatesDir: string;
      baseBranch?: string;
      githubApp?: GitHubAppSetupInputs;
      anthropicApiKey?: string;
    },
  ) {}

  async execute(): Promise<void> {
    const baseBranch = await this.resolveBaseBranch();
    this.logger.info(`baseBranch: ${baseBranch}`);

    await this.setupLabels();
    await this.setupFilesAndCreatePR(baseBranch);
    if (this.config.githubApp) {
      await this.registerGitHubAppPrivateKey(this.config.githubApp);
    }
    if (this.config.anthropicApiKey) {
      await this.registerAnthropicApiKey(this.config.anthropicApiKey);
    }

    this.logger.info('すべてのセットアップが完了しました');
  }

  private async registerGitHubAppPrivateKey(app: GitHubAppSetupInputs): Promise<void> {
    this.logger.info('GitHub App Private Key を GitHub Secrets に登録します');
    await this.secretGateway.setRepoSecret(APP_PRIVATE_KEY_SECRET_NAME, app.privateKeyPemContent);
    this.logger.info(`  ✔ ${APP_PRIVATE_KEY_SECRET_NAME} を登録しました`);
  }

  private async registerAnthropicApiKey(apiKey: string): Promise<void> {
    this.logger.info('Anthropic API Key を GitHub Secrets に登録します');
    await this.secretGateway.setRepoSecret(ANTHROPIC_API_KEY_SECRET_NAME, apiKey);
    this.logger.info(`  ✔ ${ANTHROPIC_API_KEY_SECRET_NAME} を登録しました`);
  }

  private async resolveBaseBranch(): Promise<string> {
    const defaultBranch = await this.gitGateway.getDefaultBranch();
    if (!this.config.baseBranch) {
      this.logger.info(
        `Warning: --base-branch が未指定のため、リモートのデフォルトブランチ "${defaultBranch}" を使用します。`,
      );
      return defaultBranch;
    }
    if (!(await this.gitGateway.remoteBranchExists(this.config.baseBranch))) {
      this.logger.info(
        `Warning: 指定されたブランチ "${this.config.baseBranch}" はリモートに存在しません。デフォルトブランチ "${defaultBranch}" を使用します。`,
      );
      return defaultBranch;
    }
    return this.config.baseBranch;
  }

  private async setupLabels(): Promise<void> {
    this.logger.info('ラベルをセットアップします');
    for (const label of LABELS) {
      const created = await this.labelGateway.createLabel(label);
      if (created) {
        this.logger.info(`  ✔ 作成: ${label.name}`);
      } else {
        this.logger.info(`  - スキップ: ${label.name}（既に存在）`);
      }
    }
    this.logger.info('ラベルのセットアップが完了しました');
  }

  private async setupFilesAndCreatePR(baseBranch: string): Promise<void> {
    this.logger.info('セットアップファイルをまとめて PR として作成します');

    const issueDest = '.github/ISSUE_TEMPLATE';
    const prDest = '.github/PULL_REQUEST_TEMPLATE';
    const actionsDir = '.github/actions';
    const workflowsDir = '.github/workflows';
    const configDir = '.aigile';
    const configFile = `${configDir}/config.json`;
    const gitignoreFile = '.gitignore';

    // --- baseBranch をチェックアウトしてからファイルを作成する ---
    await this.gitGateway.checkoutNewBranchFromRemote(SETUP_BRANCH, baseBranch);

    // --- .gitignore: add node_modules/ if missing ---
    const gitignoreExists = await access(gitignoreFile)
      .then(() => true)
      .catch(() => false);
    const gitignoreContent = gitignoreExists ? await readFile(gitignoreFile, 'utf-8') : '';
    const nodeModulesAlreadyIgnored = gitignoreContent.split('\n').some((line) => {
      const trimmed = line.trim();
      return trimmed === 'node_modules' || trimmed === 'node_modules/';
    });
    if (!nodeModulesAlreadyIgnored) {
      const newContent =
        gitignoreContent.endsWith('\n') || gitignoreContent === ''
          ? gitignoreContent + 'node_modules/\n'
          : gitignoreContent + '\nnode_modules/\n';
      await writeFile(gitignoreFile, newContent, 'utf-8');
      this.logger.info('  ✔ .gitignore に node_modules/ を追加しました');
    } else {
      this.logger.info('  - スキップ: .gitignore に node_modules/ は既に存在します');
    }

    // --- Issue/PR テンプレート: copy if missing ---
    const issueDestExists = await access(issueDest)
      .then(() => true)
      .catch(() => false);
    const prDestExists = await access(prDest)
      .then(() => true)
      .catch(() => false);
    if (!issueDestExists || !prDestExists) {
      await mkdir(issueDest, { recursive: true });
      await mkdir(prDest, { recursive: true });
      await cp(join(this.config.templatesDir, 'ISSUE_TEMPLATE'), issueDest, { recursive: true });
      await cp(join(this.config.templatesDir, 'PULL_REQUEST_TEMPLATE'), prDest, {
        recursive: true,
      });
      this.logger.info(`  ✔ コピー: ${issueDest}`);
      this.logger.info(`  ✔ コピー: ${prDest}`);
    } else {
      this.logger.info(
        '  - スキップ: テンプレートは既に存在します（.github/ISSUE_TEMPLATE, .github/PULL_REQUEST_TEMPLATE）',
      );
    }

    // --- .github/workflows/: deploy aigile workflow files individually if missing ---
    await mkdir(workflowsDir, { recursive: true });
    for (const wf of WORKFLOW_FILES) {
      const destFile = `${workflowsDir}/${wf}`;
      const wfExists = await access(destFile)
        .then(() => true)
        .catch(() => false);
      if (!wfExists) {
        await cp(join(this.config.templatesDir, 'workflows', wf), destFile);
        this.logger.info(`  ✔ ワークフローを作成しました: ${destFile}`);
      } else {
        this.logger.info(`  - スキップ: ワークフローが既に存在します: ${destFile}`);
      }
    }

    // --- .github/actions/: deploy shared composite actions individually if missing ---
    await mkdir(actionsDir, { recursive: true });
    for (const actionFile of ACTION_FILES) {
      const destFile = `${actionsDir}/${actionFile}`;
      const actionExists = await access(destFile)
        .then(() => true)
        .catch(() => false);
      if (!actionExists) {
        await mkdir(join(actionsDir, 'aigile-setup-gh'), { recursive: true });
        await cp(join(this.config.templatesDir, 'actions', actionFile), destFile);
        this.logger.info(`  ✔ アクションを作成しました: ${destFile}`);
      } else {
        this.logger.info(`  - スキップ: アクションが既に存在します: ${destFile}`);
      }
    }

    // --- .aigile/config.json: create if missing ---
    const configExists = await access(configFile)
      .then(() => true)
      .catch(() => false);
    if (!configExists) {
      await mkdir(configDir, { recursive: true });
      const defaultConfig: Record<string, unknown> = {
        baseBranch,
        autoMerge: {
          enabled: true,
          mergeGate: [{ type: 'ai-review' }, { type: 'workflow', workflowName: 'ci-for-aigile' }],
        },
      };
      if (this.config.githubApp) {
        defaultConfig.githubApp = {
          appId: this.config.githubApp.appId,
          installationId: this.config.githubApp.installationId,
          privateKeyRef: `github-secret:${APP_PRIVATE_KEY_SECRET_NAME}`,
        };
      }
      await writeFile(configFile, JSON.stringify(defaultConfig, null, 2) + '\n', 'utf-8');
      this.logger.info(`  ✔ 設定ファイルを作成しました: ${configFile} (baseBranch: ${baseBranch})`);
    } else {
      this.logger.info(`  - スキップ: 設定ファイルが既に存在します: ${configFile}`);
    }

    // --- Create PR with all changes ---
    const setupPaths = [gitignoreFile, '.github/', configDir];
    const hasChanges = await this.gitGateway.hasChangesInPaths(setupPaths);
    if (!hasChanges) {
      this.logger.info('変更はありませんでした。PR の作成をスキップします。');
      return;
    }

    await this.gitGateway.commitPaths(setupPaths, CommitMessage.create(SETUP_COMMIT_MSG));
    await this.gitGateway.pushBranch(SETUP_BRANCH);

    const pr = await this.prGateway.create({
      title: SETUP_PR_TITLE,
      body: SETUP_PR_BODY,
      base: baseBranch,
      head: SETUP_BRANCH,
    });
    this.logger.info(`セットアップ PR を作成しました: ${pr.url}`);
  }
}
