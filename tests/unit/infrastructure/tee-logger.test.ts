import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TeeLogger } from '../../../src/infrastructure/logger/TeeLogger.js';

describe('TeeLogger', () => {
  const testDir = join(tmpdir(), 'ai-workflow-test-tee-logger');

  const cleanup = () => {
    if (existsSync(testDir)) rmSync(testDir, { recursive: true, force: true });
  };

  it('creates a new log file when it does not exist', () => {
    cleanup();
    mkdirSync(testDir, { recursive: true });
    const filePath = join(testDir, 'task_1.txt');

    const logger = new TeeLogger(filePath);
    logger.info('hello');

    const content = readFileSync(filePath, 'utf-8');
    assert.ok(content.includes('hello'));
    cleanup();
  });

  it('appends to existing log file instead of overwriting', () => {
    cleanup();
    mkdirSync(testDir, { recursive: true });
    const filePath = join(testDir, 'task_2.txt');

    // 1回目の実行
    const logger1 = new TeeLogger(filePath);
    logger1.info('first run message');

    const afterFirst = readFileSync(filePath, 'utf-8');
    assert.ok(afterFirst.includes('first run message'), 'first run message should be present');

    // 2回目の実行（同じファイル）
    const logger2 = new TeeLogger(filePath);
    logger2.info('second run message');

    const afterSecond = readFileSync(filePath, 'utf-8');
    assert.ok(
      afterSecond.includes('first run message'),
      'first run message should still be present after second run',
    );
    assert.ok(afterSecond.includes('second run message'), 'second run message should be appended');
    cleanup();
  });

  it('adds a run separator header when appending to existing file', () => {
    cleanup();
    mkdirSync(testDir, { recursive: true });
    const filePath = join(testDir, 'task_3.txt');

    const logger1 = new TeeLogger(filePath);
    logger1.info('first run');

    const logger2 = new TeeLogger(filePath);
    logger2.info('second run');

    const content = readFileSync(filePath, 'utf-8');
    assert.ok(content.includes('新しい実行'), 'run separator should be added before second run');
    cleanup();
  });

  it('logs step, info, and error messages', () => {
    cleanup();
    mkdirSync(testDir, { recursive: true });
    const filePath = join(testDir, 'task_4.txt');

    const logger = new TeeLogger(filePath);
    logger.step('1/4', 'Phase label');
    logger.info('Info message');
    logger.error('Error message');

    const content = readFileSync(filePath, 'utf-8');
    assert.ok(content.includes('Phase 1/4'));
    assert.ok(content.includes('Phase label'));
    assert.ok(content.includes('Info message'));
    assert.ok(content.includes('Error message'));
    cleanup();
  });
});
