// SPDX-License-Identifier: MIT
import { once } from 'node:events';
import { createServer } from 'node:http';
import { existsSync, readFileSync, realpathSync, renameSync } from 'node:fs';
import { join, relative } from 'node:path';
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
  generate('init', '--buildTargetName=compile', '--startTargetName=serve');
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
  const manifest = json('package.json');
  // The Jest sibling has no package.json and may be under an ESM root.
  manifest.type = 'module';
  const version = manifest.devDependencies.nx;
  manifest.devDependencies['@nx/vitest'] = version;
  manifest.devDependencies['@nx/jest'] = version;
  write(root, 'package.json', manifest);
  yarn(['install']);
  const workspace = json('nx.json');
  workspace.plugins.push(
    {
      plugin: '@nx/vitest',
      options: { testTargetName: 'unit', ciTargetName: 'unit-ci' },
    },
    {
      plugin: '@nx/jest/plugin',
      options: { targetName: 'unit', ciTargetName: 'unit-ci' },
    }
  );
  write(root, 'nx.json', workspace);
  nx('graph', '--file', join(root, '.nx/graph.json'));
  const { graph } = json('.nx/graph.json');
  expect(graph.dependencies['api-e2e']).toContainEqual(
    expect.objectContaining({ target: 'api', type: 'implicit' })
  );
  for (const [name, path] of [
    ['api-e2e', 'checks/api'],
    ['worker-e2e', 'apps/worker-e2e'],
  ]) {
    const data = graph.nodes[name].data;
    expect(data.sourceRoot).toBe(path + '/test');
    expect(Object.keys(data.targets)).toEqual(['e2e']);
    yarn(['tsc', '--noEmit', '-p', path]);
  }
  const target = graph.nodes['api-e2e'].data.targets.e2e;
  expect(target.cache).toBe(false);
  expect(target.dependsOn).toContainEqual({
    projects: ['api'],
    target: 'compile',
  });
  const affected = (file: string) =>
    JSON.parse(
      nx('show', 'projects', '--affected', '--files=' + file, '--json')
    );
  expect(affected('apps/api/src/main.ts')).toEqual(
    expect.arrayContaining(['api', 'api-e2e'])
  );
  const test = 'checks/api/test/app.e2e-spec.ts';
  expect(affected(test)).toEqual(['api-e2e']);
  const record =
    "import { writeFileSync } from 'node:fs';\nwriteFileSync('listener.txt', process.env.NEST_E2E_URL!);\n";
  const original = read(test);
  write(root, test, record + original);
  const existing = [
    'e2e-project',
    '--project=api',
    '--e2eDirectory=checks/api',
  ] as const;
  generate(...existing);
  expect(read(test)).toBe(record + original);
  write(
    root,
    'checks/api/test/second.e2e-spec.ts',
    record.replace('listener.txt', 'second.txt') + original
  );
  const jest = 'apps/worker-e2e/test/app.e2e-spec.ts';
  write(root, jest, record + read(jest));
  for (const [target, spec] of [
    ['test', 'src/app.controller.spec.ts'],
    ['test:e2e', 'test/app.e2e-spec.ts'],
  ]) {
    const report = target.replace(':', '-') + '.json';
    nx('run', 'api:' + target, '--reporter=json', '--outputFile=' + report);
    const results = json('apps/api/' + report).testResults;
    expect(results).toHaveLength(1);
    expect(
      relative(
        realpathSync(join(root, 'apps/api')),
        results[0].name
      ).replaceAll('\\', '/')
    ).toBe(spec);
  }
  expect(existsSync(join(root, 'checks/api/listener.txt'))).toBe(false);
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
  expect(read('checks/api/second.txt')).toBe(url);
  const workerUrl = read('apps/worker-e2e/listener.txt');
  expect(url).not.toBe(workerUrl);
  for (const address of [url, workerUrl])
    await expect(fetch(address)).rejects.toThrow();
  write(root, test, read(test).replace('Hello World!', 'wrong response'));
  expect(() => nx('run', 'api-e2e:e2e')).toThrow(/wrong response/);
  await expect(fetch(read('checks/api/listener.txt'))).rejects.toThrow();
  write(root, test, original);
  const recovered = nx('run', 'api-e2e:e2e');
  expect(recovered).toMatch(/api:compile\s+\[local cache/);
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
  // Run a 0.2.2 sibling, then follow the documented backup and regeneration path.
  const directory = join(root, 'checks/api');
  const previous = json('checks/api/project.json');
  renameSync(directory, join(suite.root, 'typed'));
  write(root, 'checks/api/project.json', {
    ...previous,
    sourceRoot: 'checks/api/src',
  });
  write(
    root,
    'checks/api/suite.config.mjs',
    "export default { test: { globals: true, include: ['src/**/*.http.mjs'], pool: 'threads' } };"
  );
  const legacy = `test('custom route', async () => {
    expect((await fetch(process.env.NEST_E2E_URL + '/')).status).toBe(200);
  });`;
  write(root, 'checks/api/src/app.http.mjs', legacy);
  generate(...existing);
  expect(read('checks/api/src/app.http.mjs')).toBe(legacy);
  expect(existsSync(join(root, test))).toBe(false);
  nx('run', 'api-e2e:e2e');
  renameSync(directory, join(suite.root, 'legacy'));
  generate(...existing);
  expect(read(test)).toBe(original);
  write(
    root,
    test,
    "import { appUrl } from './support/http';\n" +
      legacy.replace("process.env.NEST_E2E_URL + '/'", "appUrl('/')")
  );
  nx('run', 'api-e2e:e2e');
  const config = json('checks/api/project.json');
  config.targets.e2e.dependsOn = [];
  write(root, 'checks/api/project.json', config);
  expect(() => nx('run', 'api-e2e:e2e')).toThrow(/build prerequisite/);
}, 300_000);
