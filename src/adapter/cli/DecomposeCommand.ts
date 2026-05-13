import { parseArgs } from 'node:util';
import { createDecomposeWorkflow } from '../../composition.js';
import { loadConfig } from '../config/WorkflowConfig.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { prepareGitHubAppAuthentication } from '../../infrastructure/github/GitHubAppAuth.js';

export async function runDecomposeCli(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      'ai-timeout': { type: 'string' },
      'base-branch': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    printDecomposeUsage();
    process.exit(0);
  }

  const storyIssueRaw = positionals[0];
  if (!storyIssueRaw) {
    console.error('Error: Story Issue 番号を指定してください。');
    printDecomposeUsage();
    process.exit(1);
  }

  const storyIssueNumber = parseInt(storyIssueRaw, 10);
  if (!Number.isInteger(storyIssueNumber) || storyIssueNumber <= 0) {
    console.error(`Error: Invalid story issue number: ${storyIssueRaw}`);
    process.exit(1);
  }

  const config = await loadConfig({
    aiTimeout: values['ai-timeout'] ? Number(values['ai-timeout']) : undefined,
    baseBranch: values['base-branch'] ?? undefined,
  });

  try {
    await prepareGitHubAppAuthentication(config);
    const orchestrator = createDecomposeWorkflow(config);
    await orchestrator.execute(storyIssueNumber, { dryRun: values['dry-run'] ?? false });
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

function printDecomposeUsage(): void {
  console.log(`
Usage:
  aigile decompose <story-issue-number> [options]

Options:
  --ai-timeout <ms>      AI timeout in ms (default: 600000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              Show planned Task Issues without creating them
  -h, --help             Show this help message
`);
}
