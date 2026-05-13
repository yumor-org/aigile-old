import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  IDocCollector,
  CollectedDocument,
  DocFrontmatter,
  DependencyRef,
} from '../../application/ports/IDocCollector.js';

const DOC_DIRS = [
  '.aigile/docs/L1_requirements',
  '.aigile/docs/L2_specifications',
  '.aigile/docs/L3_architectures',
];

export class FrontmatterDocCollector implements IDocCollector {
  constructor(private readonly workingDir: string) {}

  async collectForStory(storyIssueNumber: number): Promise<CollectedDocument[]> {
    const allDocs = await this.loadAllDocs();
    return this.filterForStory(storyIssueNumber, allDocs);
  }

  private async loadAllDocs(): Promise<CollectedDocument[]> {
    const results: CollectedDocument[] = [];
    for (const dir of DOC_DIRS) {
      const absDir = join(this.workingDir, dir);
      let files: string[];
      try {
        files = await readdir(absDir);
      } catch {
        continue;
      }
      for (const file of files) {
        if (!file.endsWith('.md')) continue;
        const filePath = join(absDir, file);
        let content: string;
        try {
          content = await readFile(filePath, 'utf-8');
        } catch {
          continue;
        }
        const frontmatter = parseFrontmatter(content);
        if (!frontmatter) continue;
        results.push({
          path: `${dir}/${file}`,
          content,
          frontmatter,
        });
      }
    }
    return results;
  }

  private filterForStory(
    storyIssueNumber: number,
    allDocs: CollectedDocument[],
  ): CollectedDocument[] {
    const storyRef = `story:#${storyIssueNumber}`;
    const collected = new Map<string, CollectedDocument>();

    // Find root docs: directly referencing the story
    const rootDocs = allDocs.filter((doc) =>
      doc.frontmatter.derives_from.some((dep) => dep.ref === storyRef),
    );

    // BFS to collect downstream and constrained_by docs
    const queue = [...rootDocs];
    for (const doc of queue) {
      if (collected.has(doc.frontmatter.id)) continue;
      collected.set(doc.frontmatter.id, doc);

      // Find downstream: docs that reference this doc's id via implements/extends
      const downstream = allDocs.filter(
        (d) =>
          !collected.has(d.frontmatter.id) &&
          d.frontmatter.derives_from.some(
            (dep) =>
              dep.ref === doc.frontmatter.id &&
              (dep.relation === 'implements' || dep.relation === 'extends'),
          ),
      );
      queue.push(...downstream);

      // Collect constrained_by references
      for (const dep of doc.frontmatter.derives_from) {
        if (dep.relation === 'constrained_by') {
          const constraintDoc = allDocs.find((d) => d.frontmatter.id === dep.ref);
          if (constraintDoc && !collected.has(constraintDoc.frontmatter.id)) {
            queue.push(constraintDoc);
          }
        }
      }
    }

    return Array.from(collected.values());
  }
}

function unquote(s: string): string {
  const trimmed = s.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseDependencyRefs(yaml: string): DependencyRef[] {
  // Check for empty array: `  derives_from: []`
  if (/^\s+derives_from:\s*\[\]\s*$/m.test(yaml)) return [];

  const derivesIdx = yaml.indexOf('derives_from:');
  if (derivesIdx === -1) return [];

  const afterDerives = yaml.slice(derivesIdx + 'derives_from:'.length);

  const refs: DependencyRef[] = [];
  // Match list items: `    - ref: '...'` followed by `      relation: '...'`
  const re = /\n\s+-\s+ref:\s+(.+)\n\s+relation:\s+(.+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(afterDerives)) !== null) {
    refs.push({
      ref: unquote(match[1]),
      relation: unquote(match[2]) as DependencyRef['relation'],
    });
  }
  return refs;
}

export function parseFrontmatter(content: string): DocFrontmatter | null {
  const fmMatch = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) return null;
  const yaml = fmMatch[1];

  function getField(key: string): string | undefined {
    const re = new RegExp(`^\\s+${key}:\\s+(.+)$`, 'm');
    const m = yaml.match(re);
    if (!m) return undefined;
    return unquote(m[1]);
  }

  const id = getField('id');
  const title = getField('title');
  const type = getField('type');
  const status = getField('status');
  const updated = getField('updated') ?? '';

  if (!id || !title || !type || !status) return null;

  const derives_from = parseDependencyRefs(yaml);

  return {
    id,
    title,
    type: type as DocFrontmatter['type'],
    status: status as DocFrontmatter['status'],
    derives_from,
    updated,
  };
}
