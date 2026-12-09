import { ChildProcess, fork, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isRunningAsSea } from '../sea_runtime';
import {
  isWorkerToParentMessage,
  ParentToWorkerMessage,
  WorkerToParentMessage,
} from './ipc_protocol';

export interface MatchWorkerHandle {
  readonly pid: number | undefined;
  send(msg: ParentToWorkerMessage): void;
  kill(signal?: NodeJS.Signals): void;
  onMessage(handler: (msg: WorkerToParentMessage) => void): void;
  onExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void): void;
  onError(handler: (err: Error) => void): void;
}

export type MatchWorkerSpawner = (roomId: string) => MatchWorkerHandle;

function spawnWorkerChild(env: NodeJS.ProcessEnv): ChildProcess {
  if (isRunningAsSea()) {
    return spawn(process.execPath, ['--match-worker'], {
      env,
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
  }

  const moduleUrl = import.meta.url;
  if (typeof moduleUrl === 'string' && moduleUrl.length > 0) {
    const currentDir = path.dirname(fileURLToPath(moduleUrl));
    const isTsRuntime = moduleUrl.endsWith('.ts');
    const scriptPath = path.join(currentDir, isTsRuntime ? 'match_worker.ts' : 'match_worker.js');
    const execArgv = isTsRuntime ? ['--import', 'tsx'] : [];
    return fork(scriptPath, [], {
      execArgv,
      env,
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
  }

  const bundlePath = process.argv[1];
  if (!bundlePath) {
    throw new Error('Cannot determine server bundle path for spawning match worker.');
  }
  return spawn(process.execPath, [bundlePath, '--match-worker'], {
    env,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
}

/**
 * Spawns an isolated Node.js child process for a single IN_GAME MatchRoom.
 */
export function forkMatchWorkerProcess(_roomId: string): MatchWorkerHandle {
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ZOONEXUS_SKIP_ENV_FILE: '1',
  };
  const child = spawnWorkerChild(childEnv);

  return {
    get pid() {
      return child.pid;
    },
    send(msg: ParentToWorkerMessage): void {
      if (child.connected && !child.killed) {
        child.send(msg);
      }
    },
    kill(signal?: NodeJS.Signals): void {
      if (!child.killed) {
        child.kill(signal);
      }
    },
    onMessage(handler: (msg: WorkerToParentMessage) => void): void {
      child.on('message', (raw: unknown) => {
        if (isWorkerToParentMessage(raw)) {
          handler(raw);
        }
      });
    },
    onExit(handler: (code: number | null, signal: NodeJS.Signals | null) => void): void {
      child.on('exit', handler);
    },
    onError(handler: (err: Error) => void): void {
      child.on('error', handler);
    },
  };
}
