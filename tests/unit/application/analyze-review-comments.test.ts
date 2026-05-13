import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { AnalyzeReviewCommentsUseCase } from '../../../src/application/usecases/AnalyzeReviewCommentsUseCase.js';
import type { ReviewComment } from '../../../src/domain/entities/ReviewComment.js';

function makeComment(overrides: Partial<ReviewComment> = {}): ReviewComment {
  return {
    id: 1,
    body: 'Please fix this.',
    author: 'alice',
    path: 'src/foo.ts',
    line: 10,
    inReplyToId: null,
    ...overrides,
  };
}

const silentLogger = {
  step: mock.fn(),
  info: mock.fn(),
  error: mock.fn(),
};

function makeValidResponse(actions: object[]): string {
  return `\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\``;
}

describe('AnalyzeReviewCommentsUseCase', () => {
  it('returns empty array when there are no review comments', async () => {
    const aiService = { invoke: mock.fn(async () => '') };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const result = await useCase.execute({ prDiff: 'diff', reviewComments: [] });

    assert.equal(result.length, 0);
    assert.equal(aiService.invoke.mock.callCount(), 0);
  });

  it('calls AI with rendered prompt and returns parsed actions', async () => {
    const actions = [{ commentId: 1, action: 'fix+reply', reason: 'バグを修正する必要がある' }];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'rendered prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const comments = [makeComment({ id: 1 })];
    const result = await useCase.execute({ prDiff: 'diff content', reviewComments: comments });

    assert.equal(result.length, 1);
    assert.equal(result[0].commentId, 1);
    assert.equal(result[0].action, 'fix+reply');
    assert.equal(result[0].reason, 'バグを修正する必要がある');
    assert.equal(promptRenderer.render.mock.callCount(), 1);
    const renderCalls0 = promptRenderer.render.mock.calls as Array<{ arguments: unknown[] }>;
    assert.equal(renderCalls0[0].arguments[0], 'analyze-review-comments');
  });

  it('passes prDiff and formatted threads to the prompt renderer', async () => {
    const actions = [{ commentId: 10, action: 'skip', reason: '一般的な議論のため' }];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const comments = [makeComment({ id: 10, body: 'LGTM', author: 'bob' })];
    await useCase.execute({ prDiff: 'my diff', reviewComments: comments });

    const renderCalls = promptRenderer.render.mock.calls as Array<{ arguments: unknown[] }>;
    const context = renderCalls[0].arguments[1] as Record<string, unknown>;
    assert.equal(context['prDiff'], 'my diff');
    assert.ok(typeof context['threads'] === 'string');
    assert.ok((context['threads'] as string).includes('10'));
    assert.ok((context['threads'] as string).includes('bob'));
  });

  it('handles reply threading correctly', async () => {
    const actions = [{ commentId: 1, action: 'reply', reason: '返信する' }];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const root = makeComment({ id: 1, body: 'Root comment', author: 'alice', inReplyToId: null });
    const reply = makeComment({ id: 2, body: 'Reply comment', author: 'bob', inReplyToId: 1 });
    await useCase.execute({ prDiff: 'diff', reviewComments: [root, reply] });

    const renderCalls = promptRenderer.render.mock.calls as Array<{ arguments: unknown[] }>;
    const context = renderCalls[0].arguments[1] as Record<string, unknown>;
    const threads = context['threads'] as string;
    assert.ok(threads.includes('Root comment'));
    assert.ok(threads.includes('Reply comment'));
    assert.ok(threads.includes('bob'));
    // Reply should not appear as a root thread
    assert.equal((threads.match(/### Comment ID:/g) ?? []).length, 1);
  });

  it('returns skip action for non-agent comments', async () => {
    const actions = [{ commentId: 5, action: 'skip', reason: 'AI Agent向けの指示ではない' }];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const result = await useCase.execute({
      prDiff: 'diff',
      reviewComments: [makeComment({ id: 5, body: 'Looks good to me!' })],
    });

    assert.equal(result[0].action, 'skip');
  });

  it('supports all valid action types', async () => {
    const actions = [
      { commentId: 1, action: 'fix+reply', reason: 'fix' },
      { commentId: 2, action: 'reply', reason: 'reply' },
      { commentId: 3, action: 'skip', reason: 'skip' },
      { commentId: 4, action: 'unable', reason: 'unable' },
    ];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const comments = [1, 2, 3, 4].map((id) => makeComment({ id }));
    const result = await useCase.execute({ prDiff: 'diff', reviewComments: comments });

    assert.equal(result.length, 4);
    assert.equal(result[0].action, 'fix+reply');
    assert.equal(result[1].action, 'reply');
    assert.equal(result[2].action, 'skip');
    assert.equal(result[3].action, 'unable');
  });

  it('throws WorkflowError when AI response has no valid JSON', async () => {
    const aiService = { invoke: mock.fn(async () => 'no json here') };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    await assert.rejects(
      () => useCase.execute({ prDiff: 'diff', reviewComments: [makeComment()] }),
      /does not contain valid JSON actions/,
    );
  });

  it('throws WorkflowError when actions have invalid structure', async () => {
    const aiService = {
      invoke: mock.fn(async () => '```json\n{"actions": [{"commentId": "bad"}]}\n```'),
    };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    await assert.rejects(
      () => useCase.execute({ prDiff: 'diff', reviewComments: [makeComment()] }),
      /invalid structure/,
    );
  });

  it('logs dry-run output when dryRun is true', async () => {
    const actions = [{ commentId: 1, action: 'fix+reply', reason: '修正が必要' }];
    const aiService = { invoke: mock.fn(async () => makeValidResponse(actions)) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };
    const logger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      logger,
      { workingDir: '/repo', dryRun: true },
    );

    await useCase.execute({ prDiff: 'diff', reviewComments: [makeComment({ id: 1 })] });

    const loggedMessages = logger.info.mock.calls.map((call: { arguments: unknown[] }) =>
      String(call.arguments[0]),
    );
    assert.ok(loggedMessages.some((msg) => msg.includes('dry-run')));
    assert.ok(loggedMessages.some((msg) => msg.includes('fix+reply')));
  });

  it('ignores non-json code blocks before the json block', async () => {
    const actions = [{ commentId: 1, action: 'fix+reply', reason: '修正が必要' }];
    const responseWithPreamble = [
      '以下の差分を参考にしました：',
      '```diff',
      '-const x = 1;',
      '+const x = 2;',
      '```',
      '',
      '```json',
      JSON.stringify({ actions }),
      '```',
    ].join('\n');
    const aiService = { invoke: mock.fn(async () => responseWithPreamble) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new AnalyzeReviewCommentsUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/repo' },
    );

    const result = await useCase.execute({
      prDiff: 'diff',
      reviewComments: [makeComment({ id: 1 })],
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].action, 'fix+reply');
  });
});
