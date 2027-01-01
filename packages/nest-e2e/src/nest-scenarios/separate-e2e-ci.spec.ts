// SPDX-License-Identifier: MIT
import { existsSync, readFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createInstalledConsumer } from '../installed-consumer';
import { usePackedPlugin, write } from '../packed-plugin';

const suite = usePackedPlugin();

it('splits only opted-in HTTP tests and replays controlled results', async () => {
  const root = join(suite.root, 'http ci');
  const read = (file: string) => readFileSync(join(root, file), 'utf8');
  const { yarn, env } = createInstalledConsumer(root, suite.tarball, {
    nx: JSON.parse(
      readFileSync(join(__dirname, '../../../../package.json'), 'utf8')
    ).devDependencies.nx,
  });
  const nx = (...args: string[]) => yarn(['nx', ...args], undefined, true);
  const generate = (name: string, ...args: string[]) =>
    nx('g', '@anarchitects/nest:' + name, ...args, '--no-interactive');
  generate('init', '--buildTargetName=compile', '--startTargetName=serve');
  generate(
    'application',
    'api',
    '--directory=apps/api',
    '--skipInstall',
    '--e2eProject=separate',
    '--e2eCi'
  );
  generate(
    'application',
    'worker',
    '--directory=apps/worker',
    '--type=cjs',
    '--skipInstall'
  );
  generate('e2e-project', '--project=worker', '--e2eCi');
  yarn(['install']);

  // Record actual executions outside project inputs. Cached terminal text
  // alone cannot establish that a runner or bootstrap was skipped.
  const path = 'apps/api-e2e/test/app.e2e-spec.ts';
  const nested = 'apps/api-e2e/test/nested/test/app.e2e-spec.ts';
  const worker = 'apps/worker-e2e/test/app.e2e-spec.ts';
  const observe = (name: string) => `import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
appendFileSync('../../.nx/${name}.log', JSON.stringify({
  url: process.env.NEST_E2E_URL, scratch: tmpdir(), mode: process.env.NEST_E2E_INPUT_MODE,
  leaked: !!process.env.PRIVATE_SENTINEL,
}) + '\\n');
`;
  const records = (name: string) =>
    read('.nx/' + name + '.log')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
  const original = read(path);
  write(root, path, observe('app') + original);
  write(
    root,
    nested,
    observe('nested') + original.replace('./support', '../../support')
  );
  write(root, worker, observe('worker') + read(worker));
  write(root, 'apps/api-e2e/nest-e2e-ci.json', {
    cache: true,
    env: ['NEST_E2E_INPUT_MODE'],
  });
  env.NEST_E2E_INPUT_MODE = 'blue';
  env.PRIVATE_SENTINEL = 'must stay outside the task';
  const targets = () =>
    JSON.parse(nx('show', 'project', 'api-e2e', '--json')).targets;
  const first = 'e2e-ci--test/app.e2e-spec.ts';
  const second = 'e2e-ci--test/nested/test/app.e2e-spec.ts';
  const tasks = targets();
  expect(tasks.e2e.cache).toBe(false);
  expect(tasks['e2e-ci'].dependsOn).toEqual([first, second]);
  expect(tasks[first].dependsOn).toEqual([
    { projects: ['api'], target: 'compile' },
  ]);
  expect(tasks[first].cache).toBe(true);
  nx('run', 'api:compile');
  const benchmark = (target: string) => {
    const start = Date.now();
    const result = nx('run', 'api-e2e:' + target, '--parallel=2');
    process.stderr.write(`[http-ci] ${target} ${Date.now() - start}ms\n`);
    return result;
  };
  benchmark('e2e');
  expect(records('app')[0].url).toBe(records('nested')[0].url);
  const split = benchmark('e2e-ci');
  expect(split.match(/> nx run api:compile/g)).toHaveLength(1);
  nx('run', 'worker-e2e:e2e-ci');
  const a = records('app')[1];
  const b = records('nested')[1];
  expect(a.url).not.toBe(b.url);
  expect(a.scratch).not.toBe(b.scratch);
  for (const attempt of [a, b, records('worker')[0]]) {
    expect(attempt.leaked).toBe(false);
    expect(existsSync(attempt.scratch)).toBe(false);
    await expect(fetch(attempt.url)).rejects.toThrow();
  }
  expect(a.mode).toBe('blue');
  expect(records('worker')[0].mode).toBeUndefined();
  benchmark('e2e-ci');
  expect(records('app')).toHaveLength(2);
  expect(records('nested')).toHaveLength(2);
  env.NEST_E2E_INPUT_MODE = 'green';
  const rerun = () => nx('run', 'api-e2e:' + first);
  rerun();
  expect(records('app')[2].mode).toBe('green');
  for (const file of [
    'apps/api-e2e/test/support/http.ts',
    'apps/api-e2e/vitest.e2e.config.ts',
    'apps/api/src/main.ts',
    'apps/api/package.json',
    'package.json',
  ]) {
    const before = records('app').length;
    write(root, file, read(file) + '\n');
    rerun();
    expect(records('app')).toHaveLength(before + 1);
  }
  const passing = read(path);
  write(root, path, passing.replace('Hello World!', 'wrong response'));
  expect(rerun).toThrow(/wrong response/);
  const failed = records('app').at(-1);
  expect(existsSync(failed.scratch)).toBe(false);
  await expect(fetch(failed.url)).rejects.toThrow();
  write(root, path, passing + '\n');
  expect(rerun()).toMatch(/api:compile\s+\[local cache/);
  expect(records('app').at(-1).scratch).not.toBe(failed.scratch);
  const renamed = 'apps/api-e2e/test/renamed.e2e-spec.ts';
  renameSync(join(root, nested), join(root, renamed));
  expect(targets()['e2e-ci'].dependsOn).toEqual([
    first,
    'e2e-ci--test/renamed.e2e-spec.ts',
  ]);
  unlinkSync(join(root, renamed));
  expect(targets()['e2e-ci'].dependsOn).toEqual([first]);
}, 300_000);
