import { createPrivateKey, sign } from 'node:crypto';
import type { WorkflowConfig } from '../../adapter/config/WorkflowConfig.js';
import {
  parseSecretReference,
  validateGitHubAppWriteConfig,
} from '../../adapter/config/WorkflowConfig.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

const DEFAULT_API_BASE_URL = 'https://api.github.com';
const GITHUB_API_VERSION = '2022-11-28';

interface GitHubAccessTokenResponse {
  token?: string;
}

export interface GitHubAppExecutionContext {
  appId: string;
  installationId: string;
  apiBaseUrl: string;
  installationToken: string;
}

interface GitHubAppAuthOptions {
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

function buildConfigError(
  config: WorkflowConfig,
  env: NodeJS.ProcessEnv,
): WorkflowError | undefined {
  const issues = validateGitHubAppWriteConfig(config, env);
  if (issues.length === 0) return undefined;
  return new WorkflowError(
    `GitHub App 設定が不足または不正です: ${issues.join(', ')}`,
    'github-app-config',
  );
}

function normalizeApiBaseUrl(value: string | undefined): string {
  const trimmed = value?.trim();
  return (trimmed && trimmed.length > 0 ? trimmed : DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}

function createAppJwt(appId: string, privateKey: string, now: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const issuedAt = Math.floor(now / 1000) - 60;
  const payload = Buffer.from(
    JSON.stringify({
      iss: appId,
      iat: issuedAt,
      exp: issuedAt + 600,
    }),
  ).toString('base64url');
  const unsignedToken = `${header}.${payload}`;
  const signature = sign('RSA-SHA256', Buffer.from(unsignedToken), createPrivateKey(privateKey));
  return `${unsignedToken}.${signature.toString('base64url')}`;
}

function resolvePrivateKey(config: WorkflowConfig, env: NodeJS.ProcessEnv): string {
  const configError = buildConfigError(config, env);
  if (configError) {
    throw configError;
  }

  const privateKeyRef = config.githubApp!.privateKeyRef;
  const secretReference = parseSecretReference(privateKeyRef);
  if (!secretReference) {
    throw new WorkflowError(
      `GitHub App 設定が不足または不正です: githubApp.privateKeyRef (env:{NAME} または github-secret:{NAME} の参照形式で指定してください)`,
      'github-app-config',
    );
  }

  const privateKey = env[secretReference.name]?.trim();
  if (!privateKey) {
    throw new WorkflowError(
      `GitHub App 秘密鍵の参照先が未設定です: ${privateKeyRef}`,
      'github-app-config',
    );
  }

  return privateKey;
}

async function fetchInstallationToken(
  config: WorkflowConfig,
  privateKey: string,
  fetchImpl: typeof fetch,
  now: number,
): Promise<GitHubAppExecutionContext> {
  const appId = config.githubApp!.appId.trim();
  const installationId = config.githubApp!.installationId.trim();
  const apiBaseUrl = normalizeApiBaseUrl(config.githubApp!.apiBaseUrl);
  const jwt = createAppJwt(appId, privateKey, now);

  let response: Response;
  try {
    response = await fetchImpl(`${apiBaseUrl}/app/installations/${installationId}/access_tokens`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${jwt}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
    });
  } catch (error) {
    throw new WorkflowError(
      `Installation Token の取得に失敗しました: ${error instanceof Error ? error.message : String(error)}`,
      'github-app-auth',
    );
  }

  const responseBody = await response.text();
  if (!response.ok) {
    throw new WorkflowError(
      `Installation Token の取得に失敗しました: ${response.status} ${response.statusText}${responseBody ? ` - ${responseBody}` : ''}`,
      'github-app-auth',
    );
  }

  const parsed = JSON.parse(responseBody) as GitHubAccessTokenResponse;
  if (!parsed.token?.trim()) {
    throw new WorkflowError(
      'Installation Token の取得に失敗しました: token がレスポンスに含まれていません',
      'github-app-auth',
    );
  }

  return {
    appId,
    installationId,
    apiBaseUrl,
    installationToken: parsed.token,
  };
}

export async function createGitHubAppExecutionContext(
  config: WorkflowConfig,
  options: GitHubAppAuthOptions = {},
): Promise<GitHubAppExecutionContext> {
  const env = options.env ?? process.env;
  const privateKey = resolvePrivateKey(config, env);
  return fetchInstallationToken(
    config,
    privateKey,
    options.fetchImpl ?? fetch,
    options.now?.() ?? Date.now(),
  );
}

export async function prepareGitHubAppAuthentication(
  config: WorkflowConfig,
  logger: Pick<Console, 'log'> = console,
  options: GitHubAppAuthOptions = {},
): Promise<GitHubAppExecutionContext> {
  const env = options.env ?? process.env;
  const context = await createGitHubAppExecutionContext(config, { ...options, env });

  env['GH_TOKEN'] = context.installationToken;
  env['GITHUB_TOKEN'] = context.installationToken;

  const details = [`appId=${context.appId}`, `installationId=${context.installationId}`];
  if (config.githubApp?.apiBaseUrl?.trim()) {
    details.push(`apiBaseUrl=${context.apiBaseUrl}`);
  }
  logger.log(`GitHub App 認証を使用します: ${details.join(', ')}`);

  return context;
}
