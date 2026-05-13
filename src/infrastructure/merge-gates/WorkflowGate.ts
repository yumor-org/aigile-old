import type { IPullRequestGateway } from '../../application/ports/IPullRequestGateway.js';
import type {
  MergeGate,
  MergeGateContext,
  GateResult,
} from '../../application/ports/IMergeGate.js';

export interface WorkflowGateConfig {
  workflowName: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export class WorkflowGate implements MergeGate {
  readonly name = 'workflow';

  constructor(
    private readonly prGateway: IPullRequestGateway,
    private readonly config: WorkflowGateConfig,
  ) {}

  async evaluate(context: MergeGateContext): Promise<GateResult> {
    const result = await this.prGateway.waitForCIWorkflow({
      prNumber: context.pr.number,
      workflowName: this.config.workflowName,
      timeoutMs: this.config.timeoutMs,
      pollIntervalMs: this.config.pollIntervalMs,
    });

    if (result.passed) {
      return { passed: true, reason: `Workflow "${this.config.workflowName}" passed.` };
    }
    return {
      passed: false,
      reason: `Workflow "${this.config.workflowName}" did not pass (conclusion: ${result.conclusion}).`,
    };
  }
}
