import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { CollectReviewCommentsUseCase } from '../../../src/application/usecases/CollectReviewCommentsUseCase.js';

const BOT_ACCOUNT = 'monza-ai-workflow[bot]';

function makeReviewComment(author: string, id = 1) {
  return { id, body: 'comment', author, path: 'src/foo.ts', line: 1, inReplyToId: null };
}

function makeGateway(comments: ReturnType<typeof makeReviewComment>[]) {
  return {
    getReviewComments: mock.fn(async () => comments),
    getComments: mock.fn(async () => []),
    addComment: mock.fn(async () => ({ id: 99 })),
    deleteComment: mock.fn(async () => {}),
    create: mock.fn(async () => ({ number: 1, url: '', title: '', branch: {} })),
    merge: mock.fn(async () => {}),
    replyToReviewComment: mock.fn(async () => {}),
    waitForCIWorkflow: mock.fn(async () => ({ passed: true, conclusion: 'success' })),
  };
}

const silentLogger = {
  step: mock.fn(),
  info: mock.fn(),
  error: mock.fn(),
};

describe('CollectReviewCommentsUseCase', () => {
  it('returns all comments when no bot account is configured', async () => {
    const comments = [makeReviewComment('alice', 1), makeReviewComment('bob', 2)];
    const gateway = makeGateway(comments);
    const useCase = new CollectReviewCommentsUseCase(gateway as never, silentLogger, undefined);

    const result = await useCase.execute(42);

    assert.equal(result.length, 2);
    assert.equal(gateway.getReviewComments.mock.callCount(), 1);
  });

  it('excludes comments posted by the bot account', async () => {
    const comments = [
      makeReviewComment('alice', 1),
      makeReviewComment(BOT_ACCOUNT, 2),
      makeReviewComment('bob', 3),
    ];
    const gateway = makeGateway(comments);
    const useCase = new CollectReviewCommentsUseCase(gateway as never, silentLogger, BOT_ACCOUNT);

    const result = await useCase.execute(42);

    assert.equal(result.length, 2);
    assert.ok(result.every((c) => c.author !== BOT_ACCOUNT));
  });

  it('returns empty array when all comments are from the bot', async () => {
    const comments = [makeReviewComment(BOT_ACCOUNT, 1), makeReviewComment(BOT_ACCOUNT, 2)];
    const gateway = makeGateway(comments);
    const useCase = new CollectReviewCommentsUseCase(gateway as never, silentLogger, BOT_ACCOUNT);

    const result = await useCase.execute(7);

    assert.equal(result.length, 0);
  });

  it('returns empty array when there are no comments', async () => {
    const gateway = makeGateway([]);
    const useCase = new CollectReviewCommentsUseCase(gateway as never, silentLogger, BOT_ACCOUNT);

    const result = await useCase.execute(1);

    assert.equal(result.length, 0);
  });
});
