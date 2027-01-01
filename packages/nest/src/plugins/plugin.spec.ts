// SPDX-License-Identifier: MIT
import type { CreateNodesContext } from '@nx/devkit';
import * as childProcess from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createNodes, createNodesV2 } from './plugin';

describe('Nest project discovery', () => {
  let workspaceRoot: string;
  let context: CreateNodesContext;

  beforeEach(() => {
    workspaceRoot = mkdtempSync(join(tmpdir(), 'nest-discovery-'));
    context = Object.freeze({
      workspaceRoot,
      nxJsonConfiguration: Object.freeze({}),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  function write(path: string, value: unknown = {}) {
    const absolutePath = join(workspaceRoot, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, JSON.stringify(value));
  }

  function expectedProject(root: string, independentApp = true) {
    return {
      projects: {
        [root]: {
          root,
          metadata: { technologies: ['nest'] },
          targets: {
            start: {
              command: 'nest start',
              options: { cwd: root },
              continuous: true,
              cache: false,
              metadata: {
                technologies: ['nest'],
                description: 'Start the Nest project.',
              },
            },
            build: {
              command: 'nest build',
              options: { cwd: root },
              cache: true,
              dependsOn: ['^build'],
              inputs: [
                'default',
                '^default',
                ...(independentApp
                  ? [
                      {
                        dependentTasksOutputFiles: '**/*.{d.ts,d.mts,d.cts}',
                        transitive: true,
                      },
                    ]
                  : []),
                { externalDependencies: ['@nestjs/cli'] },
                '{workspaceRoot}/tsconfig.json',
                '{workspaceRoot}/tsconfig.base.json',
              ],
              outputs: ['{projectRoot}/dist'],
              metadata: {
                technologies: ['nest'],
                description: 'Build the Nest project.',
              },
            },
          },
        },
      },
    };
  }

  it.each(['package.json', 'project.json'])(
    'detects a root app with %s',
    async (manifest) => {
      write('nest-cli.json', { sourceRoot: 'src' });
      write(manifest, { name: 'root-api' });

      expect(
        await createNodesV2[1](['nest-cli.json'], undefined, context)
      ).toEqual([['nest-cli.json', expectedProject('.')]]);
    }
  );

  it.each([
    {},
    {
      sourceRoot: 'custom/source',
      compilerOptions: { tsConfigPath: 'tsconfig.custom.json' },
    },
    {
      monorepo: true,
      root: 'apps/api',
      projects: {
        api: { root: 'apps/api', type: 'application' },
        shared: { root: 'libs/shared', type: 'library' },
      },
    },
  ])('uses the config directory for nested config %j', async (config) => {
    write('services/backend/nest-cli.json', config);
    write('services/backend/package.json', {
      name: '@example/backend',
      type: 'module',
    });
    write('services/backend/project.json', {
      name: 'explicit-name',
      targets: { test: { command: 'existing-test' } },
    });

    expect(
      await createNodesV2[1](['services/backend/nest-cli.json'], {}, context)
    ).toEqual([
      [
        'services/backend/nest-cli.json',
        expectedProject('services/backend', !config.monorepo),
      ],
    ]);
  });

  it.each([
    [{ compilerOptions: { builder: 'swc' } }, {}, {}],
    [{ compilerOptions: { builder: { type: 'rspack' } } }, {}, {}],
    [{ compilerOptions: { webpack: true } }, {}, {}],
    [{ type: 'library' }, {}, {}],
    [{}, { projectType: 'library' }, {}],
    [{}, {}, { nx: { projectType: 'library' } }],
    [
      {
        monorepo: true,
        projects: { api: { root: 'apps/api', type: 'application' } },
      },
      {},
      {},
    ],
  ])(
    'keeps declaration hashing scoped to independent tsc apps (%j, %j, %j)',
    async (nest, project, pkg) => {
      write('nest-cli.json', nest);
      write('project.json', project);
      write('package.json', pkg);
      write('apps/api/project.json', {});
      const result = await createNodesV2[1](
        ['nest-cli.json'],
        undefined,
        context
      );
      const projects = result[0][1].projects ?? {};
      expect(projects['.']).toBeDefined();
      for (const project of Object.values(projects)) {
        expect(project.targets?.build.inputs).not.toContainEqual(
          expect.objectContaining({
            dependentTasksOutputFiles: expect.any(String),
          })
        );
      }
    }
  );

  it.each([
    { builder: 'swc' },
    { builder: { type: 'webpack' } },
    { builder: 'rspack' },
    { webpack: true },
  ])('lets Nx hash optional build tools for %j', async (compilerOptions) => {
    write('nest-cli.json', { compilerOptions });
    write('package.json');
    const [[, { projects }]] = await createNodesV2[1](
      ['nest-cli.json'],
      { buildTargetName: 'compile' },
      context
    );
    expect(projects?.['.'].targets?.compile).toMatchObject({
      command: 'nest build',
      cache: true,
      inputs: [
        'default',
        '^default',
        '{workspaceRoot}/tsconfig.json',
        '{workspaceRoot}/tsconfig.base.json',
      ],
    });
  });

  it('tracks a standalone bundle and separate copied assets on a renamed build', async () => {
    write('apps/api/nest-cli.json', {
      compilerOptions: { builder: 'rspack', assets: ['assets/**/*'] },
    });
    write('apps/api/project.json', { projectType: 'application' });
    write('apps/api/tsconfig.json', { extends: '../../base.json' });
    write('base.json', { compilerOptions: { outDir: './apps/api/compiled' } });
    const [[, { projects }]] = await createNodesV2[1](
      ['apps/api/nest-cli.json'],
      { buildTargetName: 'compile' },
      context
    );
    expect(projects?.['apps/api'].targets?.compile).toMatchObject({
      command: 'nest build',
      options: { cwd: 'apps/api' },
      outputs: ['{projectRoot}/dist', '{projectRoot}/compiled'],
      inputs: expect.arrayContaining(['{workspaceRoot}/base.json']),
    });
  });

  it.each([
    { owner: 'swc', override: 'tsc' },
    { owner: 'tsc', override: 'rspack' },
  ])(
    'hashes dependencies for a $owner owner and a $override member override',
    async ({ owner, override }) => {
      const member = { type: 'application', root: 'apps/api' };
      write('nest-cli.json', {
        monorepo: true,
        compilerOptions: { builder: owner },
        projects: {
          api: member,
          worker: {
            ...member,
            root: 'apps/worker',
            compilerOptions: { builder: { type: override } },
          },
        },
      });
      write('package.json');
      write('apps/api/project.json');
      write('apps/worker/project.json');
      const [[, { projects }]] = await createNodesV2[1](
        ['nest-cli.json'],
        undefined,
        context
      );
      for (const [root, builder] of Object.entries({
        '.': owner,
        'apps/api': owner,
        'apps/worker': override,
      })) {
        const inputs = projects?.[root].targets?.build.inputs;
        if (builder === 'tsc') {
          expect(inputs).toContainEqual({
            externalDependencies: ['@nestjs/cli'],
          });
        } else {
          expect(inputs).not.toContainEqual(
            expect.objectContaining({ externalDependencies: expect.anything() })
          );
        }
      }
    }
  );

  it('ignores configs without a sibling manifest, even when a parent has one', async () => {
    write('package.json', { name: 'workspace' });
    write('tools/nest-cli.json');
    mkdirSync(join(workspaceRoot, 'tools/project.json'));

    expect(
      await createNodesV2[1](
        ['tools/nest-cli.json', 'removed/nest-cli.json'],
        undefined,
        context
      )
    ).toEqual([]);
  });

  it('uses custom target names without mutating options or adding other targets', async () => {
    write('apps/api/nest-cli.json');
    write('apps/api/package.json', {
      name: 'api',
      nx: { namedInputs: { production: ['default'] } },
    });
    const options = Object.freeze({
      buildTargetName: 'compile',
      startTargetName: 'serve',
    });

    const result = await createNodesV2[1](
      ['apps/api/nest-cli.json'],
      options,
      context
    );
    const targets = result[0][1].projects?.['apps/api'].targets;
    expect(Object.keys(targets ?? {})).toEqual(['compile', 'serve']);
    expect(targets?.serve).toEqual(
      expectedProject('apps/api').projects['apps/api'].targets.start
    );
    expect(targets?.compile).toMatchObject({
      command: 'nest build',
      options: { cwd: 'apps/api' },
      cache: true,
      dependsOn: ['^compile'],
      inputs: [
        'production',
        '^production',
        {
          dependentTasksOutputFiles: '**/*.{d.ts,d.mts,d.cts}',
          transitive: true,
        },
        { externalDependencies: ['@nestjs/cli'] },
        '{workspaceRoot}/tsconfig.json',
        '{workspaceRoot}/tsconfig.base.json',
      ],
    });
    expect(options).toEqual({
      buildTargetName: 'compile',
      startTargetName: 'serve',
    });
  });

  it.each([
    [{ startTargetName: 'serve' }, ['build', 'serve']],
    [{ buildTargetName: 'compile' }, ['compile', 'start']],
  ] as const)(
    'defaults target names independently with %j',
    async (options, names) => {
      write('nest-cli.json');
      write('package.json', { name: 'api' });
      const result = await createNodes[1](['nest-cli.json'], options, context);
      expect(Object.keys(result[0][1].projects?.['.'].targets ?? {})).toEqual(
        names
      );
    }
  );

  it.each([
    { buildTargetName: 'start' },
    { startTargetName: 'build' },
    { buildTargetName: 'run', startTargetName: 'run' },
  ])('rejects colliding target names %j', async (options) => {
    write('nest-cli.json');
    write('package.json', { name: 'api' });
    await expect(
      createNodes[1](['nest-cli.json'], options, context)
    ).rejects.toMatchObject({
      errors: [
        [
          'nest-cli.json',
          expect.objectContaining({
            message:
              'Nest plugin buildTargetName and startTargetName must be different.',
          }),
        ],
      ],
    });
  });

  it.each(['', '  '])(
    'rejects an invalid startTargetName %j during inference',
    async (startTargetName) => {
      write('nest-cli.json');
      write('package.json', { name: 'api' });
      await expect(
        createNodes[1](['nest-cli.json'], { startTargetName }, context)
      ).rejects.toMatchObject({
        errors: [
          [
            'nest-cli.json',
            expect.objectContaining({
              message:
                'Nest plugin startTargetName must be a non-empty string.',
            }),
          ],
        ],
      });
    }
  );

  it('ignores non-Nest files and an empty discovery list', async () => {
    write('apps/web/package.json', { name: 'web' });
    write('apps/web/tsconfig.json');

    expect(createNodesV2[0]).toBe(
      '**/{nest-cli.json,nest-e2e-ci.json,*.e2e-spec.ts}'
    );
    expect(createNodes).toBe(createNodesV2);
    expect(
      await createNodesV2[1](['apps/web/tsconfig.json'], undefined, context)
    ).toEqual([]);
    expect(await createNodesV2[1]([], undefined, context)).toEqual([]);
  });

  it('refuses ignored specs, unsafe environment names and conflicting task owners', async () => {
    const root = 'apps/api-e2e';
    const marker = root + '/nest-e2e-ci.json';
    const file = root + '/test/app.e2e-spec.ts';
    const suite = { executor: '@anarchitects/nest:e2e', cache: false };
    const config = { sourceRoot: root + '/test', targets: { e2e: suite } };
    write(root + '/project.json', config);
    write(marker, { cache: true, env: [] });
    write(file);
    const discover = (files: string[]) =>
      createNodesV2[1](files, undefined, context);
    expect(await discover([file])).toEqual([]);
    await expect(discover([marker])).rejects.toThrow();
    write(marker, { cache: true, env: ['NX_CLOUD_ACCESS_TOKEN'] });
    await expect(discover([marker, file])).rejects.toThrow();
    write(marker, { cache: true, env: [] });
    await expect(discover([marker, file])).resolves.toHaveLength(1);
    write(root + '/project.json', {
      ...config,
      targets: { e2e: suite, 'e2e-ci': { command: 'other' } },
    });
    await expect(discover([marker, file])).rejects.toThrow();
  });

  it('is deterministic, leaves files and inputs unchanged, and executes no processes', async () => {
    const processSpies = [
      jest.spyOn(childProcess, 'exec'),
      jest.spyOn(childProcess, 'execSync'),
      jest.spyOn(childProcess, 'execFile'),
      jest.spyOn(childProcess, 'execFileSync'),
      jest.spyOn(childProcess, 'spawn'),
      jest.spyOn(childProcess, 'spawnSync'),
      jest.spyOn(childProcess, 'fork'),
    ];
    for (const spy of processSpies)
      spy.mockImplementation(() => {
        throw new Error('Discovery must not execute processes');
      });
    write('nest-cli.json');
    write('package.json', { name: 'root' });
    write('apps/api/nest-cli.json');
    write('apps/api/project.json', { name: 'api' });
    const files = Object.freeze(['nest-cli.json', 'apps/api/nest-cli.json']);
    const options = Object.freeze({});
    const snapshot = () =>
      readdirSync(workspaceRoot, { recursive: true, withFileTypes: true }).map(
        (entry) => [
          join(entry.parentPath, entry.name),
          entry.isFile()
            ? readFileSync(join(entry.parentPath, entry.name), 'utf8')
            : null,
        ]
      );
    const before = snapshot();
    const cwd = process.cwd();

    const first = await createNodesV2[1](files, options, context);
    const second = await createNodesV2[1](
      [...files].reverse(),
      options,
      context
    );

    expect(first).toEqual(second);
    expect(first).toEqual([
      ['apps/api/nest-cli.json', expectedProject('apps/api')],
      ['nest-cli.json', expectedProject('.')],
    ]);
    expect(snapshot()).toEqual(before);
    expect(process.cwd()).toBe(cwd);
    for (const spy of processSpies) expect(spy).not.toHaveBeenCalled();
  });
});
