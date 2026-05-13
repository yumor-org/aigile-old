import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { OrganizeSpecificationsUseCase } from '../../../src/application/usecases/OrganizeSpecificationsUseCase.js';

const silentLogger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

function makeGitGateway(overrides: Record<string, unknown> = {}) {
  return {
    getDefaultBranch: mock.fn(async () => 'develop'),
    remoteBranchExists: mock.fn(async () => false),
    checkoutAndPullBranch: mock.fn(async () => {}),
    checkoutNewBranchFromRemote: mock.fn(async () => {}),
    createBranch: mock.fn(async () => {}),
    hasChanges: mock.fn(async () => true),
    hasChangesInPaths: mock.fn(async () => true),
    diffStat: mock.fn(async () => ''),
    diffStatAgainstBase: mock.fn(async () => '.ai-workflow/docs/L2_specifications/foo.md | 2 +-'),
    diffAgainstBase: mock.fn(async () => ''),
    commitAll: mock.fn(async () => 'abc123'),
    commitPaths: mock.fn(async () => {}),
    push: mock.fn(async () => {}),
    pushBranch: mock.fn(async () => {}),
    getRepoStructure: mock.fn(async () => ''),
    ...overrides,
  };
}

describe('OrganizeSpecificationsUseCase', () => {
  it('invokes AI and returns changed files', async () => {
    const aiService = { invoke: mock.fn(async () => 'AI output') };
    const gitGateway = makeGitGateway();
    const promptRenderer = {
      render: mock.fn(async () => 'rendered prompt'),
    };

    const useCase = new OrganizeSpecificationsUseCase(
      aiService as never,
      gitGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: process.cwd(), baseBranch: 'develop' },
    );

    const result = await useCase.execute();

    assert.equal(aiService.invoke.mock.calls.length, 1);
    assert.equal(promptRenderer.render.mock.calls.length, 1);
    assert.ok(Array.isArray(result.changedFiles));
    assert.equal(result.timedOut, false);
  });

  it('passes correct template name to promptRenderer', async () => {
    const aiService = { invoke: mock.fn(async () => 'AI output') };
    const gitGateway = makeGitGateway();
    const promptRenderer = {
      render: mock.fn(async () => 'rendered prompt'),
    };

    const useCase = new OrganizeSpecificationsUseCase(
      aiService as never,
      gitGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: process.cwd(), baseBranch: 'develop' },
    );

    await useCase.execute();

    const renderCall = promptRenderer.render.mock.calls[0] as unknown as {
      arguments: [string, Record<string, unknown>];
    };
    assert.equal(renderCall.arguments[0], 'organize-specifications');
  });

  it('handles AI timeout gracefully', async () => {
    const { WorkflowError } = await import('../../../src/domain/errors/WorkflowError.js');
    const aiService = {
      invoke: mock.fn(async () => {
        throw new WorkflowError('timed out', 'ai-service', true);
      }),
    };
    const gitGateway = makeGitGateway({ hasChangesInPaths: mock.fn(async () => true) });
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new OrganizeSpecificationsUseCase(
      aiService as never,
      gitGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: process.cwd(), baseBranch: 'develop' },
    );

    const result = await useCase.execute();
    assert.equal(result.timedOut, true);
  });

  it('throws WorkflowError when no L1 docs exist', async () => {
    const aiService = { invoke: mock.fn(async () => 'AI output') };
    const gitGateway = makeGitGateway();
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new OrganizeSpecificationsUseCase(
      aiService as never,
      gitGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/nonexistent/path', baseBranch: 'develop' },
    );

    const { WorkflowError } = await import('../../../src/domain/errors/WorkflowError.js');
    await assert.rejects(
      () => useCase.execute(),
      (err) => {
        assert.ok(err instanceof WorkflowError);
        assert.ok(err.message.includes('L1 要求ドキュメントが見つかりません'));
        assert.equal(aiService.invoke.mock.calls.length, 0);
        return true;
      },
    );
  });

  it('throws WorkflowError when AI produces no L2 changes', async () => {
    const aiService = { invoke: mock.fn(async () => 'no changes') };
    const gitGateway = makeGitGateway({ hasChangesInPaths: mock.fn(async () => false) });
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new OrganizeSpecificationsUseCase(
      aiService as never,
      gitGateway as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: process.cwd(), baseBranch: 'develop' },
    );

    const { WorkflowError } = await import('../../../src/domain/errors/WorkflowError.js');
    await assert.rejects(
      () => useCase.execute(),
      (err) => {
        assert.ok(err instanceof WorkflowError);
        return true;
      },
    );
  });
});
