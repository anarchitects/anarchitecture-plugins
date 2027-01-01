// SPDX-License-Identifier: MIT
import { fork, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

export const runnerRanges = { vitest: '>=4 <6', jest: '^30' };
export type Runner = keyof typeof runnerRanges;

// Keep both generations out of the Nx unit plugins' *.config* discovery.
export const httpConfigs = {
  vitest: { typed: 'vitest.e2e.config.ts', legacy: 'suite.config.mjs' },
  jest: { typed: 'jest.e2e.config.cjs', legacy: 'suite.config.cjs' },
};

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
  ci?: { spec: string; env: string[] };
}

export async function runHttpSuite(suite: Suite) {
  if (!suite.ci) {
    const env = { ...process.env };
    delete env.NEST_E2E_SPEC;
    return runWithEnvironment(suite, env);
  }
  const scratch = mkdtempSync(join(tmpdir(), 'nest-e2e-'));
  try {
    const env: NodeJS.ProcessEnv = {
      CI: 'true',
      NODE_ENV: 'test',
      TZ: 'UTC',
      HOME: scratch,
      USERPROFILE: scratch,
      TEMP: scratch,
      TMP: scratch,
      TMPDIR: scratch,
    };
    for (const key of [
      'PATH',
      'SystemRoot',
      'ComSpec',
      'PATHEXT',
      ...suite.ci.env,
    ]) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    return await runWithEnvironment(suite, env);
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function runWithEnvironment(
  { entry, appRoot, directory, runner, bin, startupTimeout, ci }: Suite,
  env: NodeJS.ProcessEnv
) {
  const configs = Object.values(httpConfigs[runner]).filter((file) =>
    existsSync(join(directory, file))
  );
  if (configs.length !== 1 || (ci && configs[0] !== httpConfigs[runner].typed))
    throw new Error(
      `Expected one HTTP E2E configuration for ${runner} in ${directory}.`
    );
  const server = fork(entry, [], {
    cwd: appRoot,
    env: { ...env, PORT: '0', HOST: '127.0.0.1' },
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
    const args = [
      runner === 'vitest' ? 'run' : '--runInBand',
      '--config',
      configs[0],
    ];
    if (ci) {
      // Runner caches are local mutable state. Nx owns replay for each spec.
      args.push('--no-cache');
      if (runner === 'jest') args.push('--runTestsByPath', ci.spec);
      // Vitest CLI filters match substrings. The generated include is exact.
      else env.NEST_E2E_SPEC = ci.spec;
    }
    tests = spawn(process.execPath, [bin, ...args], {
      cwd: directory,
      stdio: 'inherit',
      env: { ...env, NEST_E2E_URL: `http://127.0.0.1:${port}` },
    });
    const [code] = await Promise.race([once(tests, 'exit'), failed]);
    return code === 0;
  } finally {
    process.off('SIGINT', cancel);
    process.off('SIGTERM', cancel);
    await Promise.all([stop(server), ...(tests ? [stop(tests)] : [])]);
  }
}
