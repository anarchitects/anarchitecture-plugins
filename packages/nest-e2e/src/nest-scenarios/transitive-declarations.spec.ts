// SPDX-License-Identifier: MIT
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInstalledConsumer } from '../installed-consumer';
import { usePackedPlugin, write } from '../packed-plugin';

const suite = usePackedPlugin();

it('invalidates a native app when only a re-exported declaration changes', () => {
  const root = join(suite.root, 'transitive-declarations');
  const { yarn } = createInstalledConsumer(root, suite.tarball, {
    workspaces: ['apps/*', 'libs/*'],
    nx: '24.1.1',
  });
  appendFileSync(join(root, '.gitignore'), '\ndist\n.yarn\n');
  write(root, 'apps/api/package.json', {
    name: 'api',
    private: true,
    type: 'module',
  });
  write(root, 'apps/api/nest-cli.json', { sourceRoot: 'src' });
  write(root, 'apps/api/tsconfig.json', {
    compilerOptions: {
      module: 'NodeNext',
      rootDir: 'src',
      outDir: 'dist',
      types: [],
    },
    include: ['src'],
  });
  write(
    root,
    'apps/api/src/main.ts',
    "import type { Message } from '@proof/bridge';\nexport const message: Message = 'hello';\n"
  );

  // Both packages publish a declaration. Only the leaf reads the external build input.
  for (const name of ['leaf', 'bridge']) {
    const directory = 'libs/' + name;
    const leaf = name === 'leaf';
    write(root, directory + '/package.json', {
      name: '@proof/' + name,
      version: '1.0.0',
      private: true,
      types: 'dist/index.d.mts',
      nx: {
        targets: {
          build: {
            command: 'node emit.cjs',
            options: { cwd: directory },
            cache: true,
            dependsOn: ['^build'],
            outputs: ['{projectRoot}/dist'],
            inputs: leaf
              ? ['default', '{workspaceRoot}/contract.txt']
              : ['default'],
          },
        },
      },
    });
    write(
      root,
      directory + '/emit.cjs',
      [
        "const fs = require('node:fs');",
        "fs.mkdirSync('dist', { recursive: true });",
        leaf
          ? "const type = fs.readFileSync('../../contract.txt', 'utf8').trim();\nfs.writeFileSync('dist/index.d.mts', 'export type Message = ' + type + ';');"
          : "fs.writeFileSync('dist/index.d.mts', \"export type { Message } from '@proof/leaf';\");",
      ].join('\n')
    );
  }
  const policyInput = '{workspaceRoot}/build-policy.txt';
  const setAppInputs = (inputs: string[]) =>
    write(root, 'apps/api/project.json', {
      name: 'api',
      targets: { build: { inputs } },
    });
  setAppInputs(['...', policyInput]);
  write(root, 'build-policy.txt', 'v1');
  write(root, 'contract.txt', 'string');
  yarn(['workspace', '@proof/bridge', 'add', '@proof/leaf@workspace:*']);
  yarn(['workspace', 'api', 'add', '@proof/bridge@workspace:*']);

  const build = () => yarn(['nx', 'run', 'api:build']);
  const cacheStatus = (taskId: string) => {
    const run = JSON.parse(
      readFileSync(join(root, '.nx/cache/run.json'), 'utf8')
    );
    return run.tasks.find((task: { taskId: string }) => task.taskId === taskId)
      ?.cacheStatus;
  };
  build();
  write(root, 'contract.txt', 'string\n');
  build();
  expect(cacheStatus('@proof/leaf:build')).toBe('cache-miss');
  expect(cacheStatus('api:build')).toBe('local-cache-hit');

  write(root, 'build-policy.txt', 'v2');
  build();
  expect(cacheStatus('api:build')).toBe('cache-miss');

  write(root, 'contract.txt', 'number');
  expect(build).toThrow(/TS2322/);
  expect(cacheStatus('api:build')).toBe('cache-miss');

  setAppInputs(['default', policyInput]);
  const project = JSON.parse(
    yarn(['nx', 'show', 'project', 'api', '--json'], undefined, true)
  );
  expect(project.targets.build.inputs).toEqual(['default', policyInput]);
});
