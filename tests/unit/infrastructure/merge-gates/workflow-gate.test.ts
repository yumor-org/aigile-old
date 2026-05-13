import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowGate } from '../../../../src/infrastructure/merge-gates/WorkflowGate.js';
import { BranchName } from '../../../../src/domain/value-objects/BranchName.js';
import type { MergeGateContext } from '../../../../src/application/ports/IMergeGate.js';

const mockPR = {
  number: 5,
  url: 'https://github.com/test/repo/pull/5',
  title: 'feat(#5): test',
  branch: BranchName.create('task/5-test'),
};

function makeContext(): MergeGateContext {
  return { pr: mockPR, review: { approved: true, summary: 'LGTM' } };
}

function makePRGateway(ciResult: { passed: boolean; conclusion: string }) {
  return {
    waitForCIWorkflow: mock.fn(async () => ciResult),
    merge: mock.fn(async () => {}),
    addComment: mock.fn(async () => ({ id: 0 })),
    deleteComment: mock.fn(async () => {}),
    getComments: mock.fn(async () => []),
    getReviewComments: mock.fn(async () => []),
    replyToReviewComment: mock.fn(async () => {}),
    create: mock.fn(),
  };
}

describe('WorkflowGate', () => {
  it('has name "workflow"', () => {
    const gate = new WorkflowGate({} as never, { workflowName: 'ci' });
    assert.equal(gate.name, 'workflow');
  });

  it('passes when workflow succeeds', async () => {
    const prGateway = makePRGateway({ passed: true, conclusion: 'success' });
    const gate = new WorkflowGate(prGateway as never, { workflowName: 'ci' });

    const result = await gate.evaluate(makeContext());

    assert.equal(result.passed, true);
    assert.match(result.reason, /ci/);
    assert.equal(prGateway.waitForCIWorkflow.mock.callCount(), 1);
    const call = prGateway.waitForCIWorkflow.mock.calls[0] as unknown as {
      arguments: [{ prNumber: number; workflowName: string }];
    };
    assert.equal(call.arguments[0].prNumber, 5);
    assert.equal(call.arguments[0].workflowName, 'ci');
  });

  it('fails when workflow does not pass', async () => {
    const prGateway = makePRGateway({ passed: false, conclusion: 'failure' });
    const gate = new WorkflowGate(prGateway as never, { workflowName: 'ci' });

    const result = await gate.evaluate(makeContext());

    assert.equal(result.passed, false);
    assert.match(result.reason, /failure/);
  });

  it('fails when workflow times out', async () => {
    const prGateway = makePRGateway({ passed: false, conclusion: 'timed_out' });
    const gate = new WorkflowGate(prGateway as never, { workflowName: 'ci' });

    const result = await gate.evaluate(makeContext());

    assert.equal(result.passed, false);
    assert.match(result.reason, /timed_out/);
  });

  it('passes timeoutMs and pollIntervalMs to prGateway', async () => {
    const prGateway = makePRGateway({ passed: true, conclusion: 'success' });
    const gate = new WorkflowGate(prGateway as never, {
      workflowName: 'ci',
      timeoutMs: 60000,
      pollIntervalMs: 5000,
    });

    await gate.evaluate(makeContext());

    const call = prGateway.waitForCIWorkflow.mock.calls[0] as unknown as {
      arguments: [{ timeoutMs?: number; pollIntervalMs?: number }];
    };
    assert.equal(call.arguments[0].timeoutMs, 60000);
    assert.equal(call.arguments[0].pollIntervalMs, 5000);
  });
});
