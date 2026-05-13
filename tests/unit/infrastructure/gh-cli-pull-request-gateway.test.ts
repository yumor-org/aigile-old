import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapReviewComment,
  mapIssueComment,
} from '../../../src/infrastructure/github/GhCliPullRequestGateway.js';

describe('mapIssueComment', () => {
  it('maps a GitHub issue comment to PrComment', () => {
    const raw = { id: 1, body: 'hello', user: { login: 'alice' } };
    const result = mapIssueComment(raw);
    assert.equal(result.id, 1);
    assert.equal(result.body, 'hello');
    assert.equal(result.author, 'alice');
  });
});

describe('mapReviewComment', () => {
  it('maps a review comment with a concrete line number', () => {
    const raw = {
      id: 10,
      body: 'looks good',
      user: { login: 'reviewer' },
      path: 'src/foo.ts',
      line: 5,
      original_line: 3,
      in_reply_to_id: null,
    };
    const result = mapReviewComment(raw);
    assert.equal(result.id, 10);
    assert.equal(result.author, 'reviewer');
    assert.equal(result.path, 'src/foo.ts');
    assert.equal(result.line, 5);
    assert.equal(result.inReplyToId, null);
  });

  it('falls back to original_line when line is null', () => {
    const raw = {
      id: 11,
      body: 'reply',
      user: { login: 'author' },
      path: 'src/foo.ts',
      line: null,
      original_line: 5,
      in_reply_to_id: 10,
    };
    const result = mapReviewComment(raw);
    assert.equal(result.line, 5);
    assert.equal(result.inReplyToId, 10);
  });

  it('returns null for line when both line and original_line are null', () => {
    const raw = {
      id: 12,
      body: 'general comment',
      user: { login: 'someone' },
      path: 'src/bar.ts',
      line: null,
      original_line: null,
      in_reply_to_id: null,
    };
    const result = mapReviewComment(raw);
    assert.equal(result.line, null);
  });
});
