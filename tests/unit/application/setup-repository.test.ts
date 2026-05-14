import { describe, it, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SetupRepositoryUseCase } from '../../../src/application/usecases/SetupRepositoryUseCase.js';

const silentLogger = {
  step: mock.fn(),
  info: mock.fn(),
  error: mock.fn(),
};

function makeGitGateway(overrides: {
  defaultBranch?: string;
  remoteBranchExists?: boolean;
  hasChangesInPaths?: boolean;
}) {
  return {
    getDefaultBranch: mock.fn(async () => overrides.defaultBranch ?? 'develop'),
    remoteBranchExists: mock.fn(async () => overrides.remoteBranchExists ?? true),
    checkoutAndPullBranch: mock.fn(async () => {}),
    checkoutNewBranchFromRemote: mock.fn(async () => {}),
    createBranch: mock.fn(async () => {}),
    hasChanges: mock.fn(async () => false),
    hasChangesInPaths: mock.fn(async () => overrides.hasChangesInPaths ?? false),
    diffStat: mock.fn(async () => ''),
    diffStatAgainstBase: mock.fn(async () => ''),
    diffAgainstBase: mock.fn(async () => ''),
    commitAll: mock.fn(async () => ''),
    commitPaths: mock.fn(async () => {}),
    push: mock.fn(async () => {}),
    pushBranch: mock.fn(async () => {}),
    getRepoStructure: mock.fn(async () => ''),
  };
}

function makeLabelGateway(alreadyExists = false) {
  return {
    createLabel: mock.fn(async () => !alreadyExists),
  };
}

function makePrGateway() {
  return {
    create: mock.fn(async () => ({ url: 'https://github.com/test/repo/pull/1', number: 1 })),
  };
}

function makeSecretGateway() {
  return {
    setRepoSecret: mock.fn(async () => {}),
  };
}

describe('SetupRepositoryUseCase', () => {
  let tmpDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tmpDir = await mkdtemp(join(tmpdir(), 'setup-test-'));
    process.chdir(tmpDir);
    // テンプレートディレクトリを作成
    await mkdir(join(tmpDir, 'templates', 'ISSUE_TEMPLATE'), { recursive: true });
    await mkdir(join(tmpDir, 'templates', 'PULL_REQUEST_TEMPLATE'), { recursive: true });
    await mkdir(join(tmpDir, 'templates', 'workflows'), { recursive: true });
    await writeFile(join(tmpDir, 'templates', 'ISSUE_TEMPLATE', 'task-issue.yml'), '');
    await writeFile(join(tmpDir, 'templates', 'ISSUE_TEMPLATE', 'story-issue.yml'), '');
    await writeFile(join(tmpDir, 'templates', 'PULL_REQUEST_TEMPLATE', 'task.md'), '');
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'ci-for-aigile.yml'),
      'name: ci-for-aigile\non:\n  pull_request:\n    types: [opened, synchronize]\njobs:\n  placeholder:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Placeholder CI (intentionally fails)\n        run: |\n          exit 1\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-task.yml'),
      'name: aigile - Task Workflow\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-decompose.yml'),
      'name: aigile - Decompose Story\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-organize-requirements.yml'),
      'name: aigile - Organize Requirements\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-organize-specifications.yml'),
      'name: aigile - Organize Specifications\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-consider-architecture.yml'),
      'name: aigile - Consider Architecture\n',
    );
    await writeFile(
      join(tmpDir, 'templates', 'workflows', 'aigile-review-response.yml'),
      'name: aigile - Review Response\n',
    );
    await mkdir(join(tmpDir, 'templates', 'actions', 'aigile-setup-gh'), { recursive: true });
    await writeFile(
      join(tmpDir, 'templates', 'actions', 'aigile-setup-gh', 'action.yml'),
      'name: aigile setup gh\n',
    );
    silentLogger.info.mock.resetCalls();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(tmpDir, { recursive: true, force: true });
  });

  describe('resolveBaseBranch', () => {
    it('uses default branch when baseBranch is not specified', async () => {
      const gitGateway = makeGitGateway({ defaultBranch: 'develop', hasChangesInPaths: false });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: undefined },
      );

      await useCase.execute();

      assert.equal(gitGateway.getDefaultBranch.mock.callCount(), 1);
      // baseBranch のログで develop が使われていること
      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(infoMessages.some((m: string) => m.includes('baseBranch: develop')));
      assert.ok(infoMessages.some((m: string) => m.includes('未指定')));
    });

    it('falls back to default branch when specified baseBranch does not exist on remote', async () => {
      const gitGateway = makeGitGateway({
        defaultBranch: 'develop',
        remoteBranchExists: false,
        hasChangesInPaths: false,
      });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'nonexistent-branch' },
      );

      await useCase.execute();

      assert.equal(gitGateway.remoteBranchExists.mock.callCount(), 1);
      const remoteBranchCall = gitGateway.remoteBranchExists.mock.calls[0] as unknown as {
        arguments: string[];
      };
      assert.equal(remoteBranchCall.arguments[0], 'nonexistent-branch');
      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(infoMessages.some((m: string) => m.includes('baseBranch: develop')));
      assert.ok(infoMessages.some((m: string) => m.includes('存在しません')));
    });

    it('uses specified baseBranch when it exists on remote', async () => {
      const gitGateway = makeGitGateway({
        defaultBranch: 'develop',
        remoteBranchExists: true,
        hasChangesInPaths: false,
      });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(infoMessages.some((m: string) => m.includes('baseBranch: develop')));
      // Warning が出ていないこと
      assert.ok(!infoMessages.some((m: string) => m.includes('未指定')));
      assert.ok(!infoMessages.some((m: string) => m.includes('存在しません')));
    });
  });

  describe('setupLabels', () => {
    it('calls labelGateway.createLabel for each label', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const labelGateway = makeLabelGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        labelGateway as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      // 16 labels defined in the use case (3 task status + 4 priority + 7 story status + 2 type)
      assert.equal(labelGateway.createLabel.mock.callCount(), 16);
    });

    it('logs skip for already existing labels', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const labelGateway = makeLabelGateway(true); // all labels already exist
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        labelGateway as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      const skipMessages = infoMessages.filter((m: string) => m.includes('スキップ'));
      assert.ok(skipMessages.length >= 16);
    });
  });

  describe('setupFilesAndCreatePR', () => {
    it('skips PR creation when there are no changes', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const prGateway = makePrGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        prGateway as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      assert.equal(prGateway.create.mock.callCount(), 0);
      // checkout is always called (before file creation)
      assert.equal(gitGateway.checkoutNewBranchFromRemote.mock.callCount(), 1);
    });

    it('creates PR when there are changes', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: true });
      const prGateway = makePrGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        prGateway as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      assert.equal(gitGateway.checkoutNewBranchFromRemote.mock.callCount(), 1);
      const checkoutCall = gitGateway.checkoutNewBranchFromRemote.mock.calls[0] as unknown as {
        arguments: string[];
      };
      assert.equal(checkoutCall.arguments[0], 'feat/aigile-setup');
      assert.equal(checkoutCall.arguments[1], 'develop');

      assert.equal(gitGateway.commitPaths.mock.callCount(), 1);
      assert.equal(gitGateway.pushBranch.mock.callCount(), 1);

      assert.equal(prGateway.create.mock.callCount(), 1);
      const prCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ base: string; head: string }];
      };
      assert.equal(prCall.arguments[0].base, 'develop');
      assert.equal(prCall.arguments[0].head, 'feat/aigile-setup');
    });

    it('creates PR against default branch when baseBranch is not specified', async () => {
      const gitGateway = makeGitGateway({
        defaultBranch: 'develop',
        hasChangesInPaths: true,
      });
      const prGateway = makePrGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        prGateway as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: undefined },
      );

      await useCase.execute();

      const checkoutCall = gitGateway.checkoutNewBranchFromRemote.mock.calls[0] as unknown as {
        arguments: string[];
      };
      assert.equal(checkoutCall.arguments[1], 'develop');

      const prCall = prGateway.create.mock.calls[0] as unknown as {
        arguments: [{ base: string }];
      };
      assert.equal(prCall.arguments[0].base, 'develop');
    });

    it('creates all workflow files when they do not exist', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const { readFile: readFileNode } = await import('node:fs/promises');

      // ci-for-aigile.yml: placeholder CI
      const ciWorkflowContent = await readFileNode(
        join(tmpDir, '.github/workflows/ci-for-aigile.yml'),
        'utf-8',
      );
      assert.ok(ciWorkflowContent.includes('exit 1'), 'CI workflow should always fail');
      assert.ok(ciWorkflowContent.includes('pull_request'), 'CI workflow should trigger on pull_request');

      // aigile workflow files
      const aigileWorkflows = [
        'aigile-task.yml',
        'aigile-decompose.yml',
        'aigile-organize-requirements.yml',
        'aigile-organize-specifications.yml',
        'aigile-consider-architecture.yml',
        'aigile-review-response.yml',
      ];
      for (const wf of aigileWorkflows) {
        const content = await readFileNode(join(tmpDir, `.github/workflows/${wf}`), 'utf-8');
        assert.ok(content.length > 0, `${wf} should be created`);
      }

      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(
        infoMessages.some((m: string) => m.includes('ci-for-aigile.yml') && !m.includes('スキップ')),
        'should log CI workflow creation',
      );
    });

    it('creates aigile workflow files even when ci-for-aigile.yml already exists', async () => {
      const workflowsDir = join(tmpDir, '.github/workflows');
      await mkdir(workflowsDir, { recursive: true });
      const existingCiContent = '# existing ci workflow\n';
      await writeFile(join(workflowsDir, 'ci-for-aigile.yml'), existingCiContent, 'utf-8');

      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const { readFile: readFileNode } = await import('node:fs/promises');

      // ci-for-aigile.yml should not be overwritten
      const ciContent = await readFileNode(join(workflowsDir, 'ci-for-aigile.yml'), 'utf-8');
      assert.equal(ciContent, existingCiContent, 'existing CI workflow should not be modified');

      // aigile workflow files should still be created
      for (const wf of ['aigile-task.yml', 'aigile-decompose.yml', 'aigile-organize-requirements.yml', 'aigile-organize-specifications.yml', 'aigile-consider-architecture.yml', 'aigile-review-response.yml']) {
        const content = await readFileNode(join(workflowsDir, wf), 'utf-8');
        assert.ok(content.length > 0, `${wf} should be created`);
      }

      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(
        infoMessages.some((m: string) => m.includes('スキップ') && m.includes('ci-for-aigile.yml')),
        'should log CI workflow skip',
      );
      assert.ok(
        infoMessages.some((m: string) => m.includes('aigile-task.yml') && !m.includes('スキップ')),
        'should log aigile-task.yml creation',
      );
    });

    it('skips individual aigile workflow files that already exist', async () => {
      const workflowsDir = join(tmpDir, '.github/workflows');
      await mkdir(workflowsDir, { recursive: true });
      const existingTaskContent = '# existing aigile-task workflow\n';
      await writeFile(join(workflowsDir, 'aigile-task.yml'), existingTaskContent, 'utf-8');

      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const { readFile: readFileNode } = await import('node:fs/promises');

      // aigile-task.yml should not be overwritten
      const taskContent = await readFileNode(join(workflowsDir, 'aigile-task.yml'), 'utf-8');
      assert.equal(taskContent, existingTaskContent, 'existing aigile-task.yml should not be modified');

      // other aigile workflow files should be created
      const decompose = await readFileNode(join(workflowsDir, 'aigile-decompose.yml'), 'utf-8');
      assert.ok(decompose.length > 0, 'aigile-decompose.yml should be created');

      const infoMessages = silentLogger.info.mock.calls.map(
        (c: { arguments: string[] }) => c.arguments[0],
      );
      assert.ok(
        infoMessages.some((m: string) => m.includes('スキップ') && m.includes('aigile-task.yml')),
        'should log aigile-task.yml skip',
      );
    });

    it('creates config.json with ci-for-aigile in mergeGate when it does not exist', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        makeSecretGateway() as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      const { readFile: readFileNode } = await import('node:fs/promises');
      const configContent = await readFileNode(join(tmpDir, '.aigile/config.json'), 'utf-8');
      const config = JSON.parse(configContent) as {
        autoMerge: { enabled: boolean; mergeGate: Array<{ type: string; workflowName?: string }> };
      };
      assert.equal(config.autoMerge.enabled, true);
      const mergeGate = config.autoMerge.mergeGate;
      assert.ok(
        mergeGate.some((g) => g.type === 'ai-review'),
        'mergeGate should include ai-review',
      );
      assert.ok(
        mergeGate.some((g) => g.type === 'workflow' && g.workflowName === 'ci-for-aigile'),
        'mergeGate should include ci-for-aigile workflow gate',
      );
    });
  });

  describe('githubApp setup', () => {
    it('does not call setRepoSecret and omits githubApp block when githubApp is not provided', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 0);

      const { readFile: readFileNode } = await import('node:fs/promises');
      const configContent = await readFileNode(join(tmpDir, '.aigile/config.json'), 'utf-8');
      const config = JSON.parse(configContent) as { githubApp?: unknown };
      assert.equal(config.githubApp, undefined);
    });

    it('calls setRepoSecret and writes githubApp block when githubApp is provided', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        {
          templatesDir: join(tmpDir, 'templates'),
          baseBranch: 'develop',
          githubApp: {
            appId: '12345',
            installationId: '67890',
            privateKeyPemContent: '-----BEGIN RSA PRIVATE KEY-----\ndummy\n-----END RSA PRIVATE KEY-----\n',
          },
        },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 1);
      const setSecretCall = secretGateway.setRepoSecret.mock.calls[0] as unknown as {
        arguments: [string, string];
      };
      assert.equal(setSecretCall.arguments[0], 'AIGILE_GITHUB_APP_PRIVATE_KEY');
      assert.ok(setSecretCall.arguments[1].includes('-----BEGIN'));

      const { readFile: readFileNode } = await import('node:fs/promises');
      const configContent = await readFileNode(join(tmpDir, '.aigile/config.json'), 'utf-8');
      const config = JSON.parse(configContent) as {
        githubApp?: { appId: string; installationId: string; privateKeyRef: string };
      };
      assert.equal(config.githubApp?.appId, '12345');
      assert.equal(config.githubApp?.installationId, '67890');
      assert.equal(
        config.githubApp?.privateKeyRef,
        'github-secret:AIGILE_GITHUB_APP_PRIVATE_KEY',
      );
    });

    it('registers ANTHROPIC_API_KEY secret when anthropicApiKey is provided', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        {
          templatesDir: join(tmpDir, 'templates'),
          baseBranch: 'develop',
          anthropicApiKey: 'sk-ant-test-key',
        },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 1);
      const setSecretCall = secretGateway.setRepoSecret.mock.calls[0] as unknown as {
        arguments: [string, string];
      };
      assert.equal(setSecretCall.arguments[0], 'ANTHROPIC_API_KEY');
      assert.equal(setSecretCall.arguments[1], 'sk-ant-test-key');
    });

    it('does not register ANTHROPIC_API_KEY secret when anthropicApiKey is undefined', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        { templatesDir: join(tmpDir, 'templates'), baseBranch: 'develop' },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 0);
    });

    it('registers both GitHub App private key and ANTHROPIC_API_KEY when both are provided', async () => {
      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        {
          templatesDir: join(tmpDir, 'templates'),
          baseBranch: 'develop',
          githubApp: {
            appId: '12345',
            installationId: '67890',
            privateKeyPemContent: '-----BEGIN RSA PRIVATE KEY-----\ndummy\n-----END RSA PRIVATE KEY-----\n',
          },
          anthropicApiKey: 'sk-ant-test-key',
        },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 2);
      const calls = secretGateway.setRepoSecret.mock.calls as unknown as Array<{
        arguments: [string, string];
      }>;
      const names = calls.map((c) => c.arguments[0]).sort();
      assert.deepEqual(names, ['ANTHROPIC_API_KEY', 'AIGILE_GITHUB_APP_PRIVATE_KEY'].sort());
    });

    it('still calls setRepoSecret when config.json already exists', async () => {
      const configDir = join(tmpDir, '.aigile');
      await mkdir(configDir, { recursive: true });
      await writeFile(
        join(configDir, 'config.json'),
        JSON.stringify({ baseBranch: 'develop' }) + '\n',
        'utf-8',
      );

      const gitGateway = makeGitGateway({ hasChangesInPaths: false });
      const secretGateway = makeSecretGateway();
      const useCase = new SetupRepositoryUseCase(
        gitGateway as never,
        makeLabelGateway() as never,
        makePrGateway() as never,
        secretGateway as never,
        silentLogger,
        {
          templatesDir: join(tmpDir, 'templates'),
          baseBranch: 'develop',
          githubApp: {
            appId: '12345',
            installationId: '67890',
            privateKeyPemContent: '-----BEGIN RSA PRIVATE KEY-----\ndummy\n-----END RSA PRIVATE KEY-----\n',
          },
        },
      );

      await useCase.execute();

      assert.equal(secretGateway.setRepoSecret.mock.callCount(), 1);
    });
  });
});
