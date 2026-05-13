import type { IGitGateway } from '../ports/IGitGateway.js';
import type { IAIService } from '../ports/IAIService.js';
import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { IPromptRenderer } from '../ports/IPromptRenderer.js';
import type { ILogger } from '../ports/ILogger.js';
import type { ReviewComment } from '../../domain/entities/ReviewComment.js';
import type { ReviewCommentAction } from '../../domain/entities/ReviewCommentAction.js';
import type { ExecutionResult } from '../../domain/entities/ExecutionResult.js';
import { CommitMessage } from '../../domain/value-objects/CommitMessage.js';

export class ExecuteReviewResponseUseCase {
  constructor(
    private readonly gitGateway: IGitGateway,
    private readonly aiService: IAIService,
    private readonly pullRequestGateway: IPullRequestGateway,
    private readonly promptRenderer: IPromptRenderer,
    private readonly logger: ILogger,
    private readonly config: { workingDir: string },
  ) {}

  async execute(params: {
    prNumber: number;
    prBranch: string;
    actions: ReviewCommentAction[];
    reviewComments: ReviewComment[];
    dryRun?: boolean;
  }): Promise<ExecutionResult[]> {
    const { prNumber, prBranch, actions, reviewComments, dryRun } = params;

    const commentMap = new Map<number, ReviewComment>(reviewComments.map((c) => [c.id, c]));
    const results: ExecutionResult[] = [];

    const fixActions = actions.filter((a) => a.action === 'fix+reply');
    let sharedCommitSha: string | undefined;

    if (fixActions.length > 0 && !dryRun) {
      sharedCommitSha = await this.executeCodeFixes(fixActions, commentMap, prNumber, prBranch);
    }

    for (const action of actions) {
      const comment = commentMap.get(action.commentId);
      const commentPreview = comment
        ? comment.body.slice(0, 80) + (comment.body.length > 80 ? '…' : '')
        : `#${action.commentId}`;

      const result: ExecutionResult = {
        commentId: action.commentId,
        action: action.action,
        reason: action.reason,
        commentPreview,
        commitSha: action.action === 'fix+reply' ? sharedCommitSha : undefined,
      };
      results.push(result);

      if (dryRun) {
        this.logger.info(
          `[dry-run] [${action.action}] comment #${action.commentId}: ${action.reason}`,
        );
        continue;
      }

      await this.postReply(
        prNumber,
        action.commentId,
        action.action,
        action.reason,
        sharedCommitSha,
      );
    }

    return results;
  }

  private async executeCodeFixes(
    fixActions: ReviewCommentAction[],
    commentMap: Map<number, ReviewComment>,
    prNumber: number,
    prBranch: string,
  ): Promise<string | undefined> {
    const fixItems = fixActions
      .map((a) => {
        const comment = commentMap.get(a.commentId);
        const location = comment
          ? `${comment.path}${comment.line !== null ? `:${comment.line}` : ''}`
          : '不明';
        return [
          `### Comment ID: ${a.commentId}`,
          `- File: ${location}`,
          `- Comment: ${comment?.body ?? ''}`,
          `- Action: ${a.reason}`,
        ].join('\n');
      })
      .join('\n\n');

    const prompt = await this.promptRenderer.render('review-response-fix', {
      prNumber,
      fixItems,
    });

    this.logger.info(`Invoking AI to fix ${fixActions.length} comment(s)...`);
    await this.aiService.invoke(prompt, this.config.workingDir);

    const hasChanges = await this.gitGateway.hasChanges();
    if (!hasChanges) {
      this.logger.info('AI produced no file changes for fix+reply actions.');
      return undefined;
    }

    const commitMessage = CommitMessage.create(`fix: address review comments\n\nrefs #${prNumber}`);
    const commitSha = await this.gitGateway.commitAll(commitMessage);
    await this.gitGateway.pushBranch(prBranch);
    this.logger.info(`コミット完了: ${commitSha}`);
    return commitSha;
  }

  private async postReply(
    prNumber: number,
    commentId: number,
    action: string,
    reason: string,
    commitSha: string | undefined,
  ): Promise<void> {
    let replyText: string;
    if (action === 'fix+reply') {
      const shaNote = commitSha ? `\n\nコミット: \`${commitSha.slice(0, 7)}\`` : '';
      replyText = `✅ 修正しました。\n\n${reason}${shaNote}`;
    } else if (action === 'reply') {
      replyText = reason;
    } else if (action === 'unable') {
      replyText = `⚠️ 対応できません。\n\n${reason}`;
    } else {
      return;
    }

    await this.pullRequestGateway.replyToReviewComment(prNumber, commentId, replyText);
    this.logger.info(`Reply posted to comment #${commentId}`);
  }
}
