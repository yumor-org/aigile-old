import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IAIService } from '../ports/IAIService.js';
import type { IPromptRenderer } from '../ports/IPromptRenderer.js';
import type { ILogger } from '../ports/ILogger.js';
import type { IGitGateway } from '../ports/IGitGateway.js';
import type { StoryIssueSummary } from '../ports/IIssueGateway.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

export interface OrganizeRequirementsResult {
  changedFiles: string[];
  diffStat: string;
  timedOut: boolean;
}

interface ParsedL1File {
  filename: string;
  content: string;
}

const L1_DIR = '.aigile/docs/L1_requirements';

export class OrganizeRequirementsUseCase {
  constructor(
    private readonly aiService: IAIService,
    private readonly gitGateway: IGitGateway,
    private readonly promptRenderer: IPromptRenderer,
    private readonly logger: ILogger,
    private readonly options: { workingDir: string; baseBranch: string },
  ) {}

  async execute(storyIssues: StoryIssueSummary[]): Promise<OrganizeRequirementsResult> {
    const existingDocs = await this.loadExistingL1Docs();
    this.logger.info(`既存の L1 要求ドキュメントを ${existingDocs.length} 件読み込みました`);

    const prompt = await this.promptRenderer.render('organize-requirements', {
      storyIssues: this.formatStoryIssues(storyIssues),
      existingL1Docs: this.formatExistingDocs(existingDocs),
      l1Dir: L1_DIR,
      today: new Date().toISOString().slice(0, 10),
    });

    this.logger.info('AI に要求整理を依頼しています...');
    let timedOut = false;
    try {
      await this.aiService.invoke(prompt, this.options.workingDir);
    } catch (err) {
      if (err instanceof WorkflowError && err.isTimeout) {
        this.logger.info('⚠️  要求整理がタイムアウトしました。途中の変更を続行します。');
        timedOut = true;
      } else {
        throw err;
      }
    }

    const hasChanges = await this.gitGateway.hasChangesInPaths([L1_DIR]);
    if (!hasChanges && !timedOut) {
      throw new WorkflowError(
        'AI は L1 要求ドキュメントに変更を加えませんでした。',
        'organize-requirements',
      );
    }

    const diffStat = hasChanges
      ? await this.gitGateway.diffStatAgainstBase(this.options.baseBranch)
      : '';

    const changedFiles = diffStat
      .split('\n')
      .filter((line) => line.includes('|'))
      .map((line) => line.trim().split('|')[0]?.trim())
      .filter((f): f is string => !!f && f.length > 0 && f.startsWith(L1_DIR));

    return { changedFiles, diffStat, timedOut };
  }

  private async loadExistingL1Docs(): Promise<ParsedL1File[]> {
    const absDir = join(this.options.workingDir, L1_DIR);
    let files: string[];
    try {
      files = await readdir(absDir);
    } catch {
      return [];
    }
    const docs: ParsedL1File[] = [];
    for (const file of files) {
      if (!file.endsWith('.md')) continue;
      try {
        const content = await readFile(join(absDir, file), 'utf-8');
        docs.push({ filename: file, content });
      } catch {
        // skip unreadable files
      }
    }
    return docs;
  }

  private formatStoryIssues(issues: StoryIssueSummary[]): string {
    return issues
      .map(
        (issue) =>
          `### Story Issue #${issue.number}: ${issue.title}\n\n${issue.body ?? '(本文なし)'}`,
      )
      .join('\n\n---\n\n');
  }

  private formatExistingDocs(docs: ParsedL1File[]): string {
    if (docs.length === 0) return '(既存のドキュメントはありません)';
    return docs
      .map((doc) => `### ファイル: ${L1_DIR}/${doc.filename}\n\n${doc.content}`)
      .join('\n\n---\n\n');
  }
}
