import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stripToolCallLogs } from '../../../src/infrastructure/ai/CliAIService.js';

describe('stripToolCallLogs', () => {
  it('removes a single tool call log block', () => {
    const input = [
      '● Read ai-workflow-prompt-abc123.md',
      '  │ ~\\AppData\\Local\\Temp\\ai-workflow-prompt-abc123.md',
      '  └ 1 line read',
      '',
      '## 概要',
      '',
      'Closes #42',
    ].join('\n');

    const result = stripToolCallLogs(input);
    assert.equal(result, '## 概要\n\nCloses #42');
  });

  it('removes multiple tool call log blocks', () => {
    const input = [
      '● Read ai-workflow-prompt-abc123.md',
      '  │ ~\\AppData\\Local\\Temp\\ai-workflow-prompt-abc123.md',
      '  └ L1:100 (100 lines read)',
      '',
      '● Read ai-workflow-prompt-abc123.md',
      '  │ ~\\AppData\\Local\\Temp\\ai-workflow-prompt-abc123.md',
      '  └ L100:200 (101 lines read)',
      '',
      '## 概要',
      '',
      'Closes #1',
    ].join('\n');

    const result = stripToolCallLogs(input);
    assert.equal(result, '## 概要\n\nCloses #1');
  });

  it('returns output unchanged when no tool call logs are present', () => {
    const input = '## 概要\n\nCloses #5\n\n## 詳細設計\n\nsome details';
    assert.equal(stripToolCallLogs(input), input);
  });

  it('trims leading/trailing whitespace from clean output', () => {
    const input = '\n\n## 概要\n\nCloses #7\n\n';
    assert.equal(stripToolCallLogs(input), '## 概要\n\nCloses #7');
  });
});
