import type { BranchName } from '../../domain/value-objects/BranchName.js';
import type { CommitMessage } from '../../domain/value-objects/CommitMessage.js';

export interface IGitGateway {
  getDefaultBranch(): Promise<string>;
  remoteBranchExists(branch: string): Promise<boolean>;
  checkoutAndPullBranch(branch: string): Promise<void>;
  checkoutNewBranchFromRemote(branch: string, remoteBranch: string): Promise<void>;
  createBranch(name: BranchName): Promise<void>;
  hasChanges(): Promise<boolean>;
  hasChangesInPaths(paths: string[]): Promise<boolean>;
  diffStat(): Promise<string>;
  diffStatAgainstBase(baseBranch: string): Promise<string>;
  diffAgainstBase(baseBranch: string): Promise<string>;
  commitAll(message: CommitMessage): Promise<string>;
  commitPaths(paths: string[], message: CommitMessage): Promise<void>;
  push(branch: BranchName): Promise<void>;
  pushBranch(branch: string): Promise<void>;
  getRepoStructure(): Promise<string>;
}
