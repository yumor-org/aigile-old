import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  assertVendorAuthForCi,
  createAIService,
  resolveAiCommand,
} from '../../../src/infrastructure/ai/AIServiceFactory.js';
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
    // Use copilot here so the test does not depend on ANTHROPIC_API_KEY in CI.
    const service = createAIService({
      aiVendor: 'copilot',
      aiTimeout: 1000,
    });
    assert.ok(service instanceof CliAIService);
  });
});

describe('assertVendorAuthForCi', () => {
  it('is a no-op outside CI even when Claude has no API key', () => {
    assert.doesNotThrow(() =>
      assertVendorAuthForCi({ aiVendor: 'claude' }, { GITHUB_ACTIONS: 'false', CI: 'false' }),
    );
  });

  it('is a no-op for Copilot in CI (uses GITHUB_TOKEN)', () => {
    assert.doesNotThrow(() =>
      assertVendorAuthForCi({ aiVendor: 'copilot' }, { GITHUB_ACTIONS: 'true' }),
    );
  });

  it('throws when Claude is selected in CI without an API key', () => {
    assert.throws(
      () => assertVendorAuthForCi({ aiVendor: 'claude' }, { GITHUB_ACTIONS: 'true' }),
      (error: unknown) =>
        error instanceof WorkflowError &&
        error.phase === 'ai-service' &&
        error.message.includes('ANTHROPIC_API_KEY'),
    );
  });

  it('also triggers when CI=true (non-GitHub runners)', () => {
    assert.throws(
      () => assertVendorAuthForCi({ aiVendor: 'claude' }, { CI: 'true' }),
      WorkflowError,
    );
  });

  it('accepts Claude in CI when ANTHROPIC_API_KEY is set', () => {
    assert.doesNotThrow(() =>
      assertVendorAuthForCi(
        { aiVendor: 'claude' },
        { GITHUB_ACTIONS: 'true', ANTHROPIC_API_KEY: 'sk-ant-xxx' },
      ),
    );
  });

  it('accepts Claude in CI when CLAUDE_CODE_USE_BEDROCK is enabled', () => {
    assert.doesNotThrow(() =>
      assertVendorAuthForCi(
        { aiVendor: 'claude' },
        { GITHUB_ACTIONS: 'true', CLAUDE_CODE_USE_BEDROCK: '1' },
      ),
    );
  });

  it('accepts Claude in CI when CLAUDE_CODE_USE_VERTEX is enabled', () => {
    assert.doesNotThrow(() =>
      assertVendorAuthForCi(
        { aiVendor: 'claude' },
        { GITHUB_ACTIONS: 'true', CLAUDE_CODE_USE_VERTEX: 'true' },
      ),
    );
  });

  it('rejects an empty ANTHROPIC_API_KEY in CI', () => {
    assert.throws(
      () =>
        assertVendorAuthForCi(
          { aiVendor: 'claude' },
          { GITHUB_ACTIONS: 'true', ANTHROPIC_API_KEY: '   ' },
        ),
      WorkflowError,
    );
  });
});
