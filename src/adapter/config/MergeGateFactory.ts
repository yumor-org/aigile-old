import type { MergeGate } from '../../application/ports/IMergeGate.js';
import type { MergeGateConfig } from './WorkflowConfig.js';
import type { IPullRequestGateway } from '../../application/ports/IPullRequestGateway.js';
import { AIReviewGate } from '../../infrastructure/merge-gates/AIReviewGate.js';
import { WorkflowGate } from '../../infrastructure/merge-gates/WorkflowGate.js';

export class MergeGateFactory {
  constructor(private readonly prGateway: IPullRequestGateway) {}

  create(configs: MergeGateConfig[]): MergeGate[] {
    return configs.map((config) => this.createGate(config));
  }

  private createGate(config: MergeGateConfig): MergeGate {
    switch (config.type) {
      case 'ai-review':
        return new AIReviewGate();
      case 'workflow': {
        const workflowName = config['workflowName'];
        if (typeof workflowName !== 'string' || workflowName.length === 0) {
          throw new Error('MergeGateFactory: "workflow" gate requires a non-empty "workflowName".');
        }
        const timeoutMs = config['timeoutMs'];
        const pollIntervalMs = config['pollIntervalMs'];
        return new WorkflowGate(this.prGateway, {
          workflowName,
          timeoutMs: typeof timeoutMs === 'number' ? timeoutMs : undefined,
          pollIntervalMs: typeof pollIntervalMs === 'number' ? pollIntervalMs : undefined,
        });
      }
      default:
        throw new Error(`MergeGateFactory: unknown gate type "${config.type}".`);
    }
  }
}
