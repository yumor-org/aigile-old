import type { ParseIssueUseCase } from './usecases/ParseIssueUseCase.js';
import type { DesignAndImplementUseCase } from './usecases/DesignAndImplementUseCase.js';
import type { ReviewUseCase } from './usecases/ReviewUseCase.js';
import type { CreatePullRequestUseCase } from './usecases/CreatePullRequestUseCase.js';
import type { AutoMergePullRequestUseCase } from './usecases/AutoMergePullRequestUseCase.js';
import type { IGitGateway } from './ports/IGitGateway.js';
import type { IPullRequestGateway } from './ports/IPullRequestGateway.js';
import type { ILogger } from './ports/ILogger.js';
import type { IssueNumber } from '../domain/value-objects/IssueNumber.js';
import type { ReviewResult } from '../domain/entities/ReviewResult.js';
import { CommitMessage } from '../domain/value-objects/CommitMessage.js';
import { WorkflowError } from '../domain/errors/WorkflowError.js';

export class TaskWorkflowOrchestrator {
  constructor(
    private readonly parseIssue: ParseIssueUseCase,
    private readonly designAndImplement: DesignAndImplementUseCase,
    private readonly review: ReviewUseCase,
    private readonly createPR: CreatePullRequestUseCase,
    private readonly autoMergePR: AutoMergePullRequestUseCase,
    private readonly gitGateway: IGitGateway,
    private readonly prGateway: IPullRequestGateway,
    private readonly logger: ILogger,
  ) {}

  async execute(issueNumber: IssueNumber): Promise<void> {
    this.logger.step('1/5', 'Issue 解析');
    const issue = await this.parseIssue.execute(issueNumber);

    this.logger.step('2/5', '設計＆実装');
    const repoStructure = await this.gitGateway.getRepoStructure();
    const result = await this.designAndImplement.execute(issue, repoStructure);

    this.logger.step('3/5', 'PR 作成');
    const pr = await this.createPR.execute(issue, result);

    this.logger.step('4/5', 'レビュー');
    let review: ReviewResult;
    if (result.timedOut) {
      this.logger.info('⚠️  設計＆実装がタイムアウトしたため、レビューをスキップします。');
      review = {
        approved: false,
        summary: '⚠️ 設計＆実装がタイムアウトしたため、レビューはスキップされました。',
      };
    } else {
      try {
        review = await this.review.execute(issue, result);
      } catch (err) {
        if (err instanceof WorkflowError && err.isTimeout) {
          this.logger.info(
            '⚠️  レビューがタイムアウトしました。スキップして自動マージに進みます。',
          );
          review = {
            approved: false,
            summary: '⚠️ レビューはタイムアウトのためスキップされました。',
          };
        } else {
          throw err;
        }
      }
    }

    // レビュー結果をPRコメントとして投稿する
    const reviewStatus = review.approved ? '✅ 承認' : '❌ 要修正';
    const reviewComment = `## レビュー結果\n\n**ステータス**: ${reviewStatus}\n\n${review.summary}`;
    await this.prGateway.addComment(pr.number, reviewComment);
    this.logger.info('Review result posted as PR comment.');

    this.logger.step('5/5', 'PR 自動マージ');
    const shouldAutoMerge = this.autoMergePR.logWorklogStatus();

    this.logger.info('check PR comment.');

    // ワークログをコミット＆プッシュ（自動マージの有効/無効状態を含める）
    const worklogMessage = CommitMessage.create('chore: update worklog');
    await this.gitGateway.commitPaths(['.aigile/worklog/'], worklogMessage);
    await this.gitGateway.push(result.branch);

    if (shouldAutoMerge) {
      await this.autoMergePR.execute(pr, review);
    }
  }
}
