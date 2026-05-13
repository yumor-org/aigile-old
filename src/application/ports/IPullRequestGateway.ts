import type { PullRequest } from '../../domain/entities/PullRequest.js';
import type { ReviewComment } from '../../domain/entities/ReviewComment.js';

export interface CIWorkflowResult {
  passed: boolean;
  conclusion: string;
}

export interface PrComment {
  id: number;
  body: string;
  author: string;
}

export interface IPullRequestGateway {
  getPullRequest(prNumber: number): Promise<PullRequest>;
  create(params: {
    title: string;
    body: string;
    base: string;
    head: string;
    reviewers?: string[];
  }): Promise<PullRequest>;
  merge(prNumber: number): Promise<void>;
  addComment(prNumber: number, body: string): Promise<{ id: number }>;
  deleteComment(commentId: number): Promise<void>;
  getComments(prNumber: number): Promise<PrComment[]>;
  getReviewComments(prNumber: number): Promise<ReviewComment[]>;
  replyToReviewComment(prNumber: number, commentId: number, body: string): Promise<void>;
  waitForCIWorkflow(params: {
    prNumber: number;
    workflowName: string;
    timeoutMs?: number;
    pollIntervalMs?: number;
  }): Promise<CIWorkflowResult>;
}
