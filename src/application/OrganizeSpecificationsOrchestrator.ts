import { randomBytes } from 'node:crypto';
import type { IGitGateway } from './ports/IGitGateway.js';
import type { IPullRequestGateway } from './ports/IPullRequestGateway.js';
import type { ILogger } from './ports/ILogger.js';
import type { OrganizeSpecificationsUseCase } from './usecases/OrganizeSpecificationsUseCase.js';
import { BranchName } from '../domain/value-objects/BranchName.js';
import { CommitMessage } from '../domain/value-objects/CommitMessage.js';
import type { PullRequest } from '../domain/entities/PullRequest.js';

export interface OrganizeSpecificationsOptions {
  dryRun?: boolean;
  reviewer?: string;
}

export interface OrganizeSpecificationsOrchestratorResult {
  pr?: PullRequest;
}

export class OrganizeSpecificationsOrchestrator {
  constructor(
    private readonly gitGateway: IGitGateway,
    private readonly prGateway: IPullRequestGateway,
    private readonly organizeSpecifications: OrganizeSpecificationsUseCase,
    private readonly logger: ILogger,
    private readonly config: {
      baseBranch: string;
      /** GitHub account name of the product owner; used as reviewer when options.reviewer is not set */
      productOwner?: string;
    },
  ) {}

  async execute(
    options: OrganizeSpecificationsOptions = {},
  ): Promise<OrganizeSpecificationsOrchestratorResult> {
    if (options.dryRun) {
      this.logger.info('[dry-run] organize-specifications を実行します（変更・PR 作成なし）');
      return {};
    }

    this.logger.step('1/3', 'ブランチ作成 & L2 要件ドキュメント整理 (AI)');
    const dateSuffix = new Date().toISOString().slice(0, 10);
    const randomSuffix = randomBytes(3).toString('hex');
    const branchName = BranchName.create(`organize-specifications/${dateSuffix}-${randomSuffix}`);
    await this.gitGateway.checkoutAndPullBranch(this.config.baseBranch);
    await this.gitGateway.createBranch(branchName);
    this.logger.info(`ブランチ作成: ${branchName.value}`);

    const result = await this.organizeSpecifications.execute();

    this.logger.step('2/3', 'コミット & プッシュ');
    const hasChanges = await this.gitGateway.hasChanges();
    if (hasChanges) {
      const commitMessage = CommitMessage.create(
        'docs: organize L2 specifications from L1 requirements',
      );
      await this.gitGateway.commitAll(commitMessage);
      await this.gitGateway.push(branchName);
      this.logger.info('変更をコミット & プッシュしました');
    }

    this.logger.step('3/3', 'PR 作成');
    const prBody = [
      '## L2 要件ドキュメント整理',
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
      title: 'docs: L2 要件ドキュメント整理',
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
