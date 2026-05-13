import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TaskWorkflowOrchestrator } from './application/TaskWorkflowOrchestrator.js';
import { DecomposeStoryOrchestrator } from './application/DecomposeStoryOrchestrator.js';
import { OrganizeRequirementsOrchestrator } from './application/OrganizeRequirementsOrchestrator.js';
import { OrganizeSpecificationsOrchestrator } from './application/OrganizeSpecificationsOrchestrator.js';
import { ConsiderArchitectureOrchestrator } from './application/ConsiderArchitectureOrchestrator.js';
import { ReviewResponseOrchestrator } from './application/ReviewResponseOrchestrator.js';
import { ParseIssueUseCase } from './application/usecases/ParseIssueUseCase.js';
import { DesignAndImplementUseCase } from './application/usecases/DesignAndImplementUseCase.js';
import { ReviewUseCase } from './application/usecases/ReviewUseCase.js';
import { CreatePullRequestUseCase } from './application/usecases/CreatePullRequestUseCase.js';
import { AutoMergePullRequestUseCase } from './application/usecases/AutoMergePullRequestUseCase.js';
import {
  SetupRepositoryUseCase,
  type GitHubAppSetupInputs,
} from './application/usecases/SetupRepositoryUseCase.js';
import { FetchStoryUseCase } from './application/usecases/FetchStoryUseCase.js';
import { CollectRelatedDocsUseCase } from './application/usecases/CollectRelatedDocsUseCase.js';
import { ValidateDocSufficiencyUseCase } from './application/usecases/ValidateDocSufficiencyUseCase.js';
import { PlanTasksUseCase } from './application/usecases/PlanTasksUseCase.js';
import { CreateTaskIssuesUseCase } from './application/usecases/CreateTaskIssuesUseCase.js';
import { OrganizeRequirementsUseCase } from './application/usecases/OrganizeRequirementsUseCase.js';
import { OrganizeSpecificationsUseCase } from './application/usecases/OrganizeSpecificationsUseCase.js';
import { ConsiderArchitectureUseCase } from './application/usecases/ConsiderArchitectureUseCase.js';
import { CollectReviewCommentsUseCase } from './application/usecases/CollectReviewCommentsUseCase.js';
import { CheckDuplicateProcessingUseCase } from './application/usecases/CheckDuplicateProcessingUseCase.js';
import { AnalyzeReviewCommentsUseCase } from './application/usecases/AnalyzeReviewCommentsUseCase.js';
import { ExecuteReviewResponseUseCase } from './application/usecases/ExecuteReviewResponseUseCase.js';
import { ReportReviewResponseUseCase } from './application/usecases/ReportReviewResponseUseCase.js';
import { GhCliIssueGateway } from './infrastructure/github/GhCliIssueGateway.js';
import { GhCliPullRequestGateway } from './infrastructure/github/GhCliPullRequestGateway.js';
import { GhCliLabelGateway } from './infrastructure/github/GhCliLabelGateway.js';
import { GhCliSecretGateway } from './infrastructure/github/GhCliSecretGateway.js';
import { GitCliGateway } from './infrastructure/git/GitCliGateway.js';
import { CliAIService } from './infrastructure/ai/CliAIService.js';
import { SimplePromptRenderer } from './infrastructure/prompt/SimplePromptRenderer.js';
import { FrontmatterDocCollector } from './infrastructure/docs/FrontmatterDocCollector.js';
import { TeeLogger } from './infrastructure/logger/TeeLogger.js';
import { ConsoleLogger } from './infrastructure/logger/ConsoleLogger.js';
import { MergeGateFactory } from './adapter/config/MergeGateFactory.js';
import type { WorkflowConfig } from './adapter/config/WorkflowConfig.js';

export function createWorkflow(
  config: WorkflowConfig,
  issueNumber: number,
): TaskWorkflowOrchestrator {
  const worklogPath = join(config.workingDir, '.aigile', 'worklog', `task_${issueNumber}.txt`);
  const logger = new TeeLogger(worklogPath);
  const issueGateway = new GhCliIssueGateway();
  const gitGateway = new GitCliGateway();
  const prGateway = new GhCliPullRequestGateway();
  // TODO: 将来的に GitHub Copilot 以外の AI Agent にも対応を検討する
  // gh copilot の非インタラクティブモード: -- -p でプロンプトを渡す
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  // プロンプトテンプレートはビルド時に dist/src/prompts/ にコピーされる
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));

  return new TaskWorkflowOrchestrator(
    new ParseIssueUseCase(issueGateway, logger, {
      ready: config.labels.ready,
      inProgress: config.labels.inProgress,
    }),
    new DesignAndImplementUseCase(gitGateway, aiService, promptRenderer, logger, {
      baseBranch: config.baseBranch,
      branchPrefix: config.branchPrefix,
      testCommand: config.testCommand,
      lintCommand: config.lintCommand,
      workingDir: config.workingDir,
    }),
    new ReviewUseCase(gitGateway, aiService, promptRenderer, logger, {
      baseBranch: config.baseBranch,
      workingDir: config.workingDir,
    }),
    new CreatePullRequestUseCase(
      prGateway,
      issueGateway,
      aiService,
      gitGateway,
      promptRenderer,
      logger,
      {
        baseBranch: config.baseBranch,
        workingDir: config.workingDir,
        labels: { inReview: config.labels.inReview },
      },
    ),
    new AutoMergePullRequestUseCase(
      prGateway,
      logger,
      { autoMerge: config.autoMerge },
      config.autoMerge?.mergeGate
        ? new MergeGateFactory(prGateway).create(config.autoMerge.mergeGate)
        : [],
    ),
    gitGateway,
    prGateway,
    logger,
  );
}

export function createSetupWorkflow(
  baseBranch?: string,
  githubApp?: GitHubAppSetupInputs,
): SetupRepositoryUseCase {
  const logger = new ConsoleLogger();
  const gitGateway = new GitCliGateway();
  const labelGateway = new GhCliLabelGateway();
  const prGateway = new GhCliPullRequestGateway();
  const secretGateway = new GhCliSecretGateway();
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const templatesDir = resolve(srcDir, 'templates');

  return new SetupRepositoryUseCase(
    gitGateway,
    labelGateway,
    prGateway,
    secretGateway,
    logger,
    {
      templatesDir,
      baseBranch,
      githubApp,
    },
  );
}

export function createDecomposeWorkflow(config: WorkflowConfig): DecomposeStoryOrchestrator {
  const logger = new ConsoleLogger();
  const issueGateway = new GhCliIssueGateway();
  const gitGateway = new GitCliGateway();
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));
  const docCollector = new FrontmatterDocCollector(config.workingDir);

  return new DecomposeStoryOrchestrator(
    new FetchStoryUseCase(issueGateway, logger),
    new CollectRelatedDocsUseCase(docCollector, logger),
    new ValidateDocSufficiencyUseCase(),
    new PlanTasksUseCase(aiService, promptRenderer, logger, { workingDir: config.workingDir }),
    new CreateTaskIssuesUseCase(issueGateway, logger),
    gitGateway,
    logger,
  );
}

export function createOrganizeRequirementsWorkflow(
  config: WorkflowConfig,
): OrganizeRequirementsOrchestrator {
  const logger = new ConsoleLogger();
  const issueGateway = new GhCliIssueGateway();
  const gitGateway = new GitCliGateway();
  const prGateway = new GhCliPullRequestGateway();
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));

  return new OrganizeRequirementsOrchestrator(
    issueGateway,
    gitGateway,
    prGateway,
    new OrganizeRequirementsUseCase(aiService, gitGateway, promptRenderer, logger, {
      workingDir: config.workingDir,
      baseBranch: config.baseBranch,
    }),
    logger,
    {
      baseBranch: config.baseBranch,
      storyLabel: 'aigile:issue:type:story',
      productOwner: config.productOwner,
    },
  );
}

export function createOrganizeSpecificationsWorkflow(
  config: WorkflowConfig,
): OrganizeSpecificationsOrchestrator {
  const logger = new ConsoleLogger();
  const gitGateway = new GitCliGateway();
  const prGateway = new GhCliPullRequestGateway();
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));

  return new OrganizeSpecificationsOrchestrator(
    gitGateway,
    prGateway,
    new OrganizeSpecificationsUseCase(aiService, gitGateway, promptRenderer, logger, {
      workingDir: config.workingDir,
      baseBranch: config.baseBranch,
    }),
    logger,
    {
      baseBranch: config.baseBranch,
      productOwner: config.productOwner,
    },
  );
}

export function createReviewResponseWorkflow(config: WorkflowConfig): ReviewResponseOrchestrator {
  const logger = new ConsoleLogger();
  const gitGateway = new GitCliGateway();
  const prGateway = new GhCliPullRequestGateway();
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));

  return new ReviewResponseOrchestrator(
    new CollectReviewCommentsUseCase(prGateway, logger, config.botAccount),
    new CheckDuplicateProcessingUseCase(prGateway, logger),
    new AnalyzeReviewCommentsUseCase(aiService, promptRenderer, logger, {
      workingDir: config.workingDir,
    }),
    new ExecuteReviewResponseUseCase(gitGateway, aiService, prGateway, promptRenderer, logger, {
      workingDir: config.workingDir,
    }),
    new ReportReviewResponseUseCase(prGateway, logger),
    prGateway,
    gitGateway,
    logger,
    { baseBranch: config.baseBranch },
  );
}

export function createConsiderArchitectureWorkflow(
  config: WorkflowConfig,
): ConsiderArchitectureOrchestrator {
  const logger = new ConsoleLogger();
  const gitGateway = new GitCliGateway();
  const prGateway = new GhCliPullRequestGateway();
  const aiService = new CliAIService(
    'gh copilot -- --allow-all-tools -p',
    config.aiTimeout,
    logger,
  );
  const srcDir = dirname(fileURLToPath(import.meta.url));
  const promptRenderer = new SimplePromptRenderer(resolve(srcDir, 'prompts'));

  return new ConsiderArchitectureOrchestrator(
    gitGateway,
    prGateway,
    new ConsiderArchitectureUseCase(aiService, gitGateway, promptRenderer, logger, {
      workingDir: config.workingDir,
      baseBranch: config.baseBranch,
    }),
    logger,
    {
      baseBranch: config.baseBranch,
      productOwner: config.productOwner,
    },
  );
}
