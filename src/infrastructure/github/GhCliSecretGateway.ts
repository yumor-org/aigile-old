import { spawn } from 'node:child_process';
import type { ISecretGateway } from '../../application/ports/ISecretGateway.js';

export class GhCliSecretGateway implements ISecretGateway {
  async setRepoSecret(name: string, value: string): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const child = spawn('gh', ['secret', 'set', name], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              `gh secret set ${name} failed (exit code ${code}): ${stderr.trim()}`,
            ),
          );
        }
      });
      child.stdin?.end(value);
    });
  }
}
