import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ValidateDocSufficiencyUseCase } from '../../../src/application/usecases/ValidateDocSufficiencyUseCase.js';
import type { CollectedDocument } from '../../../src/application/ports/IDocCollector.js';

function makeDoc(
  overrides: Partial<CollectedDocument> & { id?: string; type?: string; status?: string },
): CollectedDocument {
  return {
    path: `.ai-workflow/docs/L1_requirements/${overrides.id ?? 'test'}.md`,
    content: '## 受け入れ条件\n\n- AC-001: Test\n',
    frontmatter: {
      id: overrides.id ?? 'req:test',
      title: 'Test',
      type: (overrides.type ?? 'requirement') as 'requirement' | 'spec' | 'architecture',
      status: (overrides.status ?? 'active') as 'active' | 'draft' | 'deprecated',
      derives_from: [{ ref: 'story:#42', relation: 'implements' }],
      updated: '2026-01-01',
    },
    ...overrides,
  };
}

const STORY_NUMBER = 42;

describe('ValidateDocSufficiencyUseCase', () => {
  const useCase = new ValidateDocSufficiencyUseCase();

  it('passes when all required docs are present and active', () => {
    const docs: CollectedDocument[] = [
      makeDoc({ id: 'req:test', type: 'requirement', status: 'active' }),
      makeDoc({
        id: 'spec:test',
        type: 'spec',
        status: 'active',
        path: '.ai-workflow/docs/L2_specifications/test.md',
      }),
    ];
    const result = useCase.execute(STORY_NUMBER, docs);
    assert.ok(result.valid);
    assert.equal(result.failures.length, 0);
  });

  it('fails when no L1 requirement doc exists', () => {
    const docs: CollectedDocument[] = [
      makeDoc({
        id: 'spec:test',
        type: 'spec',
        status: 'active',
        path: '.ai-workflow/docs/L2_specifications/test.md',
      }),
    ];
    const result = useCase.execute(STORY_NUMBER, docs);
    assert.ok(!result.valid);
    assert.ok(result.failures.some((f) => f.message.includes('要求ドキュメントが見つかりません')));
  });

  it('fails when L1 doc has no AC- acceptance criteria', () => {
    const docs: CollectedDocument[] = [
      makeDoc({
        id: 'req:test',
        type: 'requirement',
        status: 'active',
        content: '## 受け入れ条件\n\n- Some criterion without AC prefix\n',
      }),
      makeDoc({
        id: 'spec:test',
        type: 'spec',
        status: 'active',
        path: '.ai-workflow/docs/L2_specifications/test.md',
      }),
    ];
    const result = useCase.execute(STORY_NUMBER, docs);
    assert.ok(!result.valid);
    assert.ok(result.failures.some((f) => f.message.includes('受け入れ条件が未記載')));
  });

  it('fails when no L2 spec doc exists', () => {
    const docs: CollectedDocument[] = [
      makeDoc({ id: 'req:test', type: 'requirement', status: 'active' }),
    ];
    const result = useCase.execute(STORY_NUMBER, docs);
    assert.ok(!result.valid);
    assert.ok(result.failures.some((f) => f.message.includes('要件ドキュメントが見つかりません')));
  });

  it('fails when a doc is in draft status', () => {
    const docs: CollectedDocument[] = [
      makeDoc({ id: 'req:test', type: 'requirement', status: 'draft' }),
      makeDoc({
        id: 'spec:test',
        type: 'spec',
        status: 'active',
        path: '.ai-workflow/docs/L2_specifications/test.md',
      }),
    ];
    const result = useCase.execute(STORY_NUMBER, docs);
    assert.ok(!result.valid);
    assert.ok(result.failures.some((f) => f.message.includes('draft 状態')));
  });

  it('collects all failures at once without short-circuiting', () => {
    // No L1, no L2, so expect multiple failures
    const result = useCase.execute(STORY_NUMBER, []);
    assert.ok(!result.valid);
    assert.ok(result.failures.length >= 2);
  });
});
