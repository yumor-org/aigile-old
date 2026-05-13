import type {
  IIssueGateway,
  RawIssueData,
  ReadyIssueSummary,
  StoryIssueSummary,
  SubIssueSummary,
} from '../../application/ports/IIssueGateway.js';
import type { IssueNumber } from '../../domain/value-objects/IssueNumber.js';
import { WorkflowError } from '../../domain/errors/WorkflowError.js';
import { bashExec } from '../shell/BashRunner.js';

export class GhCliIssueGateway implements IIssueGateway {
  async fetchIssue(number: IssueNumber): Promise<RawIssueData> {
    try {
      const { stdout } = await bashExec('gh', [
        'issue',
        'view',
        String(number.value),
        '--json',
        'title,body,labels',
      ]);
      const data = JSON.parse(stdout);
      return { title: data.title, body: data.body, labels: data.labels };
    } catch (error) {
      throw new WorkflowError(
        `Failed to fetch issue ${number}: ${error instanceof Error ? error.message : String(error)}`,
        'parse-issue',
      );
    }
  }

  async listStoryIssues(storyLabel: string): Promise<StoryIssueSummary[]> {
    try {
      const { stdout } = await bashExec('gh', [
        'issue',
        'list',
        '--label',
        storyLabel,
        '--state',
        'open',
        '--json',
        'number,title,body',
        '--limit',
        '100',
      ]);
      const data: Array<{ number: number; title: string; body: string }> = JSON.parse(stdout);
      return data.map((issue) => ({
        number: issue.number,
        title: issue.title,
        body: issue.body,
      }));
    } catch (error) {
      throw new WorkflowError(
        `Failed to list story issues: ${error instanceof Error ? error.message : String(error)}`,
        'organize-requirements',
      );
    }
  }

  async listReadyIssues(readyLabel: string): Promise<ReadyIssueSummary[]> {
    try {
      const { stdout } = await bashExec('gh', [
        'issue',
        'list',
        '--label',
        readyLabel,
        '--state',
        'open',
        '--json',
        'number,title,labels',
        '--limit',
        '100',
      ]);
      const data: Array<{ number: number; title: string; labels: Array<{ name: string }> }> =
        JSON.parse(stdout);
      return data.map((issue) => ({
        number: issue.number,
        title: issue.title,
        labels: issue.labels.map((l) => l.name),
      }));
    } catch (error) {
      throw new WorkflowError(
        `Failed to list ready issues: ${error instanceof Error ? error.message : String(error)}`,
        'dispatch',
      );
    }
  }

  async updateLabels(number: IssueNumber, add: string[], remove: string[]): Promise<void> {
    const args = ['issue', 'edit', String(number.value)];
    for (const label of add) {
      args.push('--add-label', label);
    }
    for (const label of remove) {
      args.push('--remove-label', label);
    }
    try {
      await bashExec('gh', args);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new WorkflowError(
        `Failed to update labels for issue ${number}: ${message}\nラベルが未登録の場合は 'npx aigile setup-labels' を実行してください。`,
        'parse-issue',
      );
    }
  }

  async createSubIssue(
    parentIssueNumber: number,
    title: string,
    body: string,
    labels: string[],
  ): Promise<{ number: number }> {
    const createArgs = ['issue', 'create', '--title', title, '--body', body];
    for (const label of labels) {
      createArgs.push('--label', label);
    }
    try {
      // 1. Issue を作成
      const { stdout } = await bashExec('gh', createArgs);
      const match = stdout.match(/\/issues\/(\d+)/);
      if (!match) {
        throw new WorkflowError(
          `Failed to parse created issue number from output: ${stdout}`,
          'decompose',
        );
      }
      const childNumber = parseInt(match[1], 10);

      // 2. 作成した Issue の numeric id を取得（REST API は numeric id が必要）
      const { stdout: idOut } = await bashExec('gh', [
        'api',
        `repos/{owner}/{repo}/issues/${childNumber}`,
        '--jq',
        '.id',
      ]);
      const childId = parseInt(idOut.trim(), 10);

      // 3. REST API で親 Issue に Sub-Issue として紐付け
      await bashExec('gh', [
        'api',
        '--method',
        'POST',
        `repos/{owner}/{repo}/issues/${parentIssueNumber}/sub_issues`,
        '-F',
        `sub_issue_id=${childId}`,
      ]);

      return { number: childNumber };
    } catch (error) {
      if (error instanceof WorkflowError) throw error;
      throw new WorkflowError(
        `Failed to create sub-issue: ${error instanceof Error ? error.message : String(error)}`,
        'decompose',
      );
    }
  }

  async listSubIssues(parentIssueNumber: number): Promise<SubIssueSummary[]> {
    try {
      const { stdout } = await bashExec('gh', [
        'issue',
        'view',
        String(parentIssueNumber),
        '--json',
        'subIssues',
      ]);
      const data = JSON.parse(stdout) as {
        subIssues?: Array<{ number: number; title: string }>;
      };
      return (data.subIssues ?? []).map((i) => ({ number: i.number, title: i.title }));
    } catch {
      return [];
    }
  }
}
