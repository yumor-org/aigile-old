import type { IIssueGateway } from '../ports/IIssueGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import type { TaskPlan, PlannedTask } from '../../domain/entities/TaskPlan.js';

export interface CreatedTaskIssue {
  number: number;
  title: string;
}

export class CreateTaskIssuesUseCase {
  private static readonly READY_LABEL = 'aigile:task:status:ready';
  private static readonly TASK_LABEL = 'aigile:issue:type:task';

  constructor(
    private readonly issueGateway: IIssueGateway,
    private readonly logger: ILogger,
  ) {}

  async execute(
    storyIssueNumber: number,
    plan: TaskPlan,
    dryRun: boolean,
  ): Promise<CreatedTaskIssue[]> {
    if (dryRun) {
      this.logger.info(
        '--dry-run: Task Issue は作成されません。以下の Task Issue が作成される予定です:',
      );
      for (const [i, task] of plan.tasks.entries()) {
        this.logger.info(`  [${i + 1}/${plan.tasks.length}] ${task.title}`);
        this.logger.info(`    概要: ${task.summary}`);
      }
      return plan.tasks.map((t, i) => ({ number: -(i + 1), title: t.title }));
    }

    const existingSubIssues = await this.issueGateway.listSubIssues(storyIssueNumber);
    const existingTitles = new Set(existingSubIssues.map((i) => i.title));

    const created: CreatedTaskIssue[] = [];

    for (const [i, task] of plan.tasks.entries()) {
      if (existingTitles.has(task.title)) {
        this.logger.info(`  [${i + 1}/${plan.tasks.length}] スキップ (既存): "${task.title}"`);
        const existing = existingSubIssues.find((s) => s.title === task.title);
        if (existing) {
          created.push({ number: existing.number, title: existing.title });
        }
        continue;
      }

      this.logger.info(`  [${i + 1}/${plan.tasks.length}] Creating: "${task.title}"...`);
      const body = this.buildIssueBody(task, storyIssueNumber);
      const result = await this.issueGateway.createSubIssue(storyIssueNumber, task.title, body, [
        CreateTaskIssuesUseCase.TASK_LABEL,
        CreateTaskIssuesUseCase.READY_LABEL,
      ]);
      this.logger.info(`    → Created #${result.number}: "${task.title}"`);
      created.push({ number: result.number, title: task.title });
    }

    return created;
  }

  private buildIssueBody(task: PlannedTask, storyIssueNumber: number): string {
    const requirements = task.requirements.map((r) => `- ${r}`).join('\n');
    const completionCriteria = task.completionCriteria.map((c) => `- [ ] ${c}`).join('\n');
    const technicalContext = task.technicalContext || 'なし';

    return [
      `### タスク概要\n\n${task.summary}`,
      `### 要件\n\n${requirements}`,
      `### 技術コンテキスト\n\n${technicalContext}`,
      `### タスク完了条件\n\n${completionCriteria}`,
      `### 親ストーリー Issue 番号\n\n#${storyIssueNumber}`,
    ].join('\n\n');
  }
}
