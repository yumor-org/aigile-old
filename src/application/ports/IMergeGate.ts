import type { PullRequest } from '../../domain/entities/PullRequest.js';
import type { ReviewResult } from '../../domain/entities/ReviewResult.js';

export interface MergeGateContext {
  pr: PullRequest;
  review: ReviewResult;
}

export interface GateResult {
  passed: boolean;
  reason: string;
}

export interface MergeGate {
  /** ゲートの一意識別名（ログ・設定キーに使用） */
  readonly name: string;
  /** ゲートを評価し、マージ可否を返す */
  evaluate(context: MergeGateContext): Promise<GateResult>;
}
