import { spawn } from 'node:child_process';
import { ensureNeutralinoBinaries } from './shared/neutralino';

const args = process.argv.slice(2);
const isApp = args.includes('--app');
const remainingArgs = args.filter((arg) => arg !== '--app');

if (isApp) {
  ensureNeutralinoBinaries();

  console.log('Starting Zoonexus desktop application in dev mode...');
  const child = spawn('pnpm', ['exec', 'neu', 'run', ...remainingArgs], {
    stdio: 'inherit',
    shell: true,
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
} else {
  const child = spawn('pnpm', ['--filter', '@zoonexus/client', 'dev', ...remainingArgs], {
    stdio: 'inherit',
    shell: true,
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}
