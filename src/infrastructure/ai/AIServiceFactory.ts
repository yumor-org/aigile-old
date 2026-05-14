import type { IAIService } from '../../application/ports/IAIService.js';
import type { ILogger } from '../../application/ports/ILogger.js';
import type { AiVendor, WorkflowConfig } from '../../adapter/config/WorkflowConfig.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { CliAIService } from './CliAIService.js';

const VENDOR_COMMANDS: Record<AiVendor, string> = {
  copilot: 'gh copilot -- --allow-all-tools -p',
  claude: 'claude --dangerously-skip-permissions -p',
};

export function resolveAiCommand(config: Pick<WorkflowConfig, 'aiVendor' | 'aiCommand'>): string {
  if (config.aiCommand && config.aiCommand.trim().length > 0) {
    return config.aiCommand.trim();
  }
  const command = VENDOR_COMMANDS[config.aiVendor];
  if (!command) {
    throw new WorkflowError(`Unsupported aiVendor: ${String(config.aiVendor)}`, 'ai-service');
  }
  return command;
}

function isPresent(value: string | undefined): boolean {
  return value !== undefined && value.trim().length > 0;
}

/**
 * CI でのベンダー認証をチェックする。
 * Claude の個人サブスクリプション（claude login）は単一利用者前提なので、
 * 複数ユーザーがトリガーする可能性のある CI/CD 環境では Anthropic API キー
 * （または Bedrock / Vertex AI 連携）を必須とする。
 */
export function assertVendorAuthForCi(
  config: Pick<WorkflowConfig, 'aiVendor'>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const inCi = env['GITHUB_ACTIONS'] === 'true' || env['CI'] === 'true';
  if (!inCi) return;

  if (config.aiVendor === 'claude') {
    const hasApiKey = isPresent(env['ANTHROPIC_API_KEY']);
    const hasBedrock = env['CLAUDE_CODE_USE_BEDROCK'] === '1' || env['CLAUDE_CODE_USE_BEDROCK'] === 'true';
    const hasVertex = env['CLAUDE_CODE_USE_VERTEX'] === '1' || env['CLAUDE_CODE_USE_VERTEX'] === 'true';
    if (!hasApiKey && !hasBedrock && !hasVertex) {
      throw new WorkflowError(
        'aiVendor "claude" を CI で利用する場合は ANTHROPIC_API_KEY 環境変数（または CLAUDE_CODE_USE_BEDROCK / CLAUDE_CODE_USE_VERTEX）の設定が必要です。' +
          ' Claude の個人サブスクリプション（claude login）はローカル開発専用であり、複数ユーザーが共用する CI での利用は規約上認められていません。' +
          ' 詳細: docs/workflow-usage.md',
        'ai-service',
      );
    }
  }
}

export function createAIService(
  config: Pick<WorkflowConfig, 'aiVendor' | 'aiCommand' | 'aiTimeout'>,
  logger?: ILogger,
): IAIService {
  assertVendorAuthForCi(config);
  return new CliAIService(resolveAiCommand(config), config.aiTimeout, logger);
}
