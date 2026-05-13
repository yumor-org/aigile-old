import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { OrganizeRequirementsOrchestrator } from '../../../src/application/OrganizeRequirementsOrchestrator.js';

function makeIssueGateway() {
  return {
    listStoryIssues: mock.fn(async () => [{ number: 1, title: 'Story 1', body: 'Body 1' }]),
    getIssue: mock.fn(),
    createIssue: mock.fn(),
    updateLabels: mock.fn(),
  };
}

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
      branch: { value: 'organize-requirements/test' },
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

function makeOrganizeRequirementsUseCase() {
  return {
    execute: mock.fn(async () => ({
      changedFiles: ['.ai-workflow/docs/L1_requirements/foo.md'],
      diffStat: '1 file changed',
      timedOut: false,
    })),
  };
}

function makeLogger() {
  return { step: mock.fn(), info: mock.fn(), error: mock.fn() };
}

describe('OrganizeRequirementsOrchestrator', () => {
  describe('reviewer resolution', () => {
    it('uses options.reviewer when provided and no productOwner is configured', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new OrganizeRequirementsOrchestrator(
        makeIssueGateway() as never,
        makeGitGateway() as never,
        prGateway as never,
        makeOrganizeRequirementsUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop', storyLabel: 'ai-workflow:issue:type:story' },
      );

      await orchestrator.execute({ reviewer: 'cli-reviewer' });

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['cli-reviewer']);
    });

    it('falls back to config.productOwner when options.reviewer is not set', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new OrganizeRequirementsOrchestrator(
        makeIssueGateway() as never,
        makeGitGateway() as never,
        prGateway as never,
        makeOrganizeRequirementsUseCase() as never,
        makeLogger(),
        {
          baseBranch: 'develop',
          storyLabel: 'ai-workflow:issue:type:story',
          productOwner: 'product-owner-github',
        },
      );

      await orchestrator.execute({});

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['product-owner-github']);
    });

    it('options.reviewer takes precedence over config.productOwner', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new OrganizeRequirementsOrchestrator(
        makeIssueGateway() as never,
        makeGitGateway() as never,
        prGateway as never,
        makeOrganizeRequirementsUseCase() as never,
        makeLogger(),
        {
          baseBranch: 'develop',
          storyLabel: 'ai-workflow:issue:type:story',
          productOwner: 'config-owner',
        },
      );

      await orchestrator.execute({ reviewer: 'override-reviewer' });

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, ['override-reviewer']);
    });

    it('creates PR with no reviewers when neither options.reviewer nor config.productOwner is set', async () => {
      const prGateway = makePRGateway();
      const orchestrator = new OrganizeRequirementsOrchestrator(
        makeIssueGateway() as never,
        makeGitGateway() as never,
        prGateway as never,
        makeOrganizeRequirementsUseCase() as never,
        makeLogger(),
        { baseBranch: 'develop', storyLabel: 'ai-workflow:issue:type:story' },
      );

      await orchestrator.execute({});

      const createCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ reviewers?: string[] }];
      };
      assert.deepEqual(createCall.arguments[0].reviewers, []);
    });
  });
});
