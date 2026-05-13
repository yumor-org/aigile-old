import { parseArgs } from 'node:util';
import { createOrganizeRequirementsWorkflow } from '../../composition.js';
import { loadConfig } from '../config/WorkflowConfig.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { prepareGitHubAppAuthentication } from '../../infrastructure/github/GitHubAppAuth.js';

export async function runOrganizeRequirementsCli(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      'ai-timeout': { type: 'string' },
      'base-branch': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      reviewer: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    printUsage();
    process.exit(0);
  }

  const config = await loadConfig({
    aiTimeout: values['ai-timeout'] ? Number(values['ai-timeout']) : undefined,
    baseBranch: values['base-branch'] ?? undefined,
  });

  try {
    await prepareGitHubAppAuthentication(config);
    const orchestrator = createOrganizeRequirementsWorkflow(config);
    await orchestrator.execute({
      dryRun: values['dry-run'] ?? false,
      reviewer: values['reviewer'] ?? undefined,
    });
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

function printUsage(): void {
  console.log(`
Usage:
  aigile organize-requirements [options]

Options:
  --reviewer <github-login>  GitHub ユーザー名（プロダクトオーナー）にレビュー依頼
  --ai-timeout <ms>          AI timeout in ms (default: 1800000)
  --base-branch <branch>     Base branch (default: "develop")
  --dry-run                  対象 Story Issue を表示して終了（変更・PR 作成なし）
  -h, --help                 Show this help message
`);
}
