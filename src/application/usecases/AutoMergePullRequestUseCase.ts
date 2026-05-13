import type { IPullRequestGateway } from '../ports/IPullRequestGateway.js';
import type { ILogger } from '../ports/ILogger.js';
import type { PullRequest } from '../../domain/entities/PullRequest.js';
import type { ReviewResult } from '../../domain/entities/ReviewResult.js';
import type { AutoMergeConfig } from '../../adapter/config/WorkflowConfig.js';
import type { MergeGate, MergeGateContext } from '../ports/IMergeGate.js';

export class AutoMergePullRequestUseCase {
  constructor(
    private readonly prGateway: IPullRequestGateway,
    private readonly logger: ILogger,
    private readonly config: {
      autoMerge?: AutoMergeConfig;
    },
    private readonly gates: MergeGate[] = [],
  ) {}

  /**
   * 自動マージの有効/無効状態をワークログに記録する。
   * ワークログのコミット前に呼び出すこと。
   * @returns 自動マージが有効な場合は true
   */
  logWorklogStatus(): boolean {
    const enabled = !!this.config.autoMerge?.enabled;
    if (enabled) {
      this.logger.info('Auto-merge is enabled.');
    } else {
      this.logger.info('Auto-merge is disabled. Skipping.');
    }
    return enabled;
  }

  /**
   * 自動マージの判定を実行し、結果をPRコメントに残す。
   * ワークログのコミット後に呼び出すこと。
   */
  async execute(pr: PullRequest, review: ReviewResult): Promise<void> {
    const autoMerge = this.config.autoMerge;

    if (!autoMerge?.enabled) {
      return;
    }

    const context: MergeGateContext = { pr, review };

    const passedGates: Array<{ name: string; reason: string }> = [];

    for (const gate of this.gates) {
      const result = await gate.evaluate(context);
      if (!result.passed) {
        const comment = `Auto-merge skipped: gate "${gate.name}" did not pass. ${result.reason}`;
        await this.prGateway.addComment(pr.number, comment);
        return;
      }
      passedGates.push({ name: gate.name, reason: result.reason });
    }

    let mergeComment = `All auto-merge conditions met. Merging PR #${pr.number}.`;
    if (passedGates.length === 0) {
      mergeComment += '\n⚠️ No merge gates configured. Merged without any condition checks.';
    } else {
      const gateList = passedGates.map((g) => `- ${g.name}: ${g.reason}`).join('\n');
      mergeComment += `\n**Passed gates:**\n${gateList}`;
    }

    await this.prGateway.addComment(pr.number, mergeComment);
    await this.prGateway.merge(pr.number);
  }
}
