import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  CheckDuplicateProcessingUseCase,
  PROCESSING_MARKER,
} from '../../../src/application/usecases/CheckDuplicateProcessingUseCase.js';

function makeGateway(comments: { id: number; body: string; author: string }[] = []) {
  return {
    getComments: mock.fn(async () => comments),
    addComment: mock.fn(async () => ({ id: 55 })),
    deleteComment: mock.fn(async () => {}),
    getReviewComments: mock.fn(async () => []),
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

describe('CheckDuplicateProcessingUseCase', () => {
  describe('check', () => {
    it('returns alreadyProcessing=false when no marker comment exists', async () => {
      const gateway = makeGateway([{ id: 1, body: 'some unrelated comment', author: 'alice' }]);
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      const result = await useCase.check(10);

      assert.equal(result.alreadyProcessing, false);
    });

    it('returns alreadyProcessing=true when marker comment exists', async () => {
      const gateway = makeGateway([
        { id: 1, body: 'some unrelated comment', author: 'alice' },
        { id: 2, body: PROCESSING_MARKER, author: 'bot' },
      ]);
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      const result = await useCase.check(10);

      assert.equal(result.alreadyProcessing, true);
    });

    it('returns alreadyProcessing=true when marker is embedded in a longer comment', async () => {
      const gateway = makeGateway([
        { id: 1, body: `preamble\n${PROCESSING_MARKER}\nmore text`, author: 'bot' },
      ]);
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      const result = await useCase.check(5);

      assert.equal(result.alreadyProcessing, true);
    });

    it('returns alreadyProcessing=false when comment list is empty', async () => {
      const gateway = makeGateway([]);
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      const result = await useCase.check(99);

      assert.equal(result.alreadyProcessing, false);
    });
  });

  describe('markProcessing', () => {
    it('posts the processing marker and returns the comment ID', async () => {
      const gateway = makeGateway();
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      const id = await useCase.markProcessing(10);

      assert.equal(id, 55);
      assert.equal(gateway.addComment.mock.callCount(), 1);
      const [prNum, body] = gateway.addComment.mock.calls[0].arguments as unknown as [
        number,
        string,
      ];
      assert.equal(prNum, 10);
      assert.equal(body, PROCESSING_MARKER);
    });
  });

  describe('markDone', () => {
    it('deletes the marker comment by its ID', async () => {
      const gateway = makeGateway();
      const useCase = new CheckDuplicateProcessingUseCase(gateway as never, silentLogger);

      await useCase.markDone(10, 55);

      assert.equal(gateway.deleteComment.mock.callCount(), 1);
      const [commentId] = gateway.deleteComment.mock.calls[0].arguments as unknown as [number];
      assert.equal(commentId, 55);
    });
  });
});
