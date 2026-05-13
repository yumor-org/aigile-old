import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { DesignAndImplementUseCase } from '../../../src/application/usecases/DesignAndImplementUseCase.js';
import { IssueNumber } from '../../../src/domain/value-objects/IssueNumber.js';
import { BranchName } from '../../../src/domain/value-objects/BranchName.js';
import type { TaskIssue } from '../../../src/domain/entities/TaskIssue.js';

const mockIssue: TaskIssue = {
  number: IssueNumber.create(42),
  title: 'Test task',
  description: 'Test description',
  requirements: ['req1'],
  acceptanceCriteria: ['ac1'],
  labels: ['ai-workflow:issue:type:task'],
};

describe('DesignAndImplementUseCase', () => {
  it('checks out and pulls base branch before creating dev branch', async () => {
    const callOrder: string[] = [];

    const gitGateway = {
      checkoutAndPullBranch: mock.fn(async () => {
        callOrder.push('checkoutAndPullBranch');
      }),
      createBranch: mock.fn(async () => {
        callOrder.push('createBranch');
      }),
      hasChanges: mock.fn(async () => true),
      diffStat: mock.fn(async () => '1 file changed'),
      diffStatAgainstBase: mock.fn(async () => 'src/foo.ts | 5 +++++'),
      diffAgainstBase: mock.fn(async () => ''),
      commitAll: mock.fn(async () => 'abc123'),
      commitPaths: mock.fn(async () => {}),
      push: mock.fn(async () => {}),
      getRepoStructure: mock.fn(async () => 'README.md'),
    };

    const aiService = {
      invoke: mock.fn(async () => {}),
    };

    const promptRenderer = {
      render: mock.fn(async () => 'rendered prompt'),
    };

    const logger = {
      step: mock.fn(),
      info: mock.fn(),
      error: mock.fn(),
    };

    const useCase = new DesignAndImplementUseCase(
      gitGateway as never,
      aiService as never,
      promptRenderer as never,
      logger,
      {
        baseBranch: 'ai-workflow-dev',
        branchPrefix: 'task/',
        workingDir: '/tmp',
      },
    );

    await useCase.execute(mockIssue, 'README.md');

    assert.deepEqual(callOrder.slice(0, 2), ['checkoutAndPullBranch', 'createBranch']);
    assert.equal(gitGateway.checkoutAndPullBranch.mock.callCount(), 1);
    const checkoutCall = gitGateway.checkoutAndPullBranch.mock.calls[0] as unknown as {
      arguments: unknown[];
    };
    assert.equal(checkoutCall?.arguments[0], 'ai-workflow-dev');
    assert.equal(gitGateway.createBranch.mock.callCount(), 1);
    const createBranchCall = gitGateway.createBranch.mock.calls[0] as unknown as {
      arguments: unknown[];
    };
    const createdBranch = createBranchCall?.arguments[0] as BranchName;
    assert.ok(createdBranch.value.startsWith('task/42-'));
  });

  it('uses configured base branch for diff stat', async () => {
    const gitGateway = {
      checkoutAndPullBranch: mock.fn(async () => {}),
      createBranch: mock.fn(async () => {}),
      hasChanges: mock.fn(async () => true),
      diffStat: mock.fn(async () => ''),
      diffStatAgainstBase: mock.fn(async () => 'src/bar.ts | 3 +++'),
      diffAgainstBase: mock.fn(async () => ''),
      commitAll: mock.fn(async () => 'def456'),
      commitPaths: mock.fn(async () => {}),
      push: mock.fn(async () => {}),
      getRepoStructure: mock.fn(async () => 'README.md'),
    };

    const aiService = { invoke: mock.fn(async () => {}) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };
    const logger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

    const useCase = new DesignAndImplementUseCase(
      gitGateway as never,
      aiService as never,
      promptRenderer as never,
      logger,
      { baseBranch: 'develop', branchPrefix: 'task/', workingDir: '/tmp' },
    );

    await useCase.execute(mockIssue, 'README.md');

    assert.equal(gitGateway.diffStatAgainstBase.mock.callCount(), 1);
    const diffCall = gitGateway.diffStatAgainstBase.mock.calls[0] as unknown as {
      arguments: unknown[];
    };
    assert.equal(diffCall?.arguments[0], 'develop');
  });
});
