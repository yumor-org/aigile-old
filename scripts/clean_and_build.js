import { rmSync, cpSync, chmodSync } from 'fs';
import { execSync } from 'child_process';

console.log('Cleaning dist/...');
rmSync('dist', { recursive: true, force: true });

console.log('Compiling TypeScript...');
execSync('tsc', { stdio: 'inherit' });

console.log('Copying assets...');
for (const dir of ['prompts', 'templates']) {
  cpSync(`src/${dir}`, `dist/src/${dir}`, { recursive: true });
}

console.log('Setting execute permission for CLI entrypoint...');
// Make the generated CLI entrypoint executable for npx/local shell execution.
chmodSync('dist/src/main.js', 0o755);

console.log('Build complete.');
