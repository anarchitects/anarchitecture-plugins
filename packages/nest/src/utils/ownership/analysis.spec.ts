// SPDX-License-Identifier: MIT
import {
  logger,
  type ExecutorContext,
  type ProjectGraph,
  type TargetConfiguration,
} from '@nx/devkit';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import checkOwnership from '../../executors/check-ownership/executor';
import { createNodes } from '../../plugins/plugin';
import { analyzeOwnership } from './analysis';
import { checkTarget } from './check-target';
import { conflicts } from './outputs';

describe('Nest ownership', () => {
  let root: string;
  let context: ExecutorContext;
  let build: TargetConfiguration;
  const plugin = '@anarchitects/nest/plugin';
  function write(path: string, data: unknown) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(data));
  }
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'ownership-'));
    write('api/nest-cli.json', {});
    write('api/project.json', { name: 'backend' });
    write('base.json', { compilerOptions: { outDir: './api/dist' } });
    write('api/tsconfig.json', { extends: '../base.json' });
    const [[, result]] = await createNodes[1](
      ['api/nest-cli.json'],
      {},
      { workspaceRoot: root, nxJsonConfiguration: {} }
    );
    const { command, ...inferred } = result.projects?.api.targets?.build ?? {};
    build = {
      ...inferred,
      executor: 'nx:run-commands',
      options: { ...inferred.options, command },
    };
    const graph: ProjectGraph = {
      nodes: {
        backend: {
          name: 'backend',
          type: 'app',
          data: { root: 'api', targets: { build } },
        },
      },
      dependencies: { backend: [] },
    };
    context = {
      root,
      projectGraph: graph,
      nxJsonConfiguration: { plugins: [plugin] },
      target: checkTarget,
    } as ExecutorContext;
  });
  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });
  const id = 'backend:build';
  function plan() {
    return {
      graph: JSON.parse(JSON.stringify(context.projectGraph)),
      tasks: {
        roots: [id],
        tasks: {
          [id]: {
            id,
            target: { project: 'backend', target: 'build' },
            projectRoot: 'api',
            cache: true,
            continuous: false,
            parallelism: true,
            outputs: ['api/dist'],
            overrides: {} as Record<string, unknown>,
          },
        },
        dependencies: { [id]: [] as string[] },
        continuousDependencies: { [id]: [] },
      },
    };
  }

  it('preserves additional inputs and resolves inherited output paths', async () => {
    build.inputs?.push('{workspaceRoot}/extra');
    expect((await analyzeOwnership(context, plan())).success).toBe(true);
    write('base.json', { compilerOptions: { outDir: './moved' } });
    expect((await analyzeOwnership(context, plan())).success).toBe(false);
  });

  it.each([
    { builder: 'webpack' },
    { assets: [{ include: '*.txt', outDir: 'elsewhere' }] },
    { watchAssets: true },
    { plugins: ['unsupported'] },
  ])('declines unproven compiler settings %j', async (compilerOptions) => {
    write('api/nest-cli.json', { compilerOptions });
    expect((await analyzeOwnership(context, plan())).success).toBe(false);
  });

  it('rejects symlink aliases, escapes and untracked incremental files', async () => {
    symlinkSync(root, join(root, 'api/dist'), 'junction');
    expect((await analyzeOwnership(context, plan())).success).toBe(false);
    rmSync(join(root, 'api/dist'));
    for (const compilerOptions of [
      { outDir: '../outside' },
      {
        outDir: './api/dist',
        incremental: true,
        tsBuildInfoFile: './shared.tsbuildinfo',
      },
    ]) {
      write('base.json', { compilerOptions });
      expect((await analyzeOwnership(context, plan())).success).toBe(false);
    }
  });

  it('handles registration scope, renaming, missing metadata and competing registrations', async () => {
    write('api/nest-cli.json', {
      projects: { jobs: { root: 'apps/jobs', type: 'application' } },
    });
    context.nxJsonConfiguration.plugins = [
      { plugin, include: ['**/*', '!api/**'] },
    ];
    const excluded = await analyzeOwnership(context, plan());
    expect(excluded.success).toBe(false);
    expect(excluded.messages.join(' ')).toContain('unknown writer');
    context.nxJsonConfiguration.plugins = [
      plugin,
      {
        plugin,
        options: { startTargetName: 'build', buildTargetName: 'compile' },
      },
    ];
    const result = await analyzeOwnership(context);
    expect(result.success).toBe(true);
    expect(result.messages.join(' ')).toMatch(/backend member jobs lacks/);
    expect(result.messages.join(' ')).toContain('ambiguous');
    expect((await analyzeOwnership(context, plan())).success).toBe(false);
  });

  it('rejects a hidden output change inside a previously declared parent', async () => {
    write('base.json', { compilerOptions: { outDir: './api/dist/changed' } });
    expect((await analyzeOwnership(context, plan())).success).toBe(false);
  });

  it('keeps a selected start out of a build plan', async () => {
    const targets = context.projectGraph.nodes.backend.data.targets ?? {};
    targets.start = {
      executor: 'nx:run-commands',
      options: { cwd: 'api', command: 'nest start' },
      continuous: true,
      cache: false,
    };
    const value = plan();
    const start = 'backend:start';
    const result = await analyzeOwnership(context, {
      graph: value.graph,
      tasks: {
        roots: [start],
        tasks: {
          [start]: {
            ...value.tasks.tasks[id],
            id: start,
            target: { project: 'backend', target: 'start' },
            outputs: [],
            continuous: true,
            cache: false,
          },
        },
        dependencies: { [start]: [] },
        continuousDependencies: { [start]: [] },
      },
    });
    expect(result.success).toBe(false);
    expect(result.messages.join(' ')).toContain('continuous compilation');
  });

  it('distinguishes an explicit lookalike from an inferred command', async () => {
    write('api/project.json', {
      name: 'backend',
      targets: { build: { command: 'nest build' } },
    });
    const result = await analyzeOwnership(context, plan());
    expect(result.success).toBe(false);
    expect(result.messages.join(' ')).toContain('explicit project target');
  });

  it('requires consistent target, output, task and prerequisite evidence', async () => {
    const changedGraph = plan();
    changedGraph.graph.dependencies.backend.push({
      source: 'backend',
      target: 'missing',
    });
    const stale = plan();
    stale.graph.nodes.backend.data.targets.build.options.command = 'other';
    const missing = plan();
    missing.tasks.dependencies[id].push('unknown:build');
    const changed = plan();
    changed.tasks.tasks[id].outputs = ['wrong'];
    const override = plan();
    override.tasks.tasks[id].overrides = { args: '--watch' };
    for (const input of [
      null,
      {},
      { tasks: {} },
      changedGraph,
      stale,
      missing,
      changed,
      override,
    ]) {
      await expect(analyzeOwnership(context, input)).rejects.toThrow();
    }
    build.dependsOn = ['^build', 'backend:prepare'];
    await expect(analyzeOwnership(context, plan())).rejects.toThrow();
  });

  it('rejects changed lifecycle guarantees and an overridden configuration', async () => {
    const original = { ...build };
    for (const change of [
      { inputs: [] },
      { dependsOn: [] },
      { options: { command: 'nest build', cwd: '.' } },
    ]) {
      Object.assign(build, original, change);
      expect((await analyzeOwnership(context, plan())).success).toBe(false);
    }
    Object.assign(build, original, {
      configurations: { ci: { command: 'other' } },
    });
    const value = plan();
    const configured = id + ':ci';
    const task = value.tasks.tasks[id];
    const result = await analyzeOwnership(context, {
      graph: value.graph,
      tasks: {
        roots: [configured],
        tasks: {
          [configured]: {
            ...task,
            id: configured,
            target: { ...task.target, configuration: 'ci' },
          },
        },
        dependencies: { [configured]: [] },
        continuousDependencies: { [configured]: [] },
      },
    });
    expect(result.success).toBe(false);
  });

  it('uses segment boundaries and reports each shared path once', () => {
    const reports = conflicts(
      new Map([
        ['b', ['dist/api/js', 'dist/api/js']],
        ['a', ['dist/api']],
        ['c', ['dist/api2']],
      ])
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('a and b overlap at dist/api/js');
    expect(
      conflicts(
        new Map([
          ['a', ['Dist/api']],
          ['b', ['dist/api']],
        ])
      )[0]
    ).toContain('case');
  });

  it('never falls back to inventory or prints the input on an invalid request', async () => {
    const errors = jest
      .spyOn(logger, 'error')
      .mockImplementation(() => undefined);
    const info = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
    const value = plan();
    value.tasks.tasks[id].overrides = { args: 'sensitive-value' };
    write('plan.json', value);
    for (const taskGraph of [
      '',
      ' ',
      'sensitive-value',
      join(root, 'plan.json'),
    ]) {
      expect(await checkOwnership({ taskGraph }, context)).toEqual({
        success: false,
      });
    }
    expect(info).not.toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain('sensitive-value');
    expect(await checkOwnership({}, context)).toEqual({ success: true });
    writeFileSync(join(root, 'api/nest-cli.json'), '{bad');
    expect(await checkOwnership({}, context)).toEqual({ success: false });
  });
});
