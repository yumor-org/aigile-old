import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseFrontmatter } from '../../../src/infrastructure/docs/FrontmatterDocCollector.js';

const sampleWithDeps = `---
doc:
  id: 'arch:task-decomposition'
  title: 'タスク分解ワークフロー アーキテクチャ'
  type: 'architecture'
  status: 'draft'
  derives_from:
    - ref: 'spec:task-decomposition'
      relation: 'implements'
    - ref: 'arch:document-management'
      relation: 'constrained_by'
  updated: '2026-04-07'
---

# Content here
`;

const sampleWithEmptyDeps = `---
doc:
  id: 'req:task-decomposition'
  title: 'タスク分解ワークフロー 要求'
  type: 'requirement'
  status: 'active'
  derives_from: []
  updated: '2026-04-07'
---

# Content here
`;

const sampleWithStoryRef = `---
doc:
  id: 'req:my-feature'
  title: 'My Feature Requirement'
  type: 'requirement'
  status: 'active'
  derives_from:
    - ref: 'story:#42'
      relation: 'implements'
  updated: '2026-04-07'
---
`;

describe('parseFrontmatter', () => {
  it('parses frontmatter with derives_from dependencies', () => {
    const result = parseFrontmatter(sampleWithDeps);
    assert.ok(result !== null);
    assert.equal(result!.id, 'arch:task-decomposition');
    assert.equal(result!.title, 'タスク分解ワークフロー アーキテクチャ');
    assert.equal(result!.type, 'architecture');
    assert.equal(result!.status, 'draft');
    assert.equal(result!.derives_from.length, 2);
    assert.equal(result!.derives_from[0]!.ref, 'spec:task-decomposition');
    assert.equal(result!.derives_from[0]!.relation, 'implements');
    assert.equal(result!.derives_from[1]!.ref, 'arch:document-management');
    assert.equal(result!.derives_from[1]!.relation, 'constrained_by');
  });

  it('parses frontmatter with empty derives_from array', () => {
    const result = parseFrontmatter(sampleWithEmptyDeps);
    assert.ok(result !== null);
    assert.equal(result!.id, 'req:task-decomposition');
    assert.equal(result!.type, 'requirement');
    assert.equal(result!.status, 'active');
    assert.deepEqual(result!.derives_from, []);
  });

  it('parses story reference in derives_from', () => {
    const result = parseFrontmatter(sampleWithStoryRef);
    assert.ok(result !== null);
    assert.equal(result!.derives_from.length, 1);
    assert.equal(result!.derives_from[0]!.ref, 'story:#42');
    assert.equal(result!.derives_from[0]!.relation, 'implements');
  });

  it('returns null when no frontmatter block exists', () => {
    const result = parseFrontmatter('# Just a markdown file\n\nNo frontmatter.');
    assert.equal(result, null);
  });

  it('returns null when required fields are missing', () => {
    const incomplete = `---
doc:
  id: 'test'
  title: 'Test'
---
`;
    const result = parseFrontmatter(incomplete);
    assert.equal(result, null);
  });
});
