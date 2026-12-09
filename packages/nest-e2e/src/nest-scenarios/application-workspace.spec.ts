// SPDX-License-Identifier: MIT
import {
  appendFileSync,
  existsSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createInstalledConsumer } from '../installed-consumer';
import { snapshotFiles, usePackedPlugin } from '../packed-plugin';
import { assertHttp } from '../rspack-consumer';

const suite = usePackedPlugin();
it('registers a fresh Yarn app and verifies native lifecycle ownership, script preservation and cache restoration', async () => {
  const root = join(suite.root, 'workspace-registration');
  const { yarn, env, yarnConfig } = createInstalledConsumer(
    root,
    suite.tarball,
    {}
  );
  // Resolve from the installed tarball, not the repository or Nx's own copy.
  const pluginManifest = join(
    root,
    'node_modules/@anarchitects/nest/package.json'
  );
  expect(
    JSON.parse(readFileSync(pluginManifest, 'utf8')).dependencies.minimatch
  ).toBe('11.0.9');
  const pluginRequire = createRequire(pluginManifest);
  expect(pluginRequire('minimatch/package.json').version).toBe('11.0.9');
  const manifestPath = join(root, 'package.json');
  const before = readFileSync(manifestPath, 'utf8');
  const lock = readFileSync(join(root, 'yarn.lock'), 'utf8');
  const generate = [
    'nx',
    'g',
    '@anarchitects/nest:application',
    'api',
    '--directory=apps/shop/api',
    '--packageManager=yarn',
    '--skipInstall',
    '--no-interactive',
  ];
  yarn([...generate, '--dry-run']);
  expect(readFileSync(manifestPath, 'utf8')).toBe(before);
  expect(readFileSync(join(root, 'yarn.lock'), 'utf8')).toBe(lock);
  expect(existsSync(join(root, 'apps/shop/api'))).toBe(false);
  yarn(generate);
  expect(readFileSync(join(root, 'yarn.lock'), 'utf8')).toBe(lock);
  expect(JSON.parse(readFileSync(manifestPath, 'utf8'))).toEqual({
    ...JSON.parse(before),
    workspaces: ['apps/shop/api'],
  });
  const registered = readFileSync(manifestPath, 'utf8');
  yarn(generate);
  expect(readFileSync(manifestPath, 'utf8')).toBe(registered);
  expect(readFileSync(join(root, 'yarn.lock'), 'utf8')).toBe(lock);
  yarn(['install']);
  const project = JSON.parse(
    yarn(['nx', 'show', 'project', 'api', '--json'], undefined, true)
  );
  expect(project.metadata.js.isInPackageManagerWorkspaces).toBe(true);
  const nativeManifest = readFileSync(
    join(root, 'apps/shop/api/package.json'),
    'utf8'
  );
  yarn([
    'nx',
    'run-many',
    '-t',
    'build',
    'test',
    'test:e2e',
    'lint',
    '-p',
    'api',
    '--skipNxCache',
    '--parallel=1',
    '--output-style=static',
  ]);
  expect(readFileSync(join(root, 'apps/shop/api/package.json'), 'utf8')).toBe(
    nativeManifest
  );
  expect(readFileSync(join(root, '.yarnrc.yml'), 'utf8')).toBe(yarnConfig);

  const appRoot = join(root, 'apps/shop/api');
  expect(project.targets.build).toMatchObject({
    executor: 'nx:run-commands',
    cache: true,
    outputs: ['{projectRoot}/dist', '{projectRoot}/tsconfig.build.tsbuildinfo'],
    inputs: expect.arrayContaining([
      '!{projectRoot}/tsconfig.build.tsbuildinfo',
    ]),
    options: { command: 'nest build', cwd: 'apps/shop/api' },
  });
  expect(project.targets.start).toMatchObject({
    continuous: true,
    cache: false,
    options: { command: 'nest start', cwd: 'apps/shop/api' },
  });
  expect(project.targets.lint.executor).toBe('nx:run-script');
  await assertHttp(root, env, 'api:start', '/', 'Hello World!');

  const manifest = JSON.parse(nativeManifest);
  manifest.scripts.build = `node -e "console.log('custom-build-script')"`;
  manifest.scripts.extra = `node -e "console.log('extra-script')"`;
  const saveManifest = () =>
    writeFileSync(join(appRoot, 'package.json'), JSON.stringify(manifest));
  saveManifest();
  expect(yarn(['build'], undefined, true, appRoot)).toContain(
    'custom-build-script'
  );
  const resolved = () =>
    JSON.parse(
      yarn(['nx', 'show', 'project', 'api', '--json'], undefined, true)
    ).targets;
  expect(resolved().extra).toBeUndefined();
  manifest.nx.includedScripts.push('extra');
  saveManifest();
  expect(yarn(['nx', 'run', 'api:extra'])).toContain('extra-script');

  appendFileSync(join(root, '.gitignore'), '\n**/dist/\n');
  const output = join(appRoot, 'dist');
  const buildInfo = join(appRoot, 'tsconfig.build.tsbuildinfo');
  rmSync(output, { recursive: true, force: true });
  rmSync(buildInfo, { force: true });
  yarn(['nx', 'run', 'api:build']);
  const built = snapshotFiles(output);
  const metadata = readFileSync(buildInfo);
  expect(built['main.js']).toBeTruthy();
  for (const deleteMetadata of [false, true]) {
    rmSync(output, { recursive: true });
    if (deleteMetadata) rmSync(buildInfo);
    expect(yarn(['nx', 'run', 'api:build'])).toMatch(
      /local cache|read the output from the cache|existing outputs match the cache|1\/1 hit/
    );
    expect(snapshotFiles(output)).toEqual(built);
    expect(readFileSync(buildInfo)).toEqual(metadata);
  }

  yarn([
    'nx',
    'g',
    '@anarchitects/nest:init',
    '--buildTargetName=compile',
    '--startTargetName=serve',
    '--no-interactive',
  ]);
  yarn([
    'nx',
    'g',
    '@anarchitects/nest:application',
    'worker',
    '--directory=apps/shop/worker',
    '--type=cjs',
    '--skipInstall',
    '--no-interactive',
  ]);
  yarn(['install']);
  const worker = JSON.parse(
    yarn(['nx', 'show', 'project', 'worker', '--json'], undefined, true)
  );
  expect(worker.targets.build).toMatchObject({
    executor: 'nx:run-script',
    options: { script: 'build' },
  });
  expect(worker.targets.start).toMatchObject({
    executor: 'nx:run-script',
    options: { script: 'start' },
  });
  expect(worker.targets.compile.options.command).toBe('nest build');
  expect(worker.targets.serve.continuous).toBe(true);
  yarn([
    'nx',
    'g',
    '@anarchitects/nest:resource',
    'orders',
    '--project=api',
    '--type=rest',
    '--crud',
    '--no-interactive',
  ]);
  yarn(['nx', 'run', 'api:test']);
  yarn(['nx', 'run', 'api:compile']);
  const configured = JSON.parse(
    yarn(['nx', 'show', 'project', 'api', '--json'], undefined, true)
  );
  expect(configured.targets.compile.cache).toBe(true);
  expect(configured.targets.serve.continuous).toBe(true);
  await assertHttp(
    root,
    env,
    'api:serve',
    '/orders',
    'This action returns all orders'
  );
}, 360_000);
