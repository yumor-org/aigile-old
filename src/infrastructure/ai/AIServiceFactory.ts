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

export function createAIService(
  config: Pick<WorkflowConfig, 'aiVendor' | 'aiCommand' | 'aiTimeout'>,
  logger?: ILogger,
): IAIService {
  return new CliAIService(resolveAiCommand(config), config.aiTimeout, logger);
}
