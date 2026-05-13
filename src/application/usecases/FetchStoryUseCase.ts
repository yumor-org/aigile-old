import type { IIssueGateway } from '../ports/IIssueGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import type { StoryIssue } from '../../domain/entities/StoryIssue.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { IssueNumber } from '../../domain/value-objects/IssueNumber.js';

export class FetchStoryUseCase {
  constructor(
    private readonly issueGateway: IIssueGateway,
    private readonly logger: ILogger,
  ) {}

  async execute(storyIssueNumber: number): Promise<StoryIssue> {
    this.logger.info(`Fetching Story Issue #${storyIssueNumber}...`);
    const raw = await this.issueGateway.fetchIssue(IssueNumber.create(storyIssueNumber));

    if (!raw.title) {
      throw new WorkflowError(`Story Issue #${storyIssueNumber} has no title.`, 'decompose');
    }

    return {
      number: storyIssueNumber,
      title: raw.title,
      body: raw.body,
      labels: raw.labels.map((l) => l.name),
    };
  }
}
