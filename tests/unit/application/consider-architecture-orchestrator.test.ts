import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { ConsiderArchitectureOrchestrator } from '../../../src/application/ConsiderArchitectureOrchestrator.js';

function makeGitGateway() {
  return {
    checkoutAndPullBranch: mock.fn(async () => {}),
    createBranch: mock.fn(async () => {}),
    hasChanges: mock.fn(async () => true),
    commitAll: mock.fn(async () => 'abc123'),
    push: mock.fn(async () => {}),
    getRepoStructure: mock.fn(async () => ''),
    diffStatAgainstBase: mock.fn(async () => '1 file changed'),
  };
}

function makePRGateway() {
  return {
    create: mock.fn(async (params: { reviewers?: string[] }) => ({
      number: 42,
      url: 'https://github.com/test/repo/pull/42',
      title: params.reviewers ? `with reviewers: ${params.reviewers.join(',')}` : 'no reviewers',
      branch: { value: 'consider-architecture/test' },
    })),
    merge: mock.fn(async () => {}),
    addComment: mock.fn(async () => ({ id: 0 })),
    deleteComment: mock.fn(async () => {}),
    getComments: mock.fn(async () => []),
    getReviewComments: mock.fn(async () => []),
    replyToReviewComment: mock.fn(async () => {}),
    waitForCIWorkflow: mock.fn(async () => ({ passed: true, conclusion: 'success' })),
  };
}

function makeConsiderArchitectureUseCase() {
  return {
    execute: mock.fn(async () => ({
      changedFiles: ['.ai-workflow/docs/L3_architectures/concern_foo.md'],
      diffStat: '1 file changed',
      timedOut: false,
    })),
  };
}

function makeLogger() {
  return { step: mock.fn(), info: mock.fn(), error: mock.fn() };
}

describe('ConsiderArchitectureOrchestrator', () => {
  describe('reviewer resolution', () => {
    it('uses options.reviewer when provided and no productOwner is configured', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new ConsiderArchitectureOrchestrator(
        makeGitGateway() as never,
        prGateway as never,
        makeConsiderArchitectureUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop' },
      );

      await orchestrator.execute({ reviewer: 'cli-reviewer' });

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['cli-reviewer']);
    });

    it('falls back to config.productOwner when options.reviewer is not set', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new ConsiderArchitectureOrchestrator(
        makeGitGateway() as never,
        prGateway as never,
        makeConsiderArchitectureUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop', productOwner: 'product-owner-github' },
      );

      await orchestrator.execute({});

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['product-owner-github']);
    });

    it('options.reviewer takes precedence over config.productOwner', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new ConsiderArchitectureOrchestrator(
        makeGitGateway() as never,
        prGateway as never,
        makeConsiderArchitectureUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop', productOwner: 'config-owner' },
      );

      await orchestrator.execute({ reviewer: 'override-reviewer' });

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['override-reviewer']);
    });

    it('creates PR with no reviewers when neither options.reviewer nor config.productOwner is set', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new ConsiderArchitectureOrchestrator(
        makeGitGateway() as never,
        prGateway as never,
        makeConsiderArchitectureUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop' },
      );

      await orchestrator.execute({});

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, []);
    });

    it('returns empty result in dry-run mode without creating PR', async () => {
      const prGateway = makePRGateway();
      const useCase = makeConsiderArchitectureUseCase();
      const orchestrator = new ConsiderArchitectureOrchestrator(
        makeGitGateway() as never,
        prGateway as never,
        useCase as never,
        makeLogger(),
        { baseBranch: 'develop' },
      );

      const result = await orchestrator.execute({ dryRun: true });

      assert.equal(prGateway.create.mock.calls.length, 0);
      assert.equal(useCase.execute.mock.calls.length, 0);
      assert.deepEqual(result, {});
    });
  });
});
