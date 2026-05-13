import type { IAIService } from '../ports/IAIService.js';
import type { IPromptRenderer } from '../ports/IPromptRenderer.js';
import type { ILogger } from '../ports/ILogger.js';
import type { ReviewComment } from '../../domain/entities/ReviewComment.js';
import type { ReviewCommentAction } from '../../domain/entities/ReviewCommentAction.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

interface CommentThread {
  root: ReviewComment;
  replies: ReviewComment[];
}

export class AnalyzeReviewCommentsUseCase {
  constructor(
    private readonly aiService: IAIService,
    private readonly promptRenderer: IPromptRenderer,
    private readonly logger: ILogger,
    private readonly config: { workingDir: string; dryRun?: boolean },
  ) {}

  async execute(params: {
    prDiff: string;
    reviewComments: ReviewComment[];
  }): Promise<ReviewCommentAction[]> {
    const { prDiff, reviewComments } = params;

    if (reviewComments.length === 0) {
      this.logger.info('No review comments to analyze.');
      return [];
    }

    const threads = this.buildThreads(reviewComments);
    const formattedThreads = this.formatThreads(threads);

    const prompt = await this.promptRenderer.render('analyze-review-comments', {
      prDiff,
      threads: formattedThreads,
    });

    this.logger.info(`Invoking AI to analyze ${reviewComments.length} review comment(s)...`);
    const response = await this.aiService.invoke(prompt, this.config.workingDir);

    const actions = this.parseActions(response);

    if (this.config.dryRun) {
      this.logger.info('[dry-run] Review comment analysis results:');
      for (const action of actions) {
        this.logger.info(`  comment #${action.commentId}: [${action.action}] ${action.reason}`);
      }
    }

    return actions;
  }

  private buildThreads(comments: ReviewComment[]): CommentThread[] {
    const rootComments = comments.filter((c) => c.inReplyToId === null);
    const replyMap = new Map<number, ReviewComment[]>();

    for (const comment of comments) {
      if (comment.inReplyToId !== null) {
        const replies = replyMap.get(comment.inReplyToId) ?? [];
        replies.push(comment);
        replyMap.set(comment.inReplyToId, replies);
      }
    }

    return rootComments.map((root) => ({
      root,
      replies: replyMap.get(root.id) ?? [],
    }));
  }

  private formatThreads(threads: CommentThread[]): string {
    return threads
      .map((thread) => {
        const location =
          thread.root.path + (thread.root.line !== null ? `:${thread.root.line}` : '');
        const lines: string[] = [
          `### Comment ID: ${thread.root.id}`,
          `- File: ${location}`,
          `- Author: ${thread.root.author}`,
          `- Body: ${thread.root.body}`,
        ];
        if (thread.replies.length > 0) {
          lines.push('- Replies:');
          for (const reply of thread.replies) {
            lines.push(`  - [${reply.author}] ${reply.body}`);
          }
        }
        return lines.join('\n');
      })
      .join('\n\n');
  }

  private parseActions(response: string): ReviewCommentAction[] {
    const jsonMatch =
      response.match(/```json\s*([\s\S]*?)```/) ??
      response.match(/```\s*(\{[\s\S]*?"actions"[\s\S]*?\})\s*```/);
    const jsonStr = jsonMatch ? jsonMatch[1].trim() : response.trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      const jsonBlockMatch = response.match(/\{[\s\S]*"actions"[\s\S]*\}/);
      if (!jsonBlockMatch) {
        throw new WorkflowError(
          `AI response does not contain valid JSON actions. Response: ${response.slice(0, 500)}`,
          'analyze-review-comments',
        );
      }
      try {
        parsed = JSON.parse(jsonBlockMatch[0]);
      } catch {
        throw new WorkflowError(
          `Failed to parse AI actions JSON. Response: ${response.slice(0, 500)}`,
          'analyze-review-comments',
        );
      }
    }

    if (!this.isValidActionsResponse(parsed)) {
      throw new WorkflowError(
        `AI actions response has invalid structure. Expected { actions: ReviewCommentAction[] }. Got: ${JSON.stringify(parsed).slice(0, 500)}`,
        'analyze-review-comments',
      );
    }

    return parsed.actions;
  }

  private isValidActionsResponse(value: unknown): value is { actions: ReviewCommentAction[] } {
    if (typeof value !== 'object' || value === null) return false;
    const obj = value as Record<string, unknown>;
    if (!Array.isArray(obj['actions'])) return false;
    const validActions = new Set(['fix+reply', 'reply', 'skip', 'unable']);
    return obj['actions'].every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as Record<string, unknown>)['commentId'] === 'number' &&
        typeof (item as Record<string, unknown>)['action'] === 'string' &&
        validActions.has((item as Record<string, unknown>)['action'] as string) &&
        typeof (item as Record<string, unknown>)['reason'] === 'string',
    );
  }
}
