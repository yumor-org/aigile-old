import type { IDocCollector, CollectedDocument } from '../ports/IDocCollector.js';
import type { ILogger } from '../ports/ILogger.js';

export class CollectRelatedDocsUseCase {
  constructor(
    private readonly docCollector: IDocCollector,
    private readonly logger: ILogger,
  ) {}

  async execute(storyIssueNumber: number): Promise<CollectedDocument[]> {
    this.logger.info(`Collecting related documents for Story Issue #${storyIssueNumber}...`);
    const docs = await this.docCollector.collectForStory(storyIssueNumber);
    this.logger.info(`Found ${docs.length} related document(s).`);
    return docs;
  }
}
