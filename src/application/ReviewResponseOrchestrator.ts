import type { CollectReviewCommentsUseCase } from './usecases/CollectReviewCommentsUseCase.js';
import type { CheckDuplicateProcessingUseCase } from './usecases/CheckDuplicateProcessingUseCase.js';
import type { AnalyzeReviewCommentsUseCase } from './usecases/AnalyzeReviewCommentsUseCase.js';
import type { ExecuteReviewResponseUseCase } from './usecases/ExecuteReviewResponseUseCase.js';
import type { ReportReviewResponseUseCase } from './usecases/ReportReviewResponseUseCase.js';
import type { IPullRequestGateway } from './ports/IPullRequestGateway.js';
import type { IGitGateway } from './ports/IGitGateway.js';
import type { ILogger } from './ports/ILogger.js';
import { WorkflowError } from '../domain/errors/WorkflowError.js';

export interface ReviewResponseOptions {
  dryRun?: boolean;
}

export class ReviewResponseOrchestrator {
  constructor(
    private readonly collectReviewComments: CollectReviewCommentsUseCase,
    private readonly checkDuplicateProcessing: CheckDuplicateProcessingUseCase,
    private readonly analyzeReviewComments: AnalyzeReviewCommentsUseCase,
    private readonly executeReviewResponse: ExecuteReviewResponseUseCase,
    private readonly reportReviewResponse: ReportReviewResponseUseCase,
    private readonly prGateway: IPullRequestGateway,
    private readonly gitGateway: IGitGateway,
    private readonly logger: ILogger,
    private readonly config: { baseBranch: string },
  ) {}

  async execute(prNumber: number, options: ReviewResponseOptions = {}): Promise<void> {
    const { dryRun = false } = options;

    this.logger.info(`PR #${prNumber} のレビューコメント対応を開始します`);

    // Phase 1: Collect PR info and review comments
    this.logger.step('1/5', 'PR 情報・レビューコメント収集');
    const pr = await this.prGateway.getPullRequest(prNumber);
    const reviewComments = await this.collectReviewComments.execute(prNumber);
    this.logger.info(`${reviewComments.length} 件のレビューコメントを取得しました`);

    // Phase 2: Duplicate processing check (before checkout to avoid unnecessary branch switch)
    this.logger.step('2/5', '重複処理防止チェック');
    const { alreadyProcessing } = await this.checkDuplicateProcessing.check(prNumber);
    if (alreadyProcessing) {
      this.logger.info(`PR #${prNumber} はすでに処理中のためスキップします`);
      return;
    }

    // Checkout the PR branch so AI can edit files on it
    await this.gitGateway.checkoutAndPullBranch(pr.branch.value);
    this.logger.info(`Checked out PR branch: ${pr.branch.value}`);

    let markerCommentId: number | undefined;
    if (!dryRun) {
      markerCommentId = await this.checkDuplicateProcessing.markProcessing(prNumber);
    }

    try {
      // Phase 3: Analyze review comments with AI
      this.logger.step('3/5', 'コメント解析 (AI)');
      const prDiff = await this.gitGateway.diffAgainstBase(this.config.baseBranch);
      const actions = await this.analyzeReviewComments.execute({ prDiff, reviewComments });

      if (dryRun) {
        this.logger.info('[dry-run] 対応方針:');
        for (const action of actions) {
          this.logger.info(`  [${action.action}] comment #${action.commentId}: ${action.reason}`);
        }
        return;
      }

      // Phase 4: Execute actions (code fixes and/or comment replies)
      this.logger.step('4/5', '対応実行');
      const results = await this.executeReviewResponse.execute({
        prNumber,
        prBranch: pr.branch.value,
        actions,
        reviewComments,
        dryRun: false,
      });

      for (const result of results) {
        this.logger.info(`[${result.action}] comment #${result.commentId}: ${result.reason}`);
      }

      // Phase 5: Report results and clean up processing marker
      this.logger.step('5/5', '対応結果報告');
      await this.reportReviewResponse.execute(prNumber, results, markerCommentId!);

      this.logger.info(`PR #${prNumber} のレビューコメント対応が完了しました`);
    } catch (err) {
      const isTimeout = err instanceof WorkflowError && err.isTimeout;

      if (isTimeout) {
        this.logger.error(`AI 実行がタイムアウトしました: ${(err as Error).message}`);
        if (!dryRun) {
          try {
            const timeoutBody =
              '<!-- aigile:review-response:done -->\n\n⚠️ AI 実行がタイムアウトしました。処理は完了していません。再度実行してください。';
            await this.prGateway.addComment(prNumber, timeoutBody);
          } catch {
            // ignore secondary errors
          }
        }
      }

      if (markerCommentId !== undefined) {
        try {
          await this.checkDuplicateProcessing.markDone(prNumber, markerCommentId);
        } catch {
          // ignore cleanup errors
        }
      }

      throw err;
    }
  }
}
