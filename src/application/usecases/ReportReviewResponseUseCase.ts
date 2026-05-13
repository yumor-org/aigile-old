import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import type { ExecutionResult } from '../../domain/entities/ExecutionResult.js';
import type { CommentAction } from '../../domain/entities/ReviewCommentAction.js';

const ACTION_LABELS: Record<CommentAction, string> = {
  'fix+reply': 'コード修正＋返信',
  reply: 'コメント返信',
  skip: 'スキップ',
  unable: '対応不可',
};

export class ReportReviewResponseUseCase {
  constructor(
    private readonly pullRequestGateway: IPullRequestGateway,
    private readonly logger: ILogger,
  ) {}

  async execute(
    prNumber: number,
    results: ExecutionResult[],
    markerCommentId: number,
  ): Promise<void> {
    const body = this.buildSummary(results);

    this.logger.info(`Posting result summary to PR #${prNumber}...`);
    await this.pullRequestGateway.addComment(prNumber, body);

    this.logger.info(`Removing processing marker (comment #${markerCommentId})...`);
    await this.pullRequestGateway.deleteComment(markerCommentId);
  }

  private buildSummary(results: ExecutionResult[]): string {
    const rows = results.map((r, i) => {
      const actionLabel = ACTION_LABELS[r.action];
      let note: string;
      if (r.action === 'fix+reply') {
        note = r.commitSha ? r.commitSha.slice(0, 7) : '—';
      } else if (r.action === 'skip') {
        note = 'AI 向け指示ではないため';
      } else if (r.action === 'unable') {
        note = r.reason.slice(0, 60) + (r.reason.length > 60 ? '…' : '');
      } else {
        note = '—';
      }
      const preview = r.commentPreview;
      return `| ${i + 1} | ${preview} | ${actionLabel} | ${note} |`;
    });

    const fixCount = results.filter((r) => r.action === 'fix+reply').length;
    const replyCount = results.filter((r) => r.action === 'reply').length;
    const skipCount = results.filter((r) => r.action === 'skip').length;
    const unableCount = results.filter((r) => r.action === 'unable').length;

    return [
      '<!-- aigile:review-response:done -->',
      '',
      '## AI レビューコメント対応結果',
      '',
      '| # | コメント | アクション | 備考 |',
      '| --- | --- | --- | --- |',
      ...rows,
      '',
      `合計: ${results.length} 件処理（修正: ${fixCount} 件、返信: ${replyCount} 件、スキップ: ${skipCount} 件、対応不可: ${unableCount} 件）`,
    ].join('\n');
  }
}
