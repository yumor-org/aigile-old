import type { IAIService } from '../ports/IAIService.js';
import type { IPromptRenderer } from '../ports/IPromptRenderer.js';
import type { ILogger } from '../ports/ILogger.js';
import type { CollectedDocument } from '../ports/IDocCollector.js';
import type { StoryIssue } from '../../domain/entities/StoryIssue.js';
import type { TaskPlan } from '../../domain/entities/TaskPlan.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

export class PlanTasksUseCase {
  constructor(
    private readonly aiService: IAIService,
    private readonly promptRenderer: IPromptRenderer,
    private readonly logger: ILogger,
    private readonly config: { workingDir: string },
  ) {}

  async execute(
    story: StoryIssue,
    docs: CollectedDocument[],
    repoStructure: string,
  ): Promise<TaskPlan> {
    const l1Docs = docs.filter((d) => d.frontmatter.type === 'requirement');
    const l2Docs = docs.filter((d) => d.frontmatter.type === 'spec');
    const l3Docs = docs.filter((d) => d.frontmatter.type === 'architecture');

    const formatDocs = (docList: CollectedDocument[]): string =>
      docList.map((d) => `### ${d.path}\n\n${d.content}`).join('\n\n---\n\n');

    const prompt = await this.promptRenderer.render('decompose', {
      storyTitle: story.title,
      storyBody: story.body,
      storyNumber: String(story.number),
      l1Docs: formatDocs(l1Docs),
      l2Docs: formatDocs(l2Docs),
      l3Docs: formatDocs(l3Docs),
      repoStructure,
    });

    this.logger.info('Invoking AI to plan implementation tasks...');
    const response = await this.aiService.invoke(prompt, this.config.workingDir);

    return this.parseTaskPlan(response);
  }

  private parseTaskPlan(response: string): TaskPlan {
    const jsonMatch = response.match(/```(?:json)?\s*([\s\S]*?)```/);
    const jsonStr = jsonMatch ? jsonMatch[1].trim() : response.trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      const jsonBlockMatch = response.match(/\{[\s\S]*"tasks"[\s\S]*\}/);
      if (!jsonBlockMatch) {
        throw new WorkflowError(
          `AI response does not contain valid JSON task plan. Response: ${response.slice(0, 500)}`,
          'decompose',
        );
      }
      try {
        parsed = JSON.parse(jsonBlockMatch[0]);
      } catch {
        throw new WorkflowError(
          `Failed to parse AI task plan JSON. Response: ${response.slice(0, 500)}`,
          'decompose',
        );
      }
    }

    if (!this.isValidTaskPlan(parsed)) {
      throw new WorkflowError(
        `AI task plan has invalid structure. Expected { tasks: PlannedTask[] }. Got: ${JSON.stringify(parsed).slice(0, 500)}`,
        'decompose',
      );
    }

    return parsed;
  }

  private isValidTaskPlan(value: unknown): value is TaskPlan {
    if (typeof value !== 'object' || value === null) return false;
    const obj = value as Record<string, unknown>;
    if (!Array.isArray(obj['tasks'])) return false;
    return obj['tasks'].every(
      (t: unknown) =>
        typeof t === 'object' &&
        t !== null &&
        typeof (t as Record<string, unknown>)['title'] === 'string' &&
        typeof (t as Record<string, unknown>)['summary'] === 'string' &&
        Array.isArray((t as Record<string, unknown>)['requirements']) &&
        Array.isArray((t as Record<string, unknown>)['completionCriteria']),
    );
  }
}
