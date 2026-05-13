import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AIReviewGate } from '../../../../src/infrastructure/merge-gates/AIReviewGate.js';
import { BranchName } from '../../../../src/domain/value-objects/BranchName.js';
import type { MergeGateContext } from '../../../../src/application/ports/IMergeGate.js';

const mockPR = {
  number: 1,
  url: 'https://github.com/test/repo/pull/1',
  title: 'feat(#1): test',
  branch: BranchName.create('task/1-test'),
};

function makeContext(approved: boolean): MergeGateContext {
  return { pr: mockPR, review: { approved, summary: approved ? 'LGTM' : 'Needs work' } };
}

describe('AIReviewGate', () => {
  it('has name "ai-review"', () => {
    const gate = new AIReviewGate();
    assert.equal(gate.name, 'ai-review');
  });

  it('passes when review is approved', async () => {
    const gate = new AIReviewGate();
    const result = await gate.evaluate(makeContext(true));
    assert.equal(result.passed, true);
    assert.ok(result.reason.length > 0);
  });

  it('fails when review is not approved', async () => {
    const gate = new AIReviewGate();
    const result = await gate.evaluate(makeContext(false));
    assert.equal(result.passed, false);
    assert.ok(result.reason.length > 0);
  });
});
