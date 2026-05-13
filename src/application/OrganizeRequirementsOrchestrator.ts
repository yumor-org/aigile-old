import { randomBytes } from 'node:crypto';
import type { IIssueGateway } from './ports/IIssueGateway.js';
import type { IGitGateway } from './ports/IGitGateway.js';
import type { IPullRequestGateway } from './ports/IPullRequestGateway.js';
import type { ILogger } from './ports/ILogger.js';
import type { OrganizeRequirementsUseCase } from './usecases/OrganizeRequirementsUseCase.js';
import { BranchName } from '../domain/value-objects/BranchName.js';
import { CommitMessage } from '../domain/value-objects/CommitMessage.js';
import type { PullRequest } from '../domain/entities/PullRequest.js';

export interface OrganizeRequirementsOptions {
  dryRun?: boolean;
  reviewer?: string;
}

export interface OrganizeRequirementsOrchestratorResult {
  pr?: PullRequest;
}

export class OrganizeRequirementsOrchestrator {
  constructor(
    private readonly issueGateway: IIssueGateway,
    private readonly gitGateway: IGitGateway,
    private readonly prGateway: IPullRequestGateway,
    private readonly organizeRequirements: OrganizeRequirementsUseCase,
    private readonly logger: ILogger,
    private readonly config: {
      baseBranch: string;
      storyLabel: string;
      /** GitHub account name of the product owner; used as reviewer when options.reviewer is not set */
      productOwner?: string;
    },
  ) {}

  async execute(
    options: OrganizeRequirementsOptions = {},
  ): Promise<OrganizeRequirementsOrchestratorResult> {
    this.logger.step('1/4', 'Story Issue 一覧取得');
    const storyIssues = await this.issueGateway.listStoryIssues(this.config.storyLabel);
    this.logger.info(`${storyIssues.length} 件の Story Issue を取得しました`);

    if (storyIssues.length === 0) {
      this.logger.info('検討対象の Story Issue がありません。終了します。');
      return {};
    }

    if (options.dryRun) {
      this.logger.info('\n[dry-run] 対象 Story Issue:');
      for (const issue of storyIssues) {
        this.logger.info(`  #${issue.number}: ${issue.title}`);
      }
      return {};
    }

    this.logger.step('2/4', 'ブランチ作成 & L1 要求ドキュメント整理 (AI)');
    const dateSuffix = new Date().toISOString().slice(0, 10);
    const randomSuffix = randomBytes(3).toString('hex');
    const branchName = BranchName.create(`organize-requirements/${dateSuffix}-${randomSuffix}`);
    await this.gitGateway.checkoutAndPullBranch(this.config.baseBranch);
    await this.gitGateway.createBranch(branchName);
    this.logger.info(`ブランチ作成: ${branchName.value}`);

    const result = await this.organizeRequirements.execute(storyIssues);

    this.logger.step('3/4', 'コミット & プッシュ');
    const hasChanges = await this.gitGateway.hasChanges();
    if (hasChanges) {
      const commitMessage = CommitMessage.create(
        'docs: organize L1 requirements from Story Issues',
      );
      await this.gitGateway.commitAll(commitMessage);
      await this.gitGateway.push(branchName);
      this.logger.info('変更をコミット & プッシュしました');
    }

    this.logger.step('4/4', 'PR 作成');
    const storyList = storyIssues.map((i) => `- #${i.number}: ${i.title}`).join('\n');
    const prBody = [
      '## L1 要求ドキュメント整理',
      '',
      '### 対象 Story Issue',
      '',
      storyList,
      '',
      '### 変更内容',
      '',
      result.diffStat || '(変更なし)',
      '',
      '---',
      '',
      '> このPRはプロダクトオーナーのレビューが必要です。自動マージは行われません。',
    ].join('\n');

    const reviewer = options.reviewer ?? this.config.productOwner;
    const reviewers = reviewer ? [reviewer] : [];
    const pr = await this.prGateway.create({
      title: 'docs: L1 要求ドキュメント整理',
      body: prBody,
      base: this.config.baseBranch,
      head: branchName.value,
      reviewers,
    });
    this.logger.info(`PR 作成完了: ${pr.url}`);

    if (reviewers.length > 0) {
      this.logger.info(`レビュー依頼: ${reviewers.join(', ')}`);
    }

    return { pr };
  }
}
