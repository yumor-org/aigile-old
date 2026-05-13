import type { CommentAction } from './ReviewCommentAction.js';

export interface ExecutionResult {
  commentId: number;
  action: CommentAction;
  reason: string;
  commentPreview: string;
  commitSha?: string;
}
