import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { AutoMergePullRequestUseCase } from '../../../src/application/usecases/AutoMergePullRequestUseCase.js';
import { BranchName } from '../../../src/domain/value-objects/BranchName.js';
import type { PullRequest } from '../../../src/domain/entities/PullRequest.js';
import type { ReviewResult } from '../../../src/domain/entities/ReviewResult.js';
import type {
  MergeGate,
  MergeGateContext,
  GateResult,
} from '../../../src/application/ports/IMergeGate.js';

const mockPR: PullRequest = {
  number: 10,
  url: 'https://github.com/test/repo/pull/10',
  title: 'feat(#1): Test task',
  branch: BranchName.create('task/1-test-task'),
};

const approvedReview: ReviewResult = { approved: true, summary: 'LGTM' };
const rejectedReview: ReviewResult = { approved: false, summary: 'Needs fixes' };

function makePRGateway() {
  return {
    create: mock.fn(),
    merge: mock.fn(async () => {}),
    addComment: mock.fn(async () => ({ id: 0 })),
    deleteComment: mock.fn(async () => {}),
    getComments: mock.fn(async () => []),
    getReviewComments: mock.fn(async () => []),
    replyToReviewComment: mock.fn(async () => {}),
    waitForCIWorkflow: mock.fn(async () => ({ passed: true, conclusion: 'success' })),
  };
}

function makeLogger() {
  return { step: mock.fn(), info: mock.fn(), error: mock.fn() };
}

function makeGate(name: string, result: GateResult): MergeGate {
  return {
    name,
    evaluate: mock.fn(async () => result) as unknown as MergeGate['evaluate'],
  };
}

function getEvaluateMock(gate: MergeGate) {
  return gate.evaluate as unknown as { mock: { callCount(): number; calls: unknown[] } };
}

describe('AutoMergePullRequestUseCase', () => {
  describe('logWorklogStatus', () => {
    it('returns false and logs disabled when auto-merge is disabled', () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {
        autoMerge: { enabled: false },
      });

      const result = useCase.logWorklogStatus();

      assert.equal(result, false);
      assert.equal(logger.info.mock.callCount(), 1);
      const infoCall = logger.info.mock.calls[0] as unknown as { arguments: string[] };
      assert.match(infoCall.arguments[0], /disabled/i);
    });

    it('returns false and logs disabled when autoMerge config is absent', () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {});

      const result = useCase.logWorklogStatus();

      assert.equal(result, false);
    });

    it('returns true and logs enabled when auto-merge is enabled', () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {
        autoMerge: { enabled: true },
      });

      const result = useCase.logWorklogStatus();

      assert.equal(result, true);
      assert.equal(logger.info.mock.callCount(), 1);
      const infoCall = logger.info.mock.calls[0] as unknown as { arguments: string[] };
      assert.match(infoCall.arguments[0], /enabled/i);
    });
  });

  describe('execute', () => {
    it('skips merge when auto-merge is disabled', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {
        autoMerge: { enabled: false },
      });

      await useCase.execute(mockPR, approvedReview);

      assert.equal(prGateway.merge.mock.callCount(), 0);
      assert.equal(prGateway.addComment.mock.callCount(), 0);
    });

    it('skips merge when autoMerge config is absent', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {});

      await useCase.execute(mockPR, approvedReview);

      assert.equal(prGateway.merge.mock.callCount(), 0);
      assert.equal(prGateway.addComment.mock.callCount(), 0);
    });

    it('merges without gates when mergeGate array is empty', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const useCase = new AutoMergePullRequestUseCase(prGateway as never, logger, {
        autoMerge: { enabled: true },
      });

      await useCase.execute(mockPR, approvedReview);

      assert.equal(prGateway.merge.mock.callCount(), 1);
      assert.equal(prGateway.addComment.mock.callCount(), 1);
      const commentCall = prGateway.addComment.mock.calls[0] as unknown as {
        arguments: [number, string];
      };
      assert.match(commentCall.arguments[1], /All auto-merge conditions met/);
      assert.match(commentCall.arguments[1], /No merge gates configured/);
    });

    it('merges when all gates pass', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const gate1 = makeGate('gate-1', { passed: true, reason: 'reason-1' });
      const gate2 = makeGate('gate-2', { passed: true, reason: 'reason-2' });
      const useCase = new AutoMergePullRequestUseCase(
        prGateway as never,
        logger,
        { autoMerge: { enabled: true } },
        [gate1, gate2],
      );

      await useCase.execute(mockPR, approvedReview);

      assert.equal(getEvaluateMock(gate1).mock.callCount(), 1);
      assert.equal(getEvaluateMock(gate2).mock.callCount(), 1);
      assert.equal(prGateway.merge.mock.callCount(), 1);
      assert.equal(prGateway.addComment.mock.callCount(), 1);
      const commentCallA = prGateway.addComment.mock.calls[0] as unknown as {
        arguments: [number, string];
      };
      assert.match(commentCallA.arguments[1], /All auto-merge conditions met/);
      assert.match(commentCallA.arguments[1], /Passed gates/);
      assert.match(commentCallA.arguments[1], /gate-1/);
      assert.match(commentCallA.arguments[1], /reason-1/);
      assert.match(commentCallA.arguments[1], /gate-2/);
      assert.match(commentCallA.arguments[1], /reason-2/);
    });

    it('skips merge and posts comment when first gate fails', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const gate1 = makeGate('ai-review', { passed: false, reason: 'not approved' });
      const gate2 = makeGate('workflow', { passed: true, reason: 'ok' });
      const useCase = new AutoMergePullRequestUseCase(
        prGateway as never,
        logger,
        { autoMerge: { enabled: true } },
        [gate1, gate2],
      );

      await useCase.execute(mockPR, rejectedReview);

      assert.equal(getEvaluateMock(gate1).mock.callCount(), 1);
      assert.equal(getEvaluateMock(gate2).mock.callCount(), 0);
      assert.equal(prGateway.merge.mock.callCount(), 0);
      assert.equal(prGateway.addComment.mock.callCount(), 1);
      const commentCall = prGateway.addComment.mock.calls[0] as unknown as {
        arguments: [number, string];
      };
      assert.equal(commentCall.arguments[0], 10);
      assert.match(commentCall.arguments[1], /ai-review/);
      assert.match(commentCall.arguments[1], /not approved/);
    });

    it('skips merge and posts comment when second gate fails', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const gate1 = makeGate('ai-review', { passed: true, reason: 'approved' });
      const gate2 = makeGate('workflow', { passed: false, reason: 'CI failed' });
      const useCase = new AutoMergePullRequestUseCase(
        prGateway as never,
        logger,
        { autoMerge: { enabled: true } },
        [gate1, gate2],
      );

      await useCase.execute(mockPR, approvedReview);

      assert.equal(getEvaluateMock(gate1).mock.callCount(), 1);
      assert.equal(getEvaluateMock(gate2).mock.callCount(), 1);
      assert.equal(prGateway.merge.mock.callCount(), 0);
      assert.equal(prGateway.addComment.mock.callCount(), 1);
      const commentCall = prGateway.addComment.mock.calls[0] as unknown as {
        arguments: [number, string];
      };
      assert.match(commentCall.arguments[1], /workflow/);
      assert.match(commentCall.arguments[1], /CI failed/);
    });

    it('passes correct context to each gate', async () => {
      const prGateway = makePRGateway();
      const logger = makeLogger();
      const gate = makeGate('test-gate', { passed: true, reason: 'ok' });
      const useCase = new AutoMergePullRequestUseCase(
        prGateway as never,
        logger,
        { autoMerge: { enabled: true } },
        [gate],
      );

      await useCase.execute(mockPR, approvedReview);

      const evaluateCall = getEvaluateMock(gate).mock.calls[0] as unknown as {
        arguments: [MergeGateContext];
      };
      assert.equal(evaluateCall.arguments[0].pr, mockPR);
      assert.equal(evaluateCall.arguments[0].review, approvedReview);
    });
  });
});
