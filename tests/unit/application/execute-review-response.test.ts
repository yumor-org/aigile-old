import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ExecuteReviewResponseUseCase } from '../../../src/application/usecases/ExecuteReviewResponseUseCase.js';
import type { ReviewComment } from '../../../src/domain/entities/ReviewComment.js';
import type { ReviewCommentAction } from '../../../src/domain/entities/ReviewCommentAction.js';

function makeComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 1,
    body: 'Please fix this.',
    author: 'alice',
    path: 'src/foo.ts',
    line: 10,
    inReplyToId: null,
    ...overrides,
  };
}

function makeAction(overrides: Partial<ReviewCommentAction> = {}): ReviewCommentAction {
  return {
    commentId: 1,
    action: 'fix+reply',
    reason: 'バグを修正してください',
    ...overrides,
  };
}

const silentLogger = {
  step: mock.fn(),
  info: mock.fn(),
  error: mock.fn(),
};

describe('ExecuteReviewResponseUseCase', () => {
  it('returns empty results when there are no actions', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions: [],
      reviewComments: [],
    });

    assert.equal(results.length, 0);
    assert.equal(aiService.invoke.mock.callCount(), 0);
  });

  it('invokes AI and commits for fix+reply actions', async () => {
    const gitGateway = {
      hasChanges: mock.fn(async () => true),
      commitAll: mock.fn(async () => 'abc1234'),
      pushBranch: mock.fn(async () => {}),
    };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'fix prompt') };
    const logger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      logger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 1, action: 'fix+reply', reason: '修正が必要' })];
    const comments = [makeComment({ id: 1 })];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.equal(results.length, 1);
    assert.equal(results[0].action, 'fix+reply');
    assert.equal(results[0].commitSha, 'abc1234');
    assert.equal(aiService.invoke.mock.callCount(), 1);
    assert.equal(gitGateway.commitAll.mock.callCount(), 1);
    assert.equal(gitGateway.pushBranch.mock.callCount(), 1);
    assert.equal(prGateway.replyToReviewComment.mock.callCount(), 1);

    const replyArgs = prGateway.replyToReviewComment.mock.calls[0].arguments as unknown[];
    assert.equal(replyArgs[0], 42);
    assert.equal(replyArgs[1], 1);
    assert.ok((replyArgs[2] as string).includes('✅'));
    assert.ok((replyArgs[2] as string).includes('abc1234'.slice(0, 7)));
  });

  it('posts reply for reply action without invoking AI for code changes', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 2, action: 'reply', reason: '説明します' })];
    const comments = [makeComment({ id: 2, body: 'Why this approach?' })];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.equal(results.length, 1);
    assert.equal(results[0].action, 'reply');
    assert.equal(results[0].commitSha, undefined);
    assert.equal(aiService.invoke.mock.callCount(), 0);
    assert.equal(prGateway.replyToReviewComment.mock.callCount(), 1);

    const replyArgs = prGateway.replyToReviewComment.mock.calls[0].arguments as unknown[];
    assert.equal(replyArgs[2], '説明します');
  });

  it('posts unable reply for unable action', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 3, action: 'unable', reason: 'スコープ外です' })];
    const comments = [makeComment({ id: 3 })];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.equal(results[0].action, 'unable');
    assert.equal(prGateway.replyToReviewComment.mock.callCount(), 1);

    const replyArgs = prGateway.replyToReviewComment.mock.calls[0].arguments as unknown[];
    assert.ok((replyArgs[2] as string).includes('⚠️'));
    assert.ok((replyArgs[2] as string).includes('スコープ外'));
  });

  it('skips reply for skip action', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 4, action: 'skip', reason: 'AI向けではない' })];
    const comments = [makeComment({ id: 4, body: 'LGTM' })];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.equal(results[0].action, 'skip');
    assert.equal(prGateway.replyToReviewComment.mock.callCount(), 0);
    assert.equal(aiService.invoke.mock.callCount(), 0);
  });

  it('groups all fix+reply actions into one commit', async () => {
    const gitGateway = {
      hasChanges: mock.fn(async () => true),
      commitAll: mock.fn(async () => 'deadbeef'),
      pushBranch: mock.fn(async () => {}),
    };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const actions = [
      makeAction({ commentId: 1, action: 'fix+reply', reason: '修正1' }),
      makeAction({ commentId: 2, action: 'fix+reply', reason: '修正2' }),
    ];
    const comments = [
      makeComment({ id: 1 }),
      makeComment({ id: 2, body: 'Another fix needed', path: 'src/bar.ts' }),
    ];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.equal(results.length, 2);
    // AI invoked once for all fixes
    assert.equal(aiService.invoke.mock.callCount(), 1);
    // Only one commit
    assert.equal(gitGateway.commitAll.mock.callCount(), 1);
    // Both results share the same commitSha
    assert.equal(results[0].commitSha, 'deadbeef');
    assert.equal(results[1].commitSha, 'deadbeef');
  });

  it('logs dry-run output and skips commits and replies', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };
    const logger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      logger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 1, action: 'fix+reply', reason: '修正が必要' })];
    const comments = [makeComment({ id: 1 })];

    await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
      dryRun: true,
    });

    assert.equal(aiService.invoke.mock.callCount(), 0);
    assert.equal(prGateway.replyToReviewComment.mock.callCount(), 0);

    const loggedMessages = logger.info.mock.calls.map((call: { arguments: unknown[] }) =>
      String(call.arguments[0]),
    );
    assert.ok(loggedMessages.some((msg) => msg.includes('dry-run')));
  });

  it('sets commentPreview from comment body', async () => {
    const gitGateway = { hasChanges: mock.fn(async () => false) };
    const aiService = { invoke: mock.fn(async () => '') };
    const prGateway = { replyToReviewComment: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new ExecuteReviewResponseUseCase(
      gitGateway as never,
      aiService as never,
      prGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const actions = [makeAction({ commentId: 5, action: 'skip', reason: 'skip' })];
    const longBody = 'A'.repeat(100);
    const comments = [makeComment({ id: 5, body: longBody })];

    const results = await useCase.execute({
      prNumber: 42,
      prBranch: 'task/42-feature',
      actions,
      reviewComments: comments,
    });

    assert.ok(results[0].commentPreview.length <= 81); // 80 chars + ellipsis
    assert.ok(results[0].commentPreview.endsWith('…'));
  });
});
