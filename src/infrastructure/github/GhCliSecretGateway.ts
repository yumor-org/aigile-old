import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ISecretGateway } from '../../application/ports/ISecretGateway.js';
import { bashExec } from '../shell/BashRunner.js';

export class GhCliSecretGateway implements ISecretGateway {
  async setRepoSecret(name: string, value: string): Promise<void> {
    const dir = await mkdtemp(join(tmpdir(), 'aigile-secret-'));
    const filePath = join(dir, 'value');
    try {
      await writeFile(filePath, value, { mode: 0o600 });
      await bashExec('gh', ['secret', 'set', name, '--body-file', filePath]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
