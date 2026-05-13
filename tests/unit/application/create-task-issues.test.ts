import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { CreateTaskIssuesUseCase } from '../../../src/application/usecases/CreateTaskIssuesUseCase.js';
import type { TaskPlan } from '../../../src/domain/entities/TaskPlan.js';

const mockPlan: TaskPlan = {
  tasks: [
    {
      title: 'Task 1',
      summary: 'First task summary',
      requirements: ['req1', 'req2'],
      completionCriteria: ['ac1'],
      technicalContext: 'some context',
      dependsOn: [],
    },
    {
      title: 'Task 2',
      summary: 'Second task summary',
      requirements: ['req3'],
      completionCriteria: ['ac2'],
      technicalContext: 'other context',
      dependsOn: [0],
    },
  ],
};

const silentLogger = { step: mock.fn(), info: mock.fn(), error: mock.fn() };

describe('CreateTaskIssuesUseCase', () => {
  it('creates sub-issues for each planned task', async () => {
    const createdIssues = [{ number: 101 }, { number: 102 }];
    let callCount = 0;

    const issueGateway = {
      fetchIssue: mock.fn(async () => ({ title: '', body: '', labels: [] })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => createdIssues[callCount++] ?? { number: 999 }),
      listSubIssues: mock.fn(async () => []),
    };

    const useCase = new CreateTaskIssuesUseCase(issueGateway as never, silentLogger);
    const result = await useCase.execute(42, mockPlan, false);

    assert.equal(issueGateway.createSubIssue.mock.callCount(), 2);
    assert.equal(result.length, 2);
    assert.equal(result[0]!.number, 101);
    assert.equal(result[1]!.number, 102);
  });

  it('skips creating sub-issues with duplicate titles', async () => {
    const issueGateway = {
      fetchIssue: mock.fn(async () => ({ title: '', body: '', labels: [] })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => ({ number: 201 })),
      listSubIssues: mock.fn(async () => [{ number: 99, title: 'Task 1' }]),
    };

    const useCase = new CreateTaskIssuesUseCase(issueGateway as never, silentLogger);
    const result = await useCase.execute(42, mockPlan, false);

    // Task 1 is skipped (already exists), Task 2 is created
    assert.equal(issueGateway.createSubIssue.mock.callCount(), 1);
    assert.equal(result.length, 2);
    assert.equal(result[0]!.number, 99); // existing
    assert.equal(result[1]!.number, 201); // newly created
  });

  it('returns dry-run previews without calling createSubIssue', async () => {
    const issueGateway = {
      fetchIssue: mock.fn(async () => ({ title: '', body: '', labels: [] })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => ({ number: 1 })),
      listSubIssues: mock.fn(async () => []),
    };

    const useCase = new CreateTaskIssuesUseCase(issueGateway as never, silentLogger);
    const result = await useCase.execute(42, mockPlan, true);

    assert.equal(issueGateway.createSubIssue.mock.callCount(), 0);
    assert.equal(result.length, 2);
    assert.ok(result[0]!.number < 0); // negative numbers for dry-run
  });

  it('passes READY label when creating sub-issues', async () => {
    const issueGateway = {
      fetchIssue: mock.fn(async () => ({ title: '', body: '', labels: [] })),
      listReadyIssues: mock.fn(async () => []),
      updateLabels: mock.fn(async () => {}),
      createSubIssue: mock.fn(async () => ({ number: 301 })),
      listSubIssues: mock.fn(async () => []),
    };

    const useCase = new CreateTaskIssuesUseCase(issueGateway as never, silentLogger);
    await useCase.execute(42, { tasks: [mockPlan.tasks[0]!] }, false);

    const callArgs = issueGateway.createSubIssue.mock.calls[0] as unknown as {
      arguments: [number, string, string, string[]];
    };
    assert.ok(callArgs.arguments[3].includes('aigile:task:status:ready'));
    assert.ok(callArgs.arguments[3].includes('aigile:issue:type:task'));
  });
});
