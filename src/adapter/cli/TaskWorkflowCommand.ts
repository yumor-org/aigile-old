import { parseArgs } from 'node:util';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { createWorkflow, createSetupWorkflow } from '../../composition.js';
import type { GitHubAppSetupInputs } from '../../application/usecases/SetupRepositoryUseCase.js';
import { loadConfig } from '../config/WorkflowConfig.js';
import { IssueNumber } from '../../domain/value-objects/IssueNumber.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { PickNextIssueUseCase } from '../../application/usecases/PickNextIssueUseCase.js';
import { GhCliIssueGateway } from '../../infrastructure/github/GhCliIssueGateway.js';
import { prepareGitHubAppAuthentication } from '../../infrastructure/github/GitHubAppAuth.js';
import { ConsoleLogger } from '../../infrastructure/logger/ConsoleLogger.js';
import { runDecomposeCli } from './DecomposeCommand.js';
import { runOrganizeRequirementsCli } from './OrganizeRequirementsCommand.js';
import { runOrganizeSpecificationsCli } from './OrganizeSpecificationsCommand.js';
import { runConsiderArchitectureCli } from './ConsiderArchitectureCommand.js';
import { runReviewResponseCli } from './ReviewResponseCommand.js';

export async function runCli(argv: string[]): Promise<void> {
  const subcommand = argv[0];

  if (!subcommand || subcommand === '--help' || subcommand === '-h') {
    printUsage();
    process.exit(subcommand ? 0 : 1);
  }

  if (subcommand === 'decompose') {
    await runDecomposeCli(argv.slice(1));
    return;
  }

  if (subcommand === 'organize-requirements') {
    await runOrganizeRequirementsCli(argv.slice(1));
    return;
  }

  if (subcommand === 'organize-specifications') {
    await runOrganizeSpecificationsCli(argv.slice(1));
    return;
  }

  if (subcommand === 'consider-architecture') {
    await runConsiderArchitectureCli(argv.slice(1));
    return;
  }

  if (subcommand === 'review-response') {
    await runReviewResponseCli(argv.slice(1));
    return;
  }

  if (subcommand !== 'task' && subcommand !== 'setup-for-github-repository') {
    console.error(`Unknown command: ${subcommand}`);
    printUsage();
    process.exit(1);
  }

  if (subcommand === 'setup-for-github-repository') {
    const { values: setupValues } = parseArgs({
      args: argv.slice(1),
      options: {
        'base-branch': { type: 'string' },
        'app-id': { type: 'string' },
        'installation-id': { type: 'string' },
        'private-key-path': { type: 'string' },
        'skip-github-app': { type: 'boolean', default: false },
        'anthropic-api-key': { type: 'string' },
        'skip-anthropic-api-key': { type: 'boolean', default: false },
        'non-interactive': { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: false,
    });
    if (setupValues.help) {
      printUsage();
      process.exit(0);
    }
    const nonInteractive = setupValues['non-interactive'] ?? false;
    const githubApp = setupValues['skip-github-app']
      ? undefined
      : await collectGitHubAppInputs({
          appId: setupValues['app-id'] ?? process.env['AIGILE_GITHUB_APP_ID'],
          installationId:
            setupValues['installation-id'] ?? process.env['AIGILE_GITHUB_INSTALLATION_ID'],
          privateKeyPath:
            setupValues['private-key-path'] ??
            process.env['AIGILE_GITHUB_APP_PRIVATE_KEY_PATH'],
          nonInteractive,
        });
    const anthropicApiKey = setupValues['skip-anthropic-api-key']
      ? undefined
      : await collectAnthropicApiKey({
          apiKey:
            setupValues['anthropic-api-key'] ?? process.env['AIGILE_ANTHROPIC_API_KEY'],
          nonInteractive,
        });
    const setupUseCase = createSetupWorkflow(
      setupValues['base-branch'] ?? undefined,
      githubApp,
      anthropicApiKey,
    );
    await setupUseCase.execute();
    return;
  }

  const { values, positionals } = parseArgs({
    args: argv.slice(1),
    options: {
      'ai-timeout': { type: 'string' },
      'base-branch': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    allowPositionals: true,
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

    const issueNumberRaw = positionals[0];
    let issueNumber: IssueNumber;

    if (issueNumberRaw) {
      issueNumber = IssueNumber.create(parseInt(issueNumberRaw, 10));
    } else {
      const logger = new ConsoleLogger();
      const issueGateway = new GhCliIssueGateway();
      const pickNext = new PickNextIssueUseCase(issueGateway, logger, config.labels.ready);
      const picked = await pickNext.execute();
      if (!picked) {
        console.log('No ready issues found. Nothing to do.');
        process.exit(0);
      }
      if (values['dry-run']) {
        console.log(`Next issue: #${picked.number} "${picked.title}"`);
        process.exit(0);
      }
      issueNumber = IssueNumber.create(picked.number);
    }

    const orchestrator = createWorkflow(config, issueNumber.value);
    await orchestrator.execute(issueNumber);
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
aigile - AI-powered software development workflow

Usage:
  aigile task [issueNumber] [options]
  aigile decompose <storyIssueNumber> [options]
  aigile organize-requirements [options]
  aigile organize-specifications [options]
  aigile consider-architecture [options]
  aigile review-response <pr-number> [options]
  aigile setup-for-github-repository [--base-branch <branch>]

Commands:
  task                          Run task workflow (auto-picks highest priority ready issue if no number given)
  decompose                     Decompose a Story Issue into Task Sub-Issues using AI
  organize-requirements         Organize L1 requirements from all open Story Issues and create a PR for review
  organize-specifications       Organize L2 specifications from L1 requirement docs and create a PR for review
  consider-architecture         Consider L3 architecture from L2 specification docs and create a PR for review
  review-response               Respond to PR review comments using AI
  setup-for-github-repository   Set up a GitHub repository for aigile
                                (creates labels, copies Issue/PR templates, creates config file)

Options (task):
  --ai-timeout <ms>      AI timeout in ms (default: 600000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              Show which issue would be picked without executing
  -h, --help             Show this help message

Options (decompose):
  --ai-timeout <ms>      AI timeout in ms (default: 600000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              Show planned Task Issues without creating them
  -h, --help             Show this help message

Options (organize-requirements):
  --reviewer <login>     GitHub ユーザー名（プロダクトオーナー）にレビュー依頼
  --ai-timeout <ms>      AI timeout in ms (default: 1800000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              Show target Story Issues without executing
  -h, --help             Show this help message

Options (organize-specifications):
  --reviewer <login>     GitHub ユーザー名（プロダクトオーナー）にレビュー依頼
  --ai-timeout <ms>      AI timeout in ms (default: 1800000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              実行内容を表示して終了（変更・PR 作成なし）
  -h, --help             Show this help message

Options (consider-architecture):
  --reviewer <login>     GitHub ユーザー名（プロダクトオーナー）にレビュー依頼
  --ai-timeout <ms>      AI timeout in ms (default: 1800000)
  --base-branch <branch> Base branch (default: "develop")
  --dry-run              実行内容を表示して終了（変更・PR 作成なし）
  -h, --help             Show this help message

Options (review-response):
  --ai-timeout <ms>      AI timeout in ms (default: 1800000, env: AI_WORKFLOW_AI_TIMEOUT)
  --dry-run              Show planned actions without executing commits or comments
  -h, --help             Show this help message

Options (setup-for-github-repository):
  --base-branch <branch>          Base branch to write into .aigile/config.json (default: remote default branch)
  --app-id <id>                   GitHub App ID (env: AIGILE_GITHUB_APP_ID)
  --installation-id <id>          GitHub App Installation ID (env: AIGILE_GITHUB_INSTALLATION_ID)
  --private-key-path <path>       Path to GitHub App private key PEM (env: AIGILE_GITHUB_APP_PRIVATE_KEY_PATH)
  --skip-github-app               Skip GitHub App setup (do not write githubApp block / do not register secret)
  --anthropic-api-key <key>       Anthropic API key to register as ANTHROPIC_API_KEY secret (env: AIGILE_ANTHROPIC_API_KEY)
  --skip-anthropic-api-key        Skip prompting/registering ANTHROPIC_API_KEY secret
  --non-interactive               Fail instead of prompting when GitHub App values are missing
                                  (Anthropic API key is skipped silently in this mode if not provided)
  -h, --help                      Show this help message
`);
}

async function collectAnthropicApiKey(input: {
  apiKey?: string;
  nonInteractive: boolean;
}): Promise<string | undefined> {
  const trimmed = input.apiKey?.trim();
  if (trimmed) return trimmed;
  if (input.nonInteractive) return undefined;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (
      await rl.question('Anthropic API Key (空欄で登録をスキップ): ')
    ).trim();
    return answer || undefined;
  } finally {
    rl.close();
  }
}

async function collectGitHubAppInputs(input: {
  appId?: string;
  installationId?: string;
  privateKeyPath?: string;
  nonInteractive: boolean;
}): Promise<GitHubAppSetupInputs> {
  const appId = await resolveValue('GitHub App ID', input.appId, input.nonInteractive);
  const installationId = await resolveValue(
    'GitHub App Installation ID',
    input.installationId,
    input.nonInteractive,
  );
  const privateKeyPath = await resolveValue(
    'Path to GitHub App private key PEM',
    input.privateKeyPath,
    input.nonInteractive,
  );
  const privateKeyPemContent = await readFile(privateKeyPath, 'utf-8');
  if (!privateKeyPemContent.includes('-----BEGIN')) {
    throw new Error(
      `Private key file does not appear to be a PEM (missing "-----BEGIN" header): ${privateKeyPath}`,
    );
  }
  return { appId, installationId, privateKeyPemContent };
}

async function resolveValue(
  label: string,
  current: string | undefined,
  nonInteractive: boolean,
): Promise<string> {
  if (current && current.trim().length > 0) return current.trim();
  if (nonInteractive) {
    throw new Error(`${label} is required (provide via flag or env in --non-interactive mode)`);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${label}: `)).trim();
    if (!answer) throw new Error(`${label} is required`);
    return answer;
  } finally {
    rl.close();
  }
}
