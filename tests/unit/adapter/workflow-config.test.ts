import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  assertGitHubAppWriteWorkflowReady,
  createDefaultConfig,
  loadConfig,
  validateGitHubAppWriteConfig,
} from '../../../src/adapter/config/WorkflowConfig.js';
import { WorkflowError } from '../../../src/domain/errors/WorkflowError.js';

describe('WorkflowConfig', () => {
  let tempDir: string;
  let originalEnvPrivateKey: string | undefined;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'workflow-config-test-'));
    await mkdir(join(tempDir, '.aigile'), { recursive: true });
    originalEnvPrivateKey = process.env['AIGILE_GITHUB_APP_PRIVATE_KEY'];
    delete process.env['AIGILE_GITHUB_APP_PRIVATE_KEY'];
  });

  afterEach(async () => {
    if (originalEnvPrivateKey === undefined) {
      delete process.env['AIGILE_GITHUB_APP_PRIVATE_KEY'];
    } else {
      process.env['AIGILE_GITHUB_APP_PRIVATE_KEY'] = originalEnvPrivateKey;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it('defaults aiVendor to "copilot" when not configured', async () => {
    const config = await loadConfig({ workingDir: tempDir });
    assert.equal(config.aiVendor, 'copilot');
    assert.equal(config.aiCommand, undefined);
  });

  it('loads aiVendor and aiCommand from .aigile/config.json', async () => {
    await writeFile(
      join(tempDir, '.aigile', 'config.json'),
      JSON.stringify({ aiVendor: 'claude', aiCommand: 'claude -p' }),
      'utf-8',
    );

    const config = await loadConfig({ workingDir: tempDir });

    assert.equal(config.aiVendor, 'claude');
    assert.equal(config.aiCommand, 'claude -p');
  });

  it('falls back to default aiVendor when config specifies an unknown vendor', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      await writeFile(
        join(tempDir, '.aigile', 'config.json'),
        JSON.stringify({ aiVendor: 'bogus' }),
        'utf-8',
      );

      const config = await loadConfig({ workingDir: tempDir });
      assert.equal(config.aiVendor, 'copilot');
    } finally {
      console.warn = originalWarn;
    }
  });

  it('loads githubApp settings from .aigile/config.json', async () => {
    await writeFile(
      join(tempDir, '.aigile', 'config.json'),
      `${JSON.stringify(
        {
          baseBranch: 'main',
          githubApp: {
            appId: '123456',
            installationId: '7890123',
            privateKeyRef: 'github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY',
            apiBaseUrl: 'https://api.github.com',
          },
        },
        null,
        2,
      )}\n`,
      'utf-8',
    );

    const config = await loadConfig({ workingDir: tempDir });

    assert.equal(config.baseBranch, 'main');
    assert.deepEqual(config.githubApp, {
      appId: '123456',
      installationId: '7890123',
      privateKeyRef: 'github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY',
      apiBaseUrl: 'https://api.github.com',
    });
  });

  it('reports missing githubApp settings when config is absent', () => {
    const config = createDefaultConfig({ workingDir: tempDir });

    assert.deepEqual(validateGitHubAppWriteConfig(config), ['githubApp']);
  });

  it('reports specific missing githubApp fields', () => {
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '',
        installationId: '7890123',
        privateKeyRef: '',
      },
    });

    assert.deepEqual(validateGitHubAppWriteConfig(config), [
      'githubApp.appId',
      'githubApp.privateKeyRef',
    ]);
  });

  it('rejects privateKeyRef values that are not secret references', () => {
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: '-----BEGIN PRIVATE KEY-----',
      },
    });

    assert.deepEqual(validateGitHubAppWriteConfig(config), [
      'githubApp.privateKeyRef (env:{NAME} または github-secret:{NAME} の参照形式で指定してください)',
    ]);
  });

  it('fails when env private key reference points to an unset variable', () => {
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'env:AIGILE_GITHUB_APP_PRIVATE_KEY',
      },
    });

    assert.deepEqual(validateGitHubAppWriteConfig(config), [
      'githubApp.privateKeyRef (環境変数 AIGILE_GITHUB_APP_PRIVATE_KEY が未設定です)',
    ]);
  });

  it('accepts github-secret references without inlining secrets', () => {
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY',
      },
    });

    assert.deepEqual(validateGitHubAppWriteConfig(config), []);
  });

  it('logs GitHub App usage when write workflow config is valid', () => {
    process.env['AIGILE_GITHUB_APP_PRIVATE_KEY'] = 'test-private-key';
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'env:AIGILE_GITHUB_APP_PRIVATE_KEY',
        apiBaseUrl: 'https://api.github.com',
      },
    });
    const logger = { log: mock.fn() };

    assert.doesNotThrow(() => assertGitHubAppWriteWorkflowReady(config, logger));
    assert.equal(logger.log.mock.callCount(), 1);
    assert.match(
      String(logger.log.mock.calls[0].arguments[0]),
      /GitHub App 認証を使用します: appId=123456, installationId=7890123, apiBaseUrl=https:\/\/api\.github\.com/,
    );
  });

  it('throws WorkflowError with missing field names when write workflow config is invalid', () => {
    const config = createDefaultConfig({
      workingDir: tempDir,
      githubApp: {
        appId: '',
        installationId: '',
        privateKeyRef: '',
      },
    });

    assert.throws(
      () => assertGitHubAppWriteWorkflowReady(config),
      (error: unknown) =>
        error instanceof WorkflowError &&
        error.phase === 'github-app-config' &&
        error.message.includes('githubApp.appId') &&
        error.message.includes('githubApp.installationId') &&
        error.message.includes('githubApp.privateKeyRef'),
    );
  });
});
