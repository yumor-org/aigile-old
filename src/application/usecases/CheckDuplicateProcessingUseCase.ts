import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { ILogger } from '../ports/ILogger.js';

export const PROCESSING_MARKER = '<!-- aigile:review-response:processing -->';

export interface DuplicateCheckResult {
  alreadyProcessing: boolean;
}

export class CheckDuplicateProcessingUseCase {
  constructor(
    private readonly pullRequestGateway: IPullRequestGateway,
    private readonly logger: ILogger,
  ) {}

  async check(prNumber: number): Promise<DuplicateCheckResult> {
    this.logger.info(`Checking for duplicate processing marker on PR #${prNumber}...`);
    const comments = await this.pullRequestGateway.getComments(prNumber);
    const alreadyProcessing = comments.some((c) => c.body.includes(PROCESSING_MARKER));
    if (alreadyProcessing) {
      this.logger.info(`Processing marker already exists on PR #${prNumber}. Skipping.`);
    }
    return { alreadyProcessing };
  }

  async markProcessing(prNumber: number): Promise<number> {
    this.logger.info(`Posting processing marker to PR #${prNumber}...`);
    const { id } = await this.pullRequestGateway.addComment(prNumber, PROCESSING_MARKER);
    this.logger.info(`Processing marker posted (comment ID: ${id})`);
    return id;
  }

  async markDone(prNumber: number, markerCommentId: number): Promise<void> {
    this.logger.info(
      `Removing processing marker (comment ID: ${markerCommentId}) from PR #${prNumber}...`,
    );
    await this.pullRequestGateway.deleteComment(markerCommentId);
  }
}
