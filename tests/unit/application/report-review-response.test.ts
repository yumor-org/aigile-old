import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ReportReviewResponseUseCase } from '../../../src/application/usecases/ReportReviewResponseUseCase.js';
import type { ExecutionResult } from '../../../src/domain/entities/ExecutionResult.js';

function makeResult(overrides: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    commentId: 1,
    action: 'fix+reply',
    reason: 'バグを修正しました',
    commentPreview: 'Please fix this.',
    commitSha: 'abc1234',
    ...overrides,
  };
}

const silentLogger = {
  step: mock.fn(),
  info: mock.fn(),
  error: mock.fn(),
};

describe('ReportReviewResponseUseCase', () => {
  it('posts summary comment and deletes processing marker', async () => {
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 99 })),
      deleteComment: mock.fn(async () => {}),
    };

    const useCase = new ReportReviewResponseUseCase(prGateway as never, silentLogger);

    const results = [
      makeResult({ commentId: 1, action: 'fix+reply', commitSha: 'abc1234' }),
      makeResult({ commentId: 2, action: 'reply', commitSha: undefined }),
      makeResult({ commentId: 3, action: 'skip', commitSha: undefined }),
      makeResult({ commentId: 4, action: 'unable', reason: 'スコープ外', commitSha: undefined }),
    ];

    await useCase.execute(42, results, 100);

    assert.equal(prGateway.addComment.mock.callCount(), 1);
    assert.equal(prGateway.deleteComment.mock.callCount(), 1);

    const addArgs = prGateway.addComment.mock.calls[0].arguments as unknown[];
    assert.equal(addArgs[0], 42);
    const body = addArgs[1] as string;

    // Contains done marker
    assert.ok(body.includes('<!-- aigile:review-response:done -->'));
    // Contains table headers
    assert.ok(body.includes('## AI レビューコメント対応結果'));
    assert.ok(body.includes('| # | コメント | アクション | 備考 |'));
    // Contains action labels
    assert.ok(body.includes('コード修正＋返信'));
    assert.ok(body.includes('コメント返信'));
    assert.ok(body.includes('スキップ'));
    assert.ok(body.includes('対応不可'));
    // Contains summary line
    assert.ok(body.includes('合計: 4 件処理'));
    assert.ok(body.includes('修正: 1 件'));
    assert.ok(body.includes('返信: 1 件'));
    assert.ok(body.includes('スキップ: 1 件'));
    assert.ok(body.includes('対応不可: 1 件'));

    // Deletes the processing marker
    const deleteArgs = prGateway.deleteComment.mock.calls[0].arguments as unknown[];
    assert.equal(deleteArgs[0], 100);
  });

  it('includes commit SHA for fix+reply rows', async () => {
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 1 })),
      deleteComment: mock.fn(async () => {}),
    };

    const useCase = new ReportReviewResponseUseCase(prGateway as never, silentLogger);
    const results = [makeResult({ commitSha: 'deadbeef1234' })];

    await useCase.execute(42, results, 5);

    const body = (prGateway.addComment.mock.calls[0].arguments as unknown[])[1] as string;
    // Shows first 7 chars of SHA
    assert.ok(body.includes('deadbee'));
  });

  it('handles empty results gracefully', async () => {
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 1 })),
      deleteComment: mock.fn(async () => {}),
    };

    const useCase = new ReportReviewResponseUseCase(prGateway as never, silentLogger);

    await useCase.execute(42, [], 5);

    const body = (prGateway.addComment.mock.calls[0].arguments as unknown[])[1] as string;
    assert.ok(body.includes('合計: 0 件処理'));
  });

  it('truncates long reason in unable note', async () => {
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 1 })),
      deleteComment: mock.fn(async () => {}),
    };

    const useCase = new ReportReviewResponseUseCase(prGateway as never, silentLogger);
    const longReason = 'A'.repeat(100);
    const results = [makeResult({ action: 'unable', reason: longReason, commitSha: undefined })];

    await useCase.execute(42, results, 5);

    const body = (prGateway.addComment.mock.calls[0].arguments as unknown[])[1] as string;
    // Note should be truncated
    assert.ok(body.includes('…'));
  });
});
