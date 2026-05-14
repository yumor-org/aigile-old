import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

export interface MergeGateConfig {
  type: string;
  [key: string]: unknown;
}

export interface AutoMergeConfig {
  enabled: boolean;
  mergeGate?: MergeGateConfig[];
}

export interface GitHubAppConfig {
  appId: string;
  installationId: string;
  privateKeyRef: string;
  apiBaseUrl?: string;
}

export interface SecretReference {
  kind: 'env' | 'github-secret';
  name: string;
}

export const AI_VENDORS = ['copilot', 'claude'] as const;
export type AiVendor = (typeof AI_VENDORS)[number];
export const DEFAULT_AI_VENDOR: AiVendor = 'copilot';

export interface WorkflowConfig {
  aiTimeout: number;
  baseBranch: string;
  branchPrefix: string;
  labels: {
    ready: string;
    inProgress: string;
    inReview: string;
  };
  testCommand?: string;
  lintCommand?: string;
  workingDir: string;
  autoMerge?: AutoMergeConfig;
  /** GitHub account name of the product owner; used as reviewer for document PRs */
  productOwner?: string;
  /** GitHub account name (or bot login) of the AI workflow actor; used to exclude self-comments */
  botAccount?: string;
  /** GitHub App settings for GitHub write workflows. Secrets are referenced, not stored inline. */
  githubApp?: GitHubAppConfig;
  /** AI Coding Agent vendor to invoke. Defaults to GitHub Copilot. */
  aiVendor: AiVendor;
  /** Optional CLI command override (advanced). When set, takes precedence over aiVendor's default command. */
  aiCommand?: string;
}

interface WorkflowFileConfig {
  baseBranch?: string;
  branchPrefix?: string;
  aiTimeout?: number;
  aiVendor?: string;
  aiCommand?: string;
  testCommand?: string;
  lintCommand?: string;
  productOwner?: string;
  botAccount?: string;
  githubApp?: {
    appId?: string;
    installationId?: string;
    privateKeyRef?: string;
    apiBaseUrl?: string;
  };
  labels?: {
    ready?: string;
    inProgress?: string;
    inReview?: string;
  };
  autoMerge?: {
    enabled?: boolean;
    mergeGate?: Array<{ type: string; [key: string]: unknown }>;
  };
}

export function createDefaultConfig(overrides: Partial<WorkflowConfig> = {}): WorkflowConfig {
  return {
    aiTimeout:
      overrides.aiTimeout ??
      (process.env['AI_WORKFLOW_AI_TIMEOUT']
        ? Number(process.env['AI_WORKFLOW_AI_TIMEOUT'])
        : 1_800_000),
    baseBranch: overrides.baseBranch ?? process.env['AI_WORKFLOW_BASE_BRANCH'] ?? 'develop',
    branchPrefix: overrides.branchPrefix ?? 'task/',
    labels: overrides.labels ?? {
      ready: 'aigile:task:status:ready',
      inProgress: 'aigile:task:status:in-progress',
      inReview: 'aigile:task:status:in-review',
    },
    testCommand: overrides.testCommand ?? process.env['AI_WORKFLOW_TEST_COMMAND'],
    lintCommand: overrides.lintCommand ?? process.env['AI_WORKFLOW_LINT_COMMAND'],
    workingDir: overrides.workingDir ?? process.cwd(),
    autoMerge: overrides.autoMerge,
    productOwner: overrides.productOwner,
    botAccount: overrides.botAccount ?? process.env['GITHUB_ACTOR'],
    githubApp: overrides.githubApp,
    aiVendor:
      overrides.aiVendor ??
      (resolveAiVendor(process.env['AIGILE_AI_VENDOR']) ?? DEFAULT_AI_VENDOR),
    aiCommand: overrides.aiCommand ?? process.env['AIGILE_AI_COMMAND'],
  };
}

function resolveAiVendor(value: string | undefined): AiVendor | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim().toLowerCase();
  return (AI_VENDORS as readonly string[]).includes(normalized)
    ? (normalized as AiVendor)
    : undefined;
}

async function readTextIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf-8');
  } catch {
    return undefined;
  }
}

async function readFileConfig(workingDir: string): Promise<Partial<WorkflowConfig>> {
  // Prefer current .aigile path, but keep compatibility with legacy .ai-workflow path.
  const configPath = join(workingDir, '.aigile', 'config.json');
  const legacyConfigPath = join(workingDir, '.ai-workflow', 'config.json');

  const content = (await readTextIfExists(configPath)) ?? (await readTextIfExists(legacyConfigPath));
  if (!content) {
    // 設定ファイルが存在しない場合は正常（デフォルト値を使用）
    return {};
  }

  try {
    const parsed = JSON.parse(content) as WorkflowFileConfig;
    const partial: Partial<WorkflowConfig> = {};
    if (parsed.baseBranch !== undefined) partial.baseBranch = parsed.baseBranch;
    if (parsed.branchPrefix !== undefined) partial.branchPrefix = parsed.branchPrefix;
    if (parsed.aiTimeout !== undefined) partial.aiTimeout = parsed.aiTimeout;
    if (parsed.aiVendor !== undefined) {
      const vendor = resolveAiVendor(parsed.aiVendor);
      if (vendor === undefined) {
        console.warn(
          `Warning: Unknown aiVendor "${parsed.aiVendor}" in ${configPath}. Supported: ${AI_VENDORS.join(', ')}. Falling back to default.`,
        );
      } else {
        partial.aiVendor = vendor;
      }
    }
    if (parsed.aiCommand !== undefined) partial.aiCommand = parsed.aiCommand;
    if (parsed.testCommand !== undefined) partial.testCommand = parsed.testCommand;
    if (parsed.lintCommand !== undefined) partial.lintCommand = parsed.lintCommand;
    if (parsed.labels !== undefined) {
      partial.labels = {
        ready: parsed.labels.ready ?? 'aigile:task:status:ready',
        inProgress: parsed.labels.inProgress ?? 'aigile:task:status:in-progress',
        inReview: parsed.labels.inReview ?? 'aigile:task:status:in-review',
      };
    }
    if (parsed.autoMerge !== undefined) {
      partial.autoMerge = {
        enabled: parsed.autoMerge.enabled ?? false,
        mergeGate: parsed.autoMerge.mergeGate,
      };
    }
    if (parsed.productOwner !== undefined) partial.productOwner = parsed.productOwner;
    if (parsed.botAccount !== undefined) partial.botAccount = parsed.botAccount;
    if (parsed.githubApp !== undefined) {
      partial.githubApp = {
        appId: parsed.githubApp.appId ?? '',
        installationId: parsed.githubApp.installationId ?? '',
        privateKeyRef: parsed.githubApp.privateKeyRef ?? '',
        apiBaseUrl: parsed.githubApp.apiBaseUrl,
      };
    }
    return partial;
  } catch (error) {
    console.warn(
      `Warning: Failed to parse ${configPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return {};
  }
}

/**
 * Loads WorkflowConfig by merging (in priority order):
 *   CLI overrides > .aigile/config.json (or legacy .ai-workflow/config.json) > environment variables > defaults
 */
export async function loadConfig(
  cliOverrides: Partial<WorkflowConfig> = {},
): Promise<WorkflowConfig> {
  const workingDir = cliOverrides.workingDir ?? process.cwd();
  const fileConfig = await readFileConfig(workingDir);
  // CLI overrides win over file config; only apply defined CLI values
  const merged: Partial<WorkflowConfig> = { ...fileConfig };
  for (const [key, value] of Object.entries(cliOverrides) as [keyof WorkflowConfig, unknown][]) {
    if (value !== undefined) {
      (merged as Record<string, unknown>)[key] = value;
    }
  }
  return createDefaultConfig(merged);
}

function isBlank(value: string | undefined): boolean {
  return value === undefined || value.trim().length === 0;
}

export function parseSecretReference(privateKeyRef: string): SecretReference | undefined {
  const trimmed = privateKeyRef.trim();
  if (trimmed.startsWith('env:')) {
    const name = trimmed.slice('env:'.length).trim();
    return name ? { kind: 'env', name } : undefined;
  }
  if (trimmed.startsWith('github-secret:')) {
    const name = trimmed.slice('github-secret:'.length).trim();
    return name ? { kind: 'github-secret', name } : undefined;
  }
  return undefined;
}

export function validateGitHubAppWriteConfig(
  config: WorkflowConfig,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (!config.githubApp) {
    return ['githubApp'];
  }

  const issues: string[] = [];
  if (isBlank(config.githubApp.appId)) issues.push('githubApp.appId');
  if (isBlank(config.githubApp.installationId)) issues.push('githubApp.installationId');
  if (isBlank(config.githubApp.privateKeyRef)) {
    issues.push('githubApp.privateKeyRef');
    return issues;
  }

  const secretRef = parseSecretReference(config.githubApp.privateKeyRef);
  if (!secretRef) {
    issues.push('githubApp.privateKeyRef (env:{NAME} または github-secret:{NAME} の参照形式で指定してください)');
    return issues;
  }

  if (secretRef.kind === 'env' && isBlank(env[secretRef.name])) {
    issues.push(`githubApp.privateKeyRef (環境変数 ${secretRef.name} が未設定です)`);
  }

  return issues;
}

export function assertGitHubAppWriteWorkflowReady(
  config: WorkflowConfig,
  logger: Pick<Console, 'log'> = console,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const issues = validateGitHubAppWriteConfig(config, env);
  if (issues.length > 0) {
    throw new WorkflowError(
      `GitHub App 設定が不足または不正です: ${issues.join(', ')}`,
      'github-app-config',
    );
  }

  const details = [
    `appId=${config.githubApp!.appId}`,
    `installationId=${config.githubApp!.installationId}`,
  ];
  if (!isBlank(config.githubApp!.apiBaseUrl)) {
    details.push(`apiBaseUrl=${config.githubApp!.apiBaseUrl!.trim()}`);
  }

  logger.log(`GitHub App 認証を使用します: ${details.join(', ')}`);
}
