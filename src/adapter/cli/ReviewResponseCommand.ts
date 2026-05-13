import { parseArgs } from 'node:util';
import { createReviewResponseWorkflow } from '../../composition.js';
import { loadConfig } from '../config/WorkflowConfig.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { prepareGitHubAppAuthentication } from '../../infrastructure/github/GitHubAppAuth.js';

export async function runReviewResponseCli(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      'ai-timeout': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    printReviewResponseUsage();
    process.exit(0);
  }

  const prNumberRaw = positionals[0];
  if (!prNumberRaw) {
    console.error('Error: PR 番号を指定してください。');
    printReviewResponseUsage();
    process.exit(1);
  }

  const prNumber = parseInt(prNumberRaw, 10);
  if (!Number.isInteger(prNumber) || prNumber <= 0) {
    console.error(`Error: Invalid PR number: ${prNumberRaw}`);
    process.exit(1);
  }

  const config = await loadConfig({
    aiTimeout: values['ai-timeout'] ? Number(values['ai-timeout']) : undefined,
  });

  try {
    await prepareGitHubAppAuthentication(config);
    const orchestrator = createReviewResponseWorkflow(config);
    await orchestrator.execute(prNumber, { dryRun: values['dry-run'] ?? false });
  } catch (error) {
    if (error instanceof WorkflowError) {
      console.error(`\nWorkflow error [${error.phase ?? 'unknown'}]: ${error.message}`);
    } else {
      console.error(
        `\nUnexpected error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    process.exit(1);
  }
}

function printReviewResponseUsage(): void {
  console.log(`
Usage:
  aigile review-response <pr-number> [options]

Options:
  --ai-timeout <ms>   AI timeout in ms (default: 1800000, env: AI_WORKFLOW_AI_TIMEOUT)
  --dry-run           Show planned actions without executing commits or comments
  -h, --help          Show this help message
`);
}
