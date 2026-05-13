import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { PlanTasksUseCase } from '../../../src/application/usecases/PlanTasksUseCase.js';
import { WorkflowError } from '../../../src/domain/errors/WorkflowError.js';
import type { StoryIssue } from '../../../src/domain/entities/StoryIssue.js';
import type { CollectedDocument } from '../../../src/application/ports/IDocCollector.js';

const mockStory: StoryIssue = {
  number: 42,
  title: 'Test Story',
  body: 'Story body',
  labels: ['ai-workflow:issue:type:story'],
};

const mockDocs: CollectedDocument[] = [];

const validTaskPlanJson = JSON.stringify({
  tasks: [
    {
      title: 'Task 1',
      summary: 'First task',
      requirements: ['req1'],
      completionCriteria: ['ac1'],
      technicalContext: 'context',
      dependsOn: [],
    },
  ],
});

const silentLogger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

describe('PlanTasksUseCase', () => {
  it('parses valid JSON response from AI', async () => {
    const aiService = { invoke: mock.fn(async () => `\`\`\`json\n${validTaskPlanJson}\n\`\`\``) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new PlanTasksUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/tmp' },
    );

    const plan = await useCase.execute(mockStory, mockDocs, 'README.md');
    assert.equal(plan.tasks.length, 1);
    assert.equal(plan.tasks[0]!.title, 'Task 1');
    assert.equal(plan.tasks[0]!.summary, 'First task');
  });

  it('parses JSON without code fences', async () => {
    const aiService = { invoke: mock.fn(async () => validTaskPlanJson) };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new PlanTasksUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/tmp' },
    );

    const plan = await useCase.execute(mockStory, mockDocs, 'README.md');
    assert.equal(plan.tasks.length, 1);
  });

  it('throws WorkflowError when AI returns invalid JSON', async () => {
    const aiService = { invoke: mock.fn(async () => 'This is not JSON at all') };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new PlanTasksUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/tmp' },
    );

    await assert.rejects(() => useCase.execute(mockStory, mockDocs, 'README.md'), WorkflowError);
  });

  it('throws WorkflowError when tasks array is missing', async () => {
    const aiService = {
      invoke: mock.fn(async () => JSON.stringify({ notTasks: [] })),
    };
    const promptRenderer = { render: mock.fn(async () => 'prompt') };

    const useCase = new PlanTasksUseCase(
      aiService as never,
      promptRenderer as never,
      silentLogger,
      { workingDir: '/tmp' },
    );

    await assert.rejects(() => useCase.execute(mockStory, mockDocs, 'README.md'), WorkflowError);
  });
});
