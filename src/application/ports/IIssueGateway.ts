import type { IssueNumber } from '../../domain/value-objects/IssueNumber.js';

export interface RawIssueData {
  title: string;
  body: string;
  labels: Array<{ name: string }>;
}

export interface ReadyIssueSummary {
  number: number;
  title: string;
  labels: string[];
}

export interface SubIssueSummary {
  number: number;
  title: string;
}

export interface StoryIssueSummary {
  number: number;
  title: string;
  body: string;
}

export interface IIssueGateway {
  fetchIssue(number: IssueNumber): Promise<RawIssueData>;
  listReadyIssues(readyLabel: string): Promise<ReadyIssueSummary[]>;
  listStoryIssues(storyLabel: string): Promise<StoryIssueSummary[]>;
  updateLabels(number: IssueNumber, add: string[], remove: string[]): Promise<void>;
  createSubIssue(
    parentIssueNumber: number,
    title: string,
    body: string,
    labels: string[],
  ): Promise<{ number: number }>;
  listSubIssues(parentIssueNumber: number): Promise<SubIssueSummary[]>;
}
