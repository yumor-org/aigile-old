import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ReviewResponseOrchestrator } from '../../../src/application/ReviewResponseOrchestrator.js';
import { BranchName } from '../../../src/domain/value-objects/BranchName.js';
import { WorkflowError } from '../../../src/domain/errors/WorkflowError.js';
import type { ReviewComment } from '../../../src/domain/entities/ReviewComment.js';
import type { ReviewCommentAction } from '../../../src/domain/entities/ReviewCommentAction.js';
import type { ExecutionResult } from '../../../src/domain/entities/ExecutionResult.js';
import type { PullRequest } from '../../../src/domain/entities/PullRequest.js';

const mockPR: PullRequest = {
  number: 42,
  url: 'https://github.com/test/repo/pull/42',
  title: 'feat: test',
  branch: BranchName.create('task/42-feature'),
};

const mockComments: ReviewComment[] = [
  { id: 1, body: 'Fix this', author: 'alice', path: 'src/foo.ts', line: 10, inReplyToId: null },
];

const mockActions: ReviewCommentAction[] = [
  { commentId: 1, action: 'fix+reply', reason: '修正が必要' },
];

const mockResults: ExecutionResult[] = [
  {
    commentId: 1,
    action: 'fix+reply',
    reason: '修正が必要',
    commentPreview: 'Fix this',
    commitSha: 'abc1234',
  },
];

function makeDeps(overrides: Record<string, object> = {}) {
  const collectReviewComments = {
    execute: mock.fn(async () => mockComments),
    ...overrides['collectReviewComments'],
  };
  const checkDuplicateProcessing = {
    check: mock.fn(async () => ({ alreadyProcessing: false })),
    markProcessing: mock.fn(async () => 99),
    markDone: mock.fn(async () => {}),
    ...overrides['checkDuplicateProcessing'],
  };
  const analyzeReviewComments = {
    execute: mock.fn(async () => mockActions),
    ...overrides['analyzeReviewComments'],
  };
  const executeReviewResponse = {
    execute: mock.fn(async () => mockResults),
    ...overrides['executeReviewResponse'],
  };
  const reportReviewResponse = {
    execute: mock.fn(async () => {}),
    ...overrides['reportReviewResponse'],
  };
  const prGateway = {
    getPullRequest: mock.fn(async () => mockPR),
    addComment: mock.fn(async () => ({ id: 1 })),
    deleteComment: mock.fn(async () => {}),
    ...overrides['prGateway'],
  };
  const gitGateway = {
    checkoutAndPullBranch: mock.fn(async () => {}),
    diffAgainstBase: mock.fn(async () => 'diff content'),
    ...overrides['gitGateway'],
  };
  const logger = {
    step: mock.fn(),
    info: mock.fn(),
    error: mock.fn(),
  };

  return {
    collectReviewComments,
    checkDuplicateProcessing,
    analyzeReviewComments,
    executeReviewResponse,
    reportReviewResponse,
    prGateway,
    gitGateway,
    logger,
  };
}

describe('ReviewResponseOrchestrator', () => {
  it('executes all phases in order', async () => {
    const callOrder: string[] = [];
    const deps = makeDeps();

    deps.collectReviewComments.execute = mock.fn(async () => {
      callOrder.push('collect');
      return mockComments;
    });
    deps.checkDuplicateProcessing.check = mock.fn(async () => {
      callOrder.push('check');
      return { alreadyProcessing: false };
    });
    deps.checkDuplicateProcessing.markProcessing = mock.fn(async () => {
      callOrder.push('markProcessing');
      return 99;
    });
    deps.analyzeReviewComments.execute = mock.fn(async () => {
      callOrder.push('analyze');
      return mockActions;
    });
    deps.executeReviewResponse.execute = mock.fn(async () => {
      callOrder.push('execute');
      return mockResults;
    });
    deps.reportReviewResponse.execute = mock.fn(async () => {
      callOrder.push('report');
    });

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await orchestrator.execute(42);

    assert.deepEqual(callOrder, [
      'collect',
      'check',
      'markProcessing',
      'analyze',
      'execute',
      'report',
    ]);
  });

  it('skips processing when duplicate marker exists', async () => {
    const deps = makeDeps();
    deps.checkDuplicateProcessing.check = mock.fn(async () => ({ alreadyProcessing: true }));

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await orchestrator.execute(42);

    // Branch checkout is skipped when already processing
    assert.equal(deps.gitGateway.checkoutAndPullBranch.mock.callCount(), 0);
    assert.equal(deps.analyzeReviewComments.execute.mock.callCount(), 0);
    assert.equal(deps.executeReviewResponse.execute.mock.callCount(), 0);
    assert.equal(deps.reportReviewResponse.execute.mock.callCount(), 0);
  });

  it('logs dry-run actions and skips execute and report phases', async () => {
    const deps = makeDeps();

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await orchestrator.execute(42, { dryRun: true });

    assert.equal(deps.checkDuplicateProcessing.markProcessing.mock.callCount(), 0);
    assert.equal(deps.executeReviewResponse.execute.mock.callCount(), 0);
    assert.equal(deps.reportReviewResponse.execute.mock.callCount(), 0);

    const loggedMessages = deps.logger.info.mock.calls.map((call: { arguments: unknown[] }) =>
      String(call.arguments[0]),
    );
    assert.ok(loggedMessages.some((msg) => msg.includes('dry-run')));
  });

  it('posts timeout comment and cleans up marker on AI timeout', async () => {
    const deps = makeDeps();
    deps.analyzeReviewComments.execute = mock.fn(async () => {
      throw new WorkflowError('AI timed out', 'analyze-review-comments', true);
    });

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await assert.rejects(() => orchestrator.execute(42), WorkflowError);

    // Posts timeout PR comment
    assert.equal(deps.prGateway.addComment.mock.callCount(), 1);
    const commentBody = (
      deps.prGateway.addComment.mock.calls[0].arguments as unknown[]
    )[1] as string;
    assert.ok(commentBody.includes('タイムアウト'));

    // Deletes processing marker
    assert.equal(deps.checkDuplicateProcessing.markDone.mock.callCount(), 1);
  });

  it('cleans up processing marker on non-timeout error', async () => {
    const deps = makeDeps();
    deps.executeReviewResponse.execute = mock.fn(async () => {
      throw new Error('API error');
    });

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await assert.rejects(() => orchestrator.execute(42), Error);

    // Should clean up marker but NOT post a timeout comment
    assert.equal(deps.prGateway.addComment.mock.callCount(), 0);
    assert.equal(deps.checkDuplicateProcessing.markDone.mock.callCount(), 1);
  });

  it('does not post timeout comment in dry-run mode', async () => {
    const deps = makeDeps();
    deps.analyzeReviewComments.execute = mock.fn(async () => {
      throw new WorkflowError('AI timed out', 'analyze-review-comments', true);
    });

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await assert.rejects(() => orchestrator.execute(42, { dryRun: true }), WorkflowError);

    // Must NOT post any PR comment in dry-run mode
    assert.equal(deps.prGateway.addComment.mock.callCount(), 0);
    // No marker was created in dry-run, so markDone is not called either
    assert.equal(deps.checkDuplicateProcessing.markDone.mock.callCount(), 0);
  });

  it('checkouts the PR branch after collecting comments', async () => {
    const deps = makeDeps();

    const orchestrator = new ReviewResponseOrchestrator(
      deps.collectReviewComments as never,
      deps.checkDuplicateProcessing as never,
      deps.analyzeReviewComments as never,
      deps.executeReviewResponse as never,
      deps.reportReviewResponse as never,
      deps.prGateway as never,
      deps.gitGateway as never,
      deps.logger,
      { baseBranch: 'develop' },
    );

    await orchestrator.execute(42);

    assert.equal(deps.gitGateway.checkoutAndPullBranch.mock.callCount(), 1);
    const checkoutArgs = deps.gitGateway.checkoutAndPullBranch.mock.calls[0].arguments as unknown[];
    assert.equal(checkoutArgs[0], mockPR.branch.value);
  });
});
