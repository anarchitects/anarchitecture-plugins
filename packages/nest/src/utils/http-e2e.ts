// SPDX-License-Identifier: MIT
import { fork, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';

export const runnerRanges = { vitest: '>=4 <6', jest: '^30' };
export type Runner = keyof typeof runnerRanges;

export function bootstrapFile(root: string, outDir: string, entry: string) {
  const candidates = [
    join(outDir, entry + '.js'),
    join(outDir, 'src', entry + '.js'),
  ].filter(existsSync);
  if (
    candidates.length !== 1 ||
    !outDir.startsWith(root + sep) ||
    !candidates[0].startsWith(outDir + sep) ||
    realpathSync(candidates[0]) !== candidates[0]
  )
    throw new Error(
      `Expected one compiled Nest ${entry}.js inside ${root}. Check the build target and clean stale outputs.`
    );
  return candidates[0];
}

async function stop(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  const exited = once(child, 'exit');
  const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
  try {
    child.kill('SIGTERM');
    await exited;
  } finally {
    clearTimeout(timer);
  }
}

interface Suite {
  entry: string;
  appRoot: string;
  directory: string;
  runner: Runner;
  bin: string;
  startupTimeout: number;
}

export async function runHttpSuite({
  entry,
  appRoot,
  directory,
  runner,
  bin,
  startupTimeout,
}: Suite) {
  const server = fork(entry, [], {
    cwd: appRoot,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1' },
    execArgv: ['--require', require.resolve('../executors/e2e/listener')],
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  let tests: ChildProcess | undefined;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const failed = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () =>
      reject(new Error('HTTP E2E interrupted.'))
    );
    server.once('error', reject);
    server.once('exit', (code, signal) =>
      reject(
        new Error(
          `Nest bootstrap exited before HTTP tests completed (${
            signal ?? code
          }).`
        )
      )
    );
  });
  process.once('SIGINT', cancel);
  process.once('SIGTERM', cancel);
  try {
    const listening = new Promise<number>((resolve) => {
      server.on('message', (message: { type?: string; port?: number }) => {
        if (
          message?.type === 'nest-http-listening' &&
          message.port &&
          Number.isInteger(message.port)
        )
          resolve(message.port);
      });
    });
    const deadline = AbortSignal.timeout(startupTimeout);
    const timeout = once(deadline, 'abort').then(() => {
      throw new Error(
        `Nest bootstrap did not listen within ${startupTimeout}ms.`
      );
    });
    const port = await Promise.race([listening, failed, timeout]);
    const args =
      runner === 'vitest'
        ? ['run', '--config', 'suite.config.mjs']
        : ['--runInBand', '--config', 'suite.config.cjs'];
    tests = spawn(process.execPath, [bin, ...args], {
      cwd: directory,
      stdio: 'inherit',
      env: { ...process.env, NEST_E2E_URL: `http://127.0.0.1:${port}` },
    });
    const [code] = await Promise.race([once(tests, 'exit'), failed]);
    return code === 0;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await Promise.all([stop(server), ...(tests ? [stop(tests)] : [])]);
  }
}
