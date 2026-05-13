import type { FetchStoryUseCase } from './usecases/FetchStoryUseCase.js';
import type { CollectRelatedDocsUseCase } from './usecases/CollectRelatedDocsUseCase.js';
import type { ValidateDocSufficiencyUseCase } from './usecases/ValidateDocSufficiencyUseCase.js';
import type { PlanTasksUseCase } from './usecases/PlanTasksUseCase.js';
import type {
  CreateTaskIssuesUseCase,
  CreatedTaskIssue,
} from './usecases/CreateTaskIssuesUseCase.js';
import type { IGitGateway } from './ports/IGitGateway.js';
import type { ILogger } from './ports/ILogger.js';
import { WorkflowError } from '../domain/errors/WorkflowError.js';

export interface DecomposeOptions {
  dryRun: boolean;
}

export interface DecomposeResult {
  storyIssueNumber: number;
  createdTasks: CreatedTaskIssue[];
}

export class DecomposeStoryOrchestrator {
  constructor(
    private readonly fetchStory: FetchStoryUseCase,
    private readonly collectDocs: CollectRelatedDocsUseCase,
    private readonly validateDocs: ValidateDocSufficiencyUseCase,
    private readonly planTasks: PlanTasksUseCase,
    private readonly createTaskIssues: CreateTaskIssuesUseCase,
    private readonly gitGateway: IGitGateway,
    private readonly logger: ILogger,
  ) {}

  async execute(storyIssueNumber: number, options: DecomposeOptions): Promise<DecomposeResult> {
    this.logger.step('1/5', 'Story Issue 取得');
    const story = await this.fetchStory.execute(storyIssueNumber);
    this.logger.info(`Story: "${story.title}"`);

    this.logger.step('2/5', '関連ドキュメント収集');
    const docs = await this.collectDocs.execute(storyIssueNumber);

    this.logger.step('3/5', 'ドキュメント充足性チェック');
    const validation = this.validateDocs.execute(storyIssueNumber, docs);
    if (!validation.valid) {
      this.logger.error('ドキュメントが不足しています。以下の問題を解決してください:');
      for (const failure of validation.failures) {
        this.logger.error(`  問題: ${failure.message}`);
        this.logger.info(`  対処: ${failure.action}`);
      }
      throw new WorkflowError(
        `ドキュメント充足性チェック不合格: ${validation.failures.length} 件の問題があります`,
        'decompose',
      );
    }
    this.logger.info('ドキュメント充足性チェック: OK');

    this.logger.step('4/5', '実装計画立案 (AI)');
    const repoStructure = await this.gitGateway.getRepoStructure();
    const plan = await this.planTasks.execute(story, docs, repoStructure);
    this.logger.info(`${plan.tasks.length} 件のタスクが計画されました`);

    this.logger.step('5/5', 'Task Sub-Issue 作成');
    const createdTasks = await this.createTaskIssues.execute(
      storyIssueNumber,
      plan,
      options.dryRun,
    );

    if (!options.dryRun) {
      this.logger.info('\n作成された Task Issue:');
      for (const task of createdTasks) {
        this.logger.info(`  #${task.number}: ${task.title}`);
      }
    }

    return { storyIssueNumber, createdTasks };
  }
}
