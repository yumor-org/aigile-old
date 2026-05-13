import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { TaskWorkflowOrchestrator } from '../../../src/application/TaskWorkflowOrchestrator.js';
import { IssueNumber } from '../../../src/domain/value-objects/IssueNumber.js';
import { BranchName } from '../../../src/domain/value-objects/BranchName.js';
import type { TaskIssue } from '../../../src/domain/entities/TaskIssue.js';
import type { DesignAndImplementation } from '../../../src/domain/entities/DesignAndImplementation.js';
import type { ReviewResult } from '../../../src/domain/entities/ReviewResult.js';
import type { PullRequest } from '../../../src/domain/entities/PullRequest.js';

const mockIssue: TaskIssue = {
  number: IssueNumber.create(1),
  title: 'Test task',
  description: 'Test description',
  requirements: ['req1'],
  acceptanceCriteria: ['ac1'],
  labels: ['ai-workflow:issue:type:task'],
};

const mockDesign: DesignAndImplementation = {
  branch: BranchName.create('task/1-test-task'),
  changedFiles: ['src/test.ts'],
  diffStat: '1 file changed',
  commitHash: 'abc123',
};

const mockReview: ReviewResult = {
  approved: true,
  summary: 'LGTM',
};

const mockPR: PullRequest = {
  number: 10,
  url: 'https://github.com/test/repo/pull/10',
  title: 'feat(#1): Test task',
  branch: BranchName.create('task/1-test-task'),
};

describe('TaskWorkflowOrchestrator', () => {
  it('executes all phases in order', async () => {
    const callOrder: string[] = [];

    const parseIssue = {
      execute: mock.fn(async () => {
        callOrder.push('parseIssue');
        return mockIssue;
      }),
    };
    const designAndImplement = {
      execute: mock.fn(async () => {
        callOrder.push('designAndImplement');
        return mockDesign;
      }),
    };
    const review = {
      execute: mock.fn(async () => {
        callOrder.push('review');
        return mockReview;
      }),
    };
    const createPR = {
      execute: mock.fn(async () => {
        callOrder.push('createPR');
        return mockPR;
      }),
    };
    const autoMergePR = {
      logWorklogStatus: mock.fn(() => {
        callOrder.push('autoMergePR.logWorklogStatus');
        return false;
      }),
      execute: mock.fn(async () => {
        callOrder.push('autoMergePR.execute');
      }),
    };
    const gitGateway = {
      getRepoStructure: mock.fn(async () => 'README.md'),
      commitPaths: mock.fn(async () => 'worklog-hash'),
      push: mock.fn(async () => {}),
    };
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 0 })),
      deleteComment: mock.fn(async () => {}),
      getComments: mock.fn(async () => []),
      getReviewComments: mock.fn(async () => []),
      replyToReviewComment: mock.fn(async () => {}),
    };
    const logger = {
      step: mock.fn(),
      info: mock.fn(),
      error: mock.fn(),
    };

    const orchestrator = new TaskWorkflowOrchestrator(
      parseIssue as never,
      designAndImplement as never,
      review as never,
      createPR as never,
      autoMergePR as never,
      gitGateway as never,
      prGateway as never,
      logger,
    );

    await orchestrator.execute(IssueNumber.create(1));

    assert.deepEqual(callOrder, [
      'parseIssue',
      'designAndImplement',
      'createPR',
      'review',
      'autoMergePR.logWorklogStatus',
    ]);
    assert.equal(parseIssue.execute.mock.callCount(), 1);
    assert.equal(designAndImplement.execute.mock.callCount(), 1);
    assert.equal(review.execute.mock.callCount(), 1);
    assert.equal(createPR.execute.mock.callCount(), 1);
    assert.equal(autoMergePR.logWorklogStatus.mock.callCount(), 1);
    assert.equal(autoMergePR.execute.mock.callCount(), 0); // disabled, so execute not called
    assert.equal(logger.step.mock.callCount(), 5);
    assert.equal(prGateway.addComment.mock.callCount(), 1);
  });

  it('calls execute after worklog commit when auto-merge is enabled', async () => {
    const callOrder: string[] = [];

    const parseIssue = {
      execute: mock.fn(async () => {
        callOrder.push('parseIssue');
        return mockIssue;
      }),
    };
    const designAndImplement = {
      execute: mock.fn(async () => {
        callOrder.push('designAndImplement');
        return mockDesign;
      }),
    };
    const review = {
      execute: mock.fn(async () => {
        callOrder.push('review');
        return mockReview;
      }),
    };
    const createPR = {
      execute: mock.fn(async () => {
        callOrder.push('createPR');
        return mockPR;
      }),
    };
    const autoMergePR = {
      logWorklogStatus: mock.fn(() => {
        callOrder.push('autoMergePR.logWorklogStatus');
        return true; // enabled
      }),
      execute: mock.fn(async () => {
        callOrder.push('autoMergePR.execute');
      }),
    };
    const gitGateway = {
      getRepoStructure: mock.fn(async () => 'README.md'),
      commitPaths: mock.fn(async () => 'worklog-hash'),
      push: mock.fn(async () => {}),
    };
    const prGateway = {
      addComment: mock.fn(async () => ({ id: 0 })),
      deleteComment: mock.fn(async () => {}),
      getComments: mock.fn(async () => []),
      getReviewComments: mock.fn(async () => []),
      replyToReviewComment: mock.fn(async () => {}),
    };
    const logger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

    const orchestrator = new TaskWorkflowOrchestrator(
      parseIssue as never,
      designAndImplement as never,
      review as never,
      createPR as never,
      autoMergePR as never,
      gitGateway as never,
      prGateway as never,
      logger,
    );

    await orchestrator.execute(IssueNumber.create(1));

    assert.deepEqual(callOrder, [
      'parseIssue',
      'designAndImplement',
      'createPR',
      'review',
      'autoMergePR.logWorklogStatus',
      'autoMergePR.execute',
    ]);
    assert.equal(autoMergePR.logWorklogStatus.mock.callCount(), 1);
    assert.equal(autoMergePR.execute.mock.callCount(), 1);
  });
});
