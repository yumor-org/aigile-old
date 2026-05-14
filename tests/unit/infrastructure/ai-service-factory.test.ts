import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAIService, resolveAiCommand } from '../../../src/infrastructure/ai/AIServiceFactory.js';
import { CliAIService } from '../../../src/infrastructure/ai/CliAIService.js';
import { WorkflowError } from '../../../src/domain/errors/WorkflowError.js';

describe('AIServiceFactory', () => {
  it('resolves the default Copilot command when aiVendor is "copilot"', () => {
    assert.equal(
      resolveAiCommand({ aiVendor: 'copilot' }),
      'gh copilot -- --allow-all-tools -p',
    );
  });

  it('resolves the default Claude command when aiVendor is "claude"', () => {
    assert.equal(
      resolveAiCommand({ aiVendor: 'claude' }),
      'claude --dangerously-skip-permissions -p',
    );
  });

  it('prefers aiCommand override over the vendor default', () => {
    assert.equal(
      resolveAiCommand({ aiVendor: 'copilot', aiCommand: 'my-ai run -p' }),
      'my-ai run -p',
    );
  });

  it('ignores an empty aiCommand override and falls back to the vendor default', () => {
    assert.equal(
      resolveAiCommand({ aiVendor: 'claude', aiCommand: '   ' }),
      'claude --dangerously-skip-permissions -p',
    );
  });

  it('throws WorkflowError when aiVendor is unknown', () => {
    assert.throws(
      () => resolveAiCommand({ aiVendor: 'unknown' as never }),
      (error: unknown) =>
        error instanceof WorkflowError &&
        error.phase === 'ai-service' &&
        error.message.includes('Unsupported aiVendor'),
    );
  });

  it('creates a CliAIService instance from config', () => {
    const service = createAIService({
      aiVendor: 'claude',
      aiTimeout: 1000,
    });
    assert.ok(service instanceof CliAIService);
  });
});
