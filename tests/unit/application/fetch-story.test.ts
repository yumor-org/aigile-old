import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { FetchStoryUseCase } from '../../../src/application/usecases/FetchStoryUseCase.js';

const silentLogger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

describe('FetchStoryUseCase', () => {
  it('returns StoryIssue from gateway data', async () => {
    const issueGateway = {
      fetchIssue: mock.fn(async () => ({
        title: 'My Story',
        body: '## Overview\nSome description',
        labels: [{ name: 'ai-workflow:issue:type:story' }],
      })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => ({ number: 1 })),
      listSubIssues: mock.fn(async () => []),
    };

    const useCase = new FetchStoryUseCase(issueGateway as never, silentLogger);
    const story = await useCase.execute(42);

    assert.equal(story.number, 42);
    assert.equal(story.title, 'My Story');
    assert.equal(story.body, '## Overview\nSome description');
    assert.deepEqual(story.labels, ['ai-workflow:issue:type:story']);
  });

  it('throws WorkflowError if title is empty', async () => {
    const issueGateway = {
      fetchIssue: mock.fn(async () => ({
        title: '',
        body: 'body',
        labels: [],
      })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => ({ number: 1 })),
      listSubIssues: mock.fn(async () => []),
    };

    const useCase = new FetchStoryUseCase(issueGateway as never, silentLogger);
    const { WorkflowError } = await import('../../../src/domain/errors/WorkflowError.js');

    await assert.rejects(
      () => useCase.execute(42),
      (err) => {
        assert.ok(err instanceof WorkflowError);
        return true;
      },
    );
  });
});
