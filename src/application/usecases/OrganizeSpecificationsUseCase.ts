import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { IAIService } from '../ports/IAIService.js';
import type { IPromptRenderer } from '../ports/IPromptRenderer.js';
import type { ILogger } from '../ports/ILogger.js';
import type { IGitGateway } from '../ports/IGitGateway.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';

export interface OrganizeSpecificationsResult {
  changedFiles: string[];
  diffStat: string;
  timedOut: boolean;
}

interface ParsedDocFile {
  filename: string;
  content: string;
}

const L1_DIR = '.aigile/docs/L1_requirements';
const L2_DIR = '.aigile/docs/L2_specifications';

export class OrganizeSpecificationsUseCase {
  constructor(
    private readonly aiService: IAIService,
    private readonly gitGateway: IGitGateway,
    private readonly promptRenderer: IPromptRenderer,
    private readonly logger: ILogger,
    private readonly options: { workingDir: string; baseBranch: string },
  ) {}

  async execute(): Promise<OrganizeSpecificationsResult> {
    const l1Docs = await this.loadDocs(L1_DIR);
    if (l1Docs.length === 0) {
      throw new WorkflowError(
        `L1 要求ドキュメントが見つかりません (${L1_DIR})。先に organize-requirements を実行してください。`,
        'organize-specifications',
      );
    }
    this.logger.info(`L1 要求ドキュメントを ${l1Docs.length} 件読み込みました`);

    const l2Docs = await this.loadDocs(L2_DIR);
    this.logger.info(`既存の L2 要件ドキュメントを ${l2Docs.length} 件読み込みました`);

    const prompt = await this.promptRenderer.render('organize-specifications', {
      l1Docs: this.formatDocs(l1Docs, L1_DIR),
      existingL2Docs: this.formatDocs(l2Docs, L2_DIR),
      l1Dir: L1_DIR,
      l2Dir: L2_DIR,
      today: new Date().toISOString().slice(0, 10),
    });

    this.logger.info('AI に要件整理を依頼しています...');
    let timedOut = false;
    try {
      await this.aiService.invoke(prompt, this.options.workingDir);
    } catch (err) {
      if (err instanceof WorkflowError && err.isTimeout) {
        this.logger.info('⚠️  要件整理がタイムアウトしました。途中の変更を続行します。');
        timedOut = true;
      } else {
        throw err;
      }
    }

    const hasChanges = await this.gitGateway.hasChangesInPaths([L2_DIR]);
    if (!hasChanges && !timedOut) {
      throw new WorkflowError(
        'AI は L2 要件ドキュメントに変更を加えませんでした。',
        'organize-specifications',
      );
    }

    const diffStat = hasChanges
      ? await this.gitGateway.diffStatAgainstBase(this.options.baseBranch)
      : '';

    const changedFiles = diffStat
      .split('\n')
      .filter((line) => line.includes('|'))
      .map((line) => line.trim().split('|')[0]?.trim())
      .filter((f): f is string => !!f && f.length > 0 && f.startsWith(L2_DIR));

    return { changedFiles, diffStat, timedOut };
  }

  private async loadDocs(relDir: string): Promise<ParsedDocFile[]> {
    const absDir = join(this.options.workingDir, relDir);
    let files: string[];
    try {
      files = await readdir(absDir);
    } catch {
      return [];
    }
    const docs: ParsedDocFile[] = [];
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

  private formatDocs(docs: ParsedDocFile[], relDir: string): string {
    if (docs.length === 0) return '(既存のドキュメントはありません)';
    return docs
      .map((doc) => `### ファイル: ${relDir}/${doc.filename}\n\n${doc.content}`)
      .join('\n\n---\n\n');
  }
}
