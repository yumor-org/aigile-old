import type {
  MergeGate,
  MergeGateContext,
  GateResult,
} from '../../application/ports/IMergeGate.js';

export class AIReviewGate implements MergeGate {
  readonly name = 'ai-review';

  async evaluate(context: MergeGateContext): Promise<GateResult> {
    if (context.review.approved) {
      return { passed: true, reason: 'AI review approved.' };
    }
    return {
      passed: false,
      reason: 'AI review not approved: acceptance criteria not met.',
    };
  }
}
