// SPDX-License-Identifier: MIT
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInstalledConsumer } from '../installed-consumer';
import { snapshotFiles, usePackedPlugin, write } from '../packed-plugin';

const suite = usePackedPlugin();

it('schedules independent HTTP projects without replacing native tests', async () => {
  const root = join(suite.root, 'http projects');
  const { yarn } = createInstalledConsumer(root, suite.tarball, {
    nx: JSON.parse(
      readFileSync(join(__dirname, '../../../../package.json'), 'utf8')
    ).devDependencies.nx,
  });
  const read = (file: string) => readFileSync(join(root, file), 'utf8');
  const json = (file: string) => JSON.parse(read(file));
  const nx = (...args: string[]) => yarn(['nx', ...args], undefined, true);
  const generate = (name: string, ...args: string[]) =>
    nx('g', '@anarchitects/nest:' + name, ...args, '--no-interactive');
  const app = [
    'application',
    'api',
    '--directory=apps/api',
    '--skipInstall',
  ] as const;
  const before = read('package.json');
  expect(() => generate(...app, '--e2eProject=separate', '--no-spec')).toThrow(
    /no-spec/
  );
  generate(...app, '--e2eProject=separate', '--dry-run');
  expect(existsSync(join(root, 'apps'))).toBe(false);
  expect(read('package.json')).toBe(before);
  write(root, 'apps/api-e2e/notes.txt', 'preserve');
  expect(() => generate(...app, '--e2eProject=separate')).toThrow(
    /Cannot add api-e2e/
  );
  expect(existsSync(join(root, 'apps/api'))).toBe(false);
  expect(read('package.json')).toBe(before);
  write(root, 'nx.json', {
    ...json('nx.json'),
    generators: {
      '@anarchitects/nest:application': { e2eProject: 'separate' },
    },
  });
  generate(...app, '--e2eDirectory=checks/api');
  generate(...app, '--e2eDirectory=checks/api');
  expect(read('apps/api-e2e/notes.txt')).toBe('preserve');
  generate(
    'application',
    'worker',
    '--directory=apps/worker',
    '--type=cjs',
    '--e2eProject=native',
    '--skipInstall'
  );
  expect(existsSync(join(root, 'apps/worker-e2e'))).toBe(false);
  const worker = snapshotFiles(join(root, 'apps/worker'));
  const add = ['e2e-project', '--project=worker'] as const;
  generate(...add, '--dry-run');
  expect(existsSync(join(root, 'apps/worker-e2e'))).toBe(false);
  generate(...add);
  generate(...add);
  expect(snapshotFiles(join(root, 'apps/worker'))).toEqual(worker);
  yarn(['install']);
  nx('graph', '--file', join(root, '.nx/graph.json'));
  const { graph } = json('.nx/graph.json');
  expect(graph.dependencies['api-e2e']).toContainEqual(
    expect.objectContaining({ target: 'api', type: 'implicit' })
  );
  expect(Object.keys(graph.nodes['api-e2e'].data.targets)).toEqual(['e2e']);
  const target = graph.nodes['api-e2e'].data.targets.e2e;
  expect(target.cache).toBe(false);
  expect(target.dependsOn).toContainEqual({
    projects: ['api'],
    target: 'build',
  });
  const affected = (file: string) =>
    JSON.parse(
      nx('show', 'projects', '--affected', '--files=' + file, '--json')
    );
  expect(affected('apps/api/src/main.ts')).toEqual(
    expect.arrayContaining(['api', 'api-e2e'])
  );
  const test = 'checks/api/src/app.http.mjs';
  expect(affected(test)).toEqual(['api-e2e']);
  nx('run', 'api:test');
  nx('run', 'api:test:e2e');
  const record =
    "fs.writeFileSync('listener.txt', process.env.NEST_E2E_URL);\n";
  const original = read(test);
  write(root, test, "import fs from 'node:fs';\n" + record + original);
  const jest = 'apps/worker-e2e/src/app.http.cjs';
  write(root, jest, "const fs = require('node:fs');\n" + record + read(jest));
  nx(
    'run-many',
    '-t',
    'e2e',
    '-p',
    'api-e2e',
    'worker-e2e',
    '--parallel=2',
    '--output-style=static'
  );
  const url = read('checks/api/listener.txt');
  const workerUrl = read('apps/worker-e2e/listener.txt');
  expect(url).not.toBe(workerUrl);
  for (const address of [url, workerUrl])
    await expect(fetch(address)).rejects.toThrow();
  write(root, test, read(test).replace('Hello World!', 'wrong response'));
  expect(() => nx('run', 'api-e2e:e2e')).toThrow(/wrong response/);
  await expect(fetch(read('checks/api/listener.txt'))).rejects.toThrow();
  write(root, test, original);
  const recovered = nx('run', 'api-e2e:e2e');
  expect(recovered).toMatch(/api:build\s+\[local cache/);
  expect(recovered).not.toMatch(/api-e2e:e2e\s+\[local cache/);
  expect(() => nx('run', 'api-e2e:e2e', '--startupTimeout=1')).toThrow(
    /did not listen/
  );
  const main = 'apps/api/src/main.ts';
  const bootstrap = read(main);
  const foreign = createServer((_, response) =>
    response.end('occupied')
  ).listen(0, '127.0.0.1');
  try {
    await once(foreign, 'listening');
    const address = foreign.address();
    if (!address || typeof address === 'string')
      throw new Error('Expected TCP');
    write(
      root,
      main,
      bootstrap.replace('process.env.PORT ?? 3000', String(address.port))
    );
    expect(() => nx('run', 'api-e2e:e2e')).toThrow(
      /requires the Nest bootstrap/
    );
    const response = await fetch('http://127.0.0.1:' + address.port);
    expect(await response.text()).toBe('occupied');
  } finally {
    foreign.close();
  }
  write(
    root,
    main,
    bootstrap.replace(
      'await app.listen',
      "throw new Error('bootstrap failure');\n  await app.listen"
    )
  );
  expect(() => nx('run', 'api-e2e:e2e')).toThrow(/bootstrap failure/);
  write(root, main, bootstrap);
  const config = json('checks/api/project.json');
  config.targets.e2e.dependsOn = [];
  write(root, 'checks/api/project.json', config);
  expect(() => nx('run', 'api-e2e:e2e')).toThrow(/build prerequisite/);
}, 300_000);
