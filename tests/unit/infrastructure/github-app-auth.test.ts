import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createDefaultConfig } from '../../../src/adapter/config/WorkflowConfig.js';
import {
  createGitHubAppExecutionContext,
  prepareGitHubAppAuthentication,
} from '../../../src/infrastructure/github/GitHubAppAuth.js';
import { WorkflowError } from '../../../src/domain/errors/WorkflowError.js';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { format: 'pem', type: 'pkcs8' },
  publicKeyEncoding: { format: 'pem', type: 'spki' },
});

describe('GitHubAppAuth', () => {
  it('fetches an installation token and exports it for gh CLI', async () => {
    const env: NodeJS.ProcessEnv = {
      AIGILE_GITHUB_APP_PRIVATE_KEY: privateKey,
    };
    const config = createDefaultConfig({
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'env:AIGILE_GITHUB_APP_PRIVATE_KEY',
        apiBaseUrl: 'https://api.github.com',
      },
    });
    const logger = { log: mock.fn() };
    const requests: Array<{ url: string; headers: Headers }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
      });
      return new Response(JSON.stringify({ token: 'installation-token' }), {
        status: 201,
        statusText: 'Created',
      });
    };

    const context = await prepareGitHubAppAuthentication(config, logger, {
      env,
      fetchImpl,
      now: () => 1_700_000_000_000,
    });

    assert.equal(context.installationToken, 'installation-token');
    assert.equal(env['GH_TOKEN'], 'installation-token');
    assert.equal(env['GITHUB_TOKEN'], 'installation-token');
    assert.equal(requests.length, 1);
    assert.equal(
      requests[0].url,
      'https://api.github.com/app/installations/7890123/access_tokens',
    );

    const authorization = requests[0].headers.get('Authorization');
    assert.match(String(authorization), /^Bearer /);
    const [, payload] = String(authorization).slice('Bearer '.length).split('.');
    const parsedPayload = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      iss: string;
    };
    assert.equal(parsedPayload.iss, '123456');
    assert.match(
      String(logger.log.mock.calls[0].arguments[0]),
      /GitHub App 認証を使用します: appId=123456, installationId=7890123, apiBaseUrl=https:\/\/api\.github\.com/,
    );
  });

  it('fails when a github-secret reference cannot be resolved', async () => {
    const config = createDefaultConfig({
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY',
      },
    });

    await assert.rejects(
      () => createGitHubAppExecutionContext(config, { env: {} }),
      (error: unknown) =>
        error instanceof WorkflowError &&
        error.phase === 'github-app-config' &&
        error.message.includes('github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY'),
    );
  });

  it('surfaces installation token fetch failures as workflow errors', async () => {
    const config = createDefaultConfig({
      githubApp: {
        appId: '123456',
        installationId: '7890123',
        privateKeyRef: 'env:AIGILE_GITHUB_APP_PRIVATE_KEY',
      },
    });
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ message: 'bad credentials' }), {
        status: 401,
        statusText: 'Unauthorized',
      });

    await assert.rejects(
      () =>
        createGitHubAppExecutionContext(config, {
          env: { AIGILE_GITHUB_APP_PRIVATE_KEY: privateKey },
          fetchImpl,
        }),
      (error: unknown) =>
        error instanceof WorkflowError &&
        error.phase === 'github-app-auth' &&
        error.message.includes('401 Unauthorized'),
    );
  });
});
