export type CommentAction = 'fix+reply' | 'reply' | 'skip' | 'unable';

export interface ReviewCommentAction {
  commentId: number;
  action: CommentAction;
  reason: string;
}
