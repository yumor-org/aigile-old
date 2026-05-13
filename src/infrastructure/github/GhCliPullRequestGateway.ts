import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import type {
  IPullRequestGateway,
  CIWorkflowResult,
  PrComment,
} from '../../application/ports/IPullRequestGateway.js';
import type { PullRequest } from '../../domain/entities/PullRequest.js';
import type { ReviewComment } from '../../domain/entities/ReviewComment.js';
import { BranchName } from '../../domain/value-objects/BranchName.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { bashExec } from '../shell/BashRunner.js';

const DEFAULT_CI_TIMEOUT_MS = 1_800_000; // 30 minutes
const DEFAULT_CI_POLL_INTERVAL_MS = 30_000; // 30 seconds

interface GhRunEntry {
  databaseId: number;
  status: string;
  conclusion: string;
  headSha: string;
}

interface GhReviewComment {
  id: number;
  body: string;
  user: { login: string };
  path: string;
  line: number | null;
  original_line: number | null;
  in_reply_to_id: number | null;
}

interface GhIssueComment {
  id: number;
  body: string;
  user: { login: string };
}

export function mapReviewComment(c: GhReviewComment): ReviewComment {
  return {
    id: c.id,
    body: c.body,
    author: c.user.login,
    path: c.path,
    line: c.line ?? c.original_line ?? null,
    inReplyToId: c.in_reply_to_id ?? null,
  };
}

export function mapIssueComment(c: GhIssueComment): PrComment {
  return {
    id: c.id,
    body: c.body,
    author: c.user.login,
  };
}

export class GhCliPullRequestGateway implements IPullRequestGateway {
  async getPullRequest(prNumber: number): Promise<PullRequest> {
    try {
      const { stdout } = await bashExec('gh', [
        'pr',
        'view',
        String(prNumber),
        '--json',
        'number,url,title,headRefName',
      ]);
      const raw = JSON.parse(stdout.trim()) as {
        number: number;
        url: string;
        title: string;
        headRefName: string;
      };
      return {
        number: raw.number,
        url: raw.url,
        title: raw.title,
        branch: BranchName.create(raw.headRefName),
      };
    } catch (error) {
      throw new WorkflowError(
        `Failed to get PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'get-pull-request',
      );
    }
  }

  async create(params: {
    title: string;
    body: string;
    base: string;
    head: string;
    reviewers?: string[];
  }): Promise<PullRequest> {
    const bodyFile = join(tmpdir(), `aigile-pr-body-${randomBytes(8).toString('hex')}.md`);
    writeFileSync(bodyFile, params.body, 'utf-8');
    try {
      const args = [
        'pr',
        'create',
        '--title',
        params.title,
        '--body-file',
        bodyFile,
        '--base',
        params.base,
        '--head',
        params.head,
      ];
      for (const reviewer of params.reviewers ?? []) {
        args.push('--reviewer', reviewer);
      }
      const { stdout } = await bashExec('gh', args);
      // gh pr create outputs the PR URL on success
      const url = stdout.trim();
      const numberMatch = url.match(/\/pull\/(\d+)$/);
      const number = numberMatch ? parseInt(numberMatch[1], 10) : 0;
      return {
        number,
        url,
        title: params.title,
        branch: BranchName.create(params.head),
      };
    } catch (error) {
      throw new WorkflowError(
        `Failed to create PR: ${error instanceof Error ? error.message : String(error)}`,
        'create-pr',
      );
    } finally {
      try {
        unlinkSync(bodyFile);
      } catch {
        /* ignore */
      }
    }
  }

  async merge(prNumber: number): Promise<void> {
    try {
      await bashExec('gh', ['pr', 'merge', String(prNumber), '--squash']);
    } catch (error) {
      throw new WorkflowError(
        `Failed to merge PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'merge-pr',
      );
    }
  }

  async addComment(prNumber: number, body: string): Promise<{ id: number }> {
    const bodyFile = join(tmpdir(), `aigile-pr-comment-${randomBytes(8).toString('hex')}.md`);
    writeFileSync(bodyFile, body, 'utf-8');
    try {
      const { stdout } = await bashExec('gh', [
        'api',
        '--method=POST',
        `repos/{owner}/{repo}/issues/${prNumber}/comments`,
        `--field=body=@${bodyFile}`,
      ]);
      const parsed = JSON.parse(stdout.trim()) as { id: number };
      return { id: parsed.id };
    } catch (error) {
      throw new WorkflowError(
        `Failed to add comment to PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'add-pr-comment',
      );
    } finally {
      try {
        unlinkSync(bodyFile);
      } catch {
        /* ignore */
      }
    }
  }

  async deleteComment(commentId: number): Promise<void> {
    try {
      await bashExec('gh', [
        'api',
        `--method=DELETE`,
        `repos/{owner}/{repo}/issues/comments/${commentId}`,
      ]);
    } catch (error) {
      throw new WorkflowError(
        `Failed to delete comment #${commentId}: ${error instanceof Error ? error.message : String(error)}`,
        'delete-pr-comment',
      );
    }
  }

  async getComments(prNumber: number): Promise<PrComment[]> {
    try {
      const { stdout } = await bashExec('gh', [
        'api',
        `repos/{owner}/{repo}/issues/${prNumber}/comments?per_page=100`,
      ]);
      const raw = JSON.parse(stdout) as GhIssueComment[];
      return raw.map(mapIssueComment);
    } catch (error) {
      throw new WorkflowError(
        `Failed to get comments for PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'get-pr-comments',
      );
    }
  }

  async getReviewComments(prNumber: number): Promise<ReviewComment[]> {
    try {
      const { stdout } = await bashExec('gh', [
        'api',
        `repos/{owner}/{repo}/pulls/${prNumber}/comments?per_page=100`,
      ]);
      const raw = JSON.parse(stdout) as GhReviewComment[];
      return raw.map(mapReviewComment);
    } catch (error) {
      throw new WorkflowError(
        `Failed to get review comments for PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'get-review-comments',
      );
    }
  }

  async replyToReviewComment(prNumber: number, commentId: number, body: string): Promise<void> {
    const bodyFile = join(tmpdir(), `aigile-review-reply-${randomBytes(8).toString('hex')}.md`);
    writeFileSync(bodyFile, body, 'utf-8');
    try {
      await bashExec('gh', [
        'api',
        `--method=POST`,
        `repos/{owner}/{repo}/pulls/${prNumber}/comments/${commentId}/replies`,
        `--field=body=@${bodyFile}`,
      ]);
    } catch (error) {
      throw new WorkflowError(
        `Failed to reply to review comment #${commentId} on PR #${prNumber}: ${error instanceof Error ? error.message : String(error)}`,
        'reply-to-review-comment',
      );
    } finally {
      try {
        unlinkSync(bodyFile);
      } catch {
        /* ignore */
      }
    }
  }

  async waitForCIWorkflow(params: {
    prNumber: number;
    workflowName: string;
    timeoutMs?: number;
    pollIntervalMs?: number;
  }): Promise<CIWorkflowResult> {
    const {
      prNumber,
      workflowName,
      timeoutMs = DEFAULT_CI_TIMEOUT_MS,
      pollIntervalMs = DEFAULT_CI_POLL_INTERVAL_MS,
    } = params;

    let prJson: string;
    try {
      ({ stdout: prJson } = await bashExec('gh', [
        'pr',
        'view',
        String(prNumber),
        '--json',
        'headRefName,headRefOid',
      ]));
    } catch (error) {
      throw new WorkflowError(
        `Failed to fetch PR #${prNumber} info: ${error instanceof Error ? error.message : String(error)}`,
        'wait-for-ci',
      );
    }
    const { headRefName, headRefOid } = JSON.parse(prJson) as {
      headRefName: string;
      headRefOid: string;
    };

    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      let runsJson: string;
      try {
        ({ stdout: runsJson } = await bashExec('gh', [
          'run',
          'list',
          '--workflow',
          workflowName,
          '--branch',
          headRefName,
          '--limit',
          '10',
          '--json',
          'databaseId,status,conclusion,headSha',
        ]));
      } catch (error) {
        throw new WorkflowError(
          `Failed to list CI runs for workflow "${workflowName}": ${error instanceof Error ? error.message : String(error)}`,
          'wait-for-ci',
        );
      }

      const runs = JSON.parse(runsJson) as GhRunEntry[];
      const matchingRun = runs.find((r) => r.headSha === headRefOid);

      if (matchingRun?.status === 'completed') {
        return {
          passed: matchingRun.conclusion === 'success',
          conclusion: matchingRun.conclusion,
        };
      }

      await new Promise<void>((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    return { passed: false, conclusion: 'timed_out' };
  }
}
