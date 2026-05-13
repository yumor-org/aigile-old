import type { CollectedDocument } from '../ports/IDocCollector.js';

export interface ValidationFailure {
  message: string;
  action: string;
}

export interface ValidationResult {
  valid: boolean;
  failures: ValidationFailure[];
}

export class ValidateDocSufficiencyUseCase {
  execute(storyIssueNumber: number, docs: CollectedDocument[]): ValidationResult {
    const failures: ValidationFailure[] = [];

    const l1Docs = docs.filter((d) => d.frontmatter.type === 'requirement');
    const l2Docs = docs.filter((d) => d.frontmatter.type === 'spec');

    if (l1Docs.length === 0) {
      failures.push({
        message: `要求ドキュメントが見つかりません: story:#${storyIssueNumber} に対応する .aigile/docs/L1_requirements/ のドキュメントが存在しません`,
        action: `.aigile/docs/L1_requirements/ にドキュメントを作成し、derives_from に story:#${storyIssueNumber} を追加して、アーキレビュー PR をマージしてください`,
      });
    } else {
      for (const doc of l1Docs) {
        const hasAC = /AC-\d+/.test(doc.content) || /\bAC-/.test(doc.content);
        if (!hasAC) {
          failures.push({
            message: `受け入れ条件が未記載です: ${doc.path} に AC- 形式の受け入れ条件が見つかりません`,
            action: `${doc.path} に AC-xxx 形式の受け入れ条件を追加してください`,
          });
        }
      }
    }

    if (l2Docs.length === 0) {
      failures.push({
        message: `要件ドキュメントが見つかりません: story:#${storyIssueNumber} に対応する .aigile/docs/L2_specifications/ のドキュメントが存在しません`,
        action: `.aigile/docs/L2_specifications/ に要件ドキュメントを作成し、アーキレビュー PR をマージしてください`,
      });
    }

    for (const doc of docs) {
      if (doc.frontmatter.status !== 'active') {
        failures.push({
          message: `ドキュメントが ${doc.frontmatter.status} 状態です: ${doc.path}`,
          action: `${doc.path} のフロントマター status を active に更新してください`,
        });
      }
    }

    return { valid: failures.length === 0, failures };
  }
}
