import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import type { ReviewComment } from '../../domain/entities/ReviewComment.js';

export class CollectReviewCommentsUseCase {
  constructor(
    private readonly pullRequestGateway: IPullRequestGateway,
    private readonly logger: ILogger,
    private readonly botAccount: string | undefined,
  ) {}

  async execute(prNumber: number): Promise<ReviewComment[]> {
    this.logger.info(`Fetching review comments for PR #${prNumber}...`);
    const comments = await this.pullRequestGateway.getReviewComments(prNumber);

    if (!this.botAccount) {
      this.logger.info(
        `Collected ${comments.length} review comment(s) (no bot account configured)`,
      );
      return comments;
    }

    const filtered = comments.filter((c) => c.author !== this.botAccount);
    const excluded = comments.length - filtered.length;
    if (excluded > 0) {
      this.logger.info(`Excluded ${excluded} comment(s) posted by ${this.botAccount}`);
    }
    this.logger.info(`Collected ${filtered.length} review comment(s)`);
    return filtered;
  }
}
