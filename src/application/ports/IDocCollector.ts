export interface DependencyRef {
  ref: string;
  relation: 'implements' | 'extends' | 'constrained_by';
}

export interface DocFrontmatter {
  id: string;
  title: string;
  type: 'requirement' | 'spec' | 'architecture';
  status: 'active' | 'draft' | 'deprecated';
  derives_from: DependencyRef[];
  updated: string;
}

export interface CollectedDocument {
  path: string;
  content: string;
  frontmatter: DocFrontmatter;
}

export interface IDocCollector {
  collectForStory(storyIssueNumber: number): Promise<CollectedDocument[]>;
}
