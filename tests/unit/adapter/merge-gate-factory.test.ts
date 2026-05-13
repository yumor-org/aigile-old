import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { MergeGateFactory } from '../../../src/adapter/config/MergeGateFactory.js';
import { AIReviewGate } from '../../../src/infrastructure/merge-gates/AIReviewGate.js';
import { WorkflowGate } from '../../../src/infrastructure/merge-gates/WorkflowGate.js';

function makePRGateway() {
  return {
    waitForCIWorkflow: mock.fn(async () => ({ passed: true, conclusion: 'success' })),
    merge: mock.fn(async () => {}),
    addComment: mock.fn(async () => ({ id: 0 })),
    deleteComment: mock.fn(async () => {}),
    getComments: mock.fn(async () => []),
    getReviewComments: mock.fn(async () => []),
    replyToReviewComment: mock.fn(async () => {}),
    create: mock.fn(),
  };
}

describe('MergeGateFactory', () => {
  it('returns empty array for empty config', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    const gates = factory.create([]);
    assert.deepEqual(gates, []);
  });

  it('creates AIReviewGate for type "ai-review"', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    const gates = factory.create([{ type: 'ai-review' }]);
    assert.equal(gates.length, 1);
    assert.ok(gates[0] instanceof AIReviewGate);
    assert.equal(gates[0].name, 'ai-review');
  });

  it('creates WorkflowGate for type "workflow"', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    const gates = factory.create([{ type: 'workflow', workflowName: 'ci' }]);
    assert.equal(gates.length, 1);
    assert.ok(gates[0] instanceof WorkflowGate);
    assert.equal(gates[0].name, 'workflow');
  });

  it('creates multiple gates in order', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    const gates = factory.create([
      { type: 'ai-review' },
      { type: 'workflow', workflowName: 'ci' },
      { type: 'workflow', workflowName: 'e2e-tests' },
    ]);
    assert.equal(gates.length, 3);
    assert.ok(gates[0] instanceof AIReviewGate);
    assert.ok(gates[1] instanceof WorkflowGate);
    assert.ok(gates[2] instanceof WorkflowGate);
  });

  it('throws for unknown gate type', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    assert.throws(
      () => factory.create([{ type: 'unknown-gate' }]),
      /unknown gate type.*unknown-gate/i,
    );
  });

  it('throws for "workflow" gate missing workflowName', () => {
    const factory = new MergeGateFactory(makePRGateway() as never);
    assert.throws(() => factory.create([{ type: 'workflow' }]), /workflowName/i);
  });
});
