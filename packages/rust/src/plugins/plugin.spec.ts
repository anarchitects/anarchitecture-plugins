import childProcess = require('node:child_process');
import type {
  CreateDependenciesContext,
  ProjectConfiguration,
  TargetConfiguration,
} from '@nx/devkit';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type {
  NativeOptions,
  BindingTasks,
  PythonTasks,
  RustPluginOptions,
} from '../utils/options';
import { createNodes, createNodesV2, createDependencies, name } from './plugin';
import { rustHost, type Host } from '../utils/host';

jest.mock('../utils/host', () => ({
  ...jest.requireActual('../utils/host'),
  rustHost: jest.fn(() => 'aarch64-apple-darwin'),
}));
const manifest = 'Cargo.toml';
const nested = 'nested/lib/Cargo.toml';
const files = [nested, manifest];
let root: string;
let spawn: jest.SpyInstance;
let output: string;

function write(file: string, text = '') {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

function metadata() {
  const pkg = (id: string, name: string, file: string) => ({
    id,
    name,
    version: '0.0.1',
    dependencies: [] as { path: string }[],
    source: null,
    manifest_path: join(root, file),
  });
  return {
    version: 1,
    workspace_root: root,
    packages: [
      pkg('opaque-1', 'parent', manifest),
      pkg('opaque-2', 'lib', nested),
    ],
    workspace_members: ['opaque-1', 'opaque-2'],
    workspace_default_members: ['opaque-1'],
    resolve: {
      nodes: [
        {
          id: 'opaque-1',
          dependencies: ['opaque-2'],
          deps: [
            {
              name: 'alias',
              pkg: 'opaque-2',
              dep_kinds: [{ kind: null, target: null as string | null }],
            },
          ],
        },
        { id: 'opaque-2', dependencies: [], deps: [] },
      ],
    },
  };
}

function nodes(options?: RustPluginOptions, candidates = files) {
  return createNodes[1](candidates, options, {
    workspaceRoot: root,
    nxJsonConfiguration: {},
  });
}

async function graph(options?: RustPluginOptions, candidates = files) {
  const projects: Record<string, ProjectConfiguration> = {};
  for (const [, result] of await nodes(options, candidates)) {
    for (const [root, project] of Object.entries(result.projects ?? {})) {
      projects[String(project.name)] = { ...project, root };
    }
  }
  const fileMap = { nonProjectFiles: [], projectFileMap: {} };
  const context: CreateDependenciesContext = {
    projects,
    workspaceRoot: root,
    nxJsonConfiguration: { plugins: [name, 'other'] },
    fileMap,
    filesToProcess: fileMap,
    externalNodes: {},
  };
  return { projects, edges: () => createDependencies(options, context) };
}

beforeEach(() => {
  jest.mocked(rustHost).mockReturnValue('aarch64-apple-darwin');
  root = realpathSync(mkdtempSync(join(tmpdir(), 'rust-discovery-')));
  write(
    manifest,
    '[package]\nname = "parent"\n[workspace]\nexclude = ["other"]'
  );
  write(nested);
  write('Cargo.lock');
  output = JSON.stringify(metadata());
  spawn = jest.spyOn(childProcess, 'spawnSync');
  spawn.mockImplementation((_cmd, args) => ({
    status: 0,
    stdout: args[0] === 'locate-project' ? join(root, manifest) : output,
  }));
});

afterEach(() => {
  spawn.mockRestore();
  rmSync(root, { recursive: true, force: true });
});

it('takes one frozen snapshot per batch, deduplicates aliases and honors Cargo exclusions', async () => {
  symlinkSync(join(root, 'nested'), join(root, 'via-link'), 'dir');
  write('other/Cargo.toml');
  expect(createNodesV2).toBe(createNodes);
  const projects = await nodes({}, [
    ...files,
    manifest,
    'other/Cargo.toml',
    'via-link/lib/Cargo.toml',
  ]);
  expect(projects).toHaveLength(2);
  expect(projects[0][1].projects?.['.']).toMatchObject({
    name: 'rust-parent',
    metadata: {
      nxRust: { project: 'rust-parent', root: '.' },
      cargo: {
        packageName: 'parent',
        packageVersion: '0.0.1',
        externalDependencies: [],
        workspaceManifest: manifest,
        defaultMember: true,
        localDependencies: [nested],
      },
    },
  });
  expect(
    projects[1][1].projects?.['nested/lib'].metadata?.cargo.defaultMember
  ).toBe(false);
  expect(spawn).toHaveBeenCalledTimes(2);
  for (const [command, args, options] of spawn.mock.calls) {
    expect(command).toBe('cargo');
    expect(args).toEqual(
      expect.arrayContaining([
        '--frozen',
        '--manifest-path',
        join(root, manifest),
      ])
    );
    expect(options.cwd).toBe(root);
    expect(options.env).toMatchObject({
      CARGO_NET_OFFLINE: 'true',
      RUSTUP_AUTO_INSTALL: '0',
    });
  }
  expect(spawn.mock.calls[1][1]).toEqual([
    'metadata',
    '--frozen',
    '--manifest-path',
    join(root, manifest),
    '--format-version',
    '1',
    '--all-features',
  ]);
  const next = metadata();
  next.resolve.nodes[0].deps = [];
  next.resolve.nodes[0].dependencies = [];
  output = JSON.stringify(next);
  const updated = await nodes();
  expect(
    updated[0][1].projects?.['.'].metadata?.cargo.localDependencies
  ).toEqual([]);
});

it.each([undefined, false, true])(
  'passes the expected environment to both discovery commands with isolateDiscovery=%s',
  async (isolateDiscovery) => {
    const overrides = {
      RUSTFLAGS: '--cfg=build',
      CARGO_ENCODED_RUSTFLAGS: '--cfg\x1fencoded',
      RUSTC_WRAPPER: 'wrapper',
      RUSTC_WORKSPACE_WRAPPER: 'workspace-wrapper',
    };
    const toolchain = {
      PATH: root,
      CARGO_HOME: root,
      RUSTUP_TOOLCHAIN: 'pinned',
      RUSTC: 'compiler',
    };
    const caller = {
      ...overrides,
      ...toolchain,
      CARGO_NET_OFFLINE: 'false',
      RUSTUP_AUTO_INSTALL: '1',
    };
    const original = process.env;
    try {
      process.env = { ...caller };
      await nodes({ isolateDiscovery });
      expect(spawn.mock.calls.map(([, args]) => args[0])).toEqual([
        'locate-project',
        'metadata',
      ]);
      for (const [, , { env }] of spawn.mock.calls) {
        expect(env).toEqual({
          ...(isolateDiscovery ? {} : overrides),
          ...toolchain,
          CARGO_NET_OFFLINE: 'true',
          RUSTUP_AUTO_INSTALL: '0',
        });
      }
      expect(process.env).toEqual(caller);
    } finally {
      process.env = original;
    }
  }
);

it('declares all six uncached actions and their shared workspace inputs', async () => {
  const { projects } = await graph();
  const { targets, metadata } = projects['rust-parent'];
  expect(metadata?.nxRust.actions).toEqual({
    'cargo-build': 'build',
    'cargo-build-release': 'buildRelease',
    'cargo-check': 'check',
    'cargo-test': 'test',
    'cargo-lint': 'lint',
    'cargo-format': 'format',
  });
  expect(Object.keys(targets ?? {})).toEqual(
    Object.keys(metadata?.nxRust.actions)
  );
  for (const task of Object.values(targets ?? {})) {
    expect(task).toMatchObject({
      executor: name + ':cargo',
      cache: false,
      outputs: [],
      inputs: expect.arrayContaining([
        '{projectRoot}/**/*',
        '^default',
        '{workspaceRoot}/Cargo.toml',
        '{workspaceRoot}/Cargo.lock',
      ]),
    });
  }
});

it('rejects a merged default that enables caching for an unproven inferred task', async () => {
  const { projects, edges } = await graph();
  const task = projects['rust-lib'].targets?.['cargo-check'];
  if (!task) throw new Error('Missing inferred check');
  task.cache = true;
  expect(edges).toThrow(
    /rust-lib:cargo-check.*targetDefaults.*explicit target/
  );
});

function cacheMetadata() {
  const data = metadata();
  return {
    ...data,
    packages: data.packages.map((pkg) => ({
      ...pkg,
      targets: [
        {
          name: pkg.name,
          kind: ['lib'],
          crate_types: ['lib'],
          src_path: join(dirname(pkg.manifest_path), 'src/lib.rs'),
        },
      ],
    })),
  };
}

const library = { name: 'lib', kind: 'rlib' } as const;
const dev = { outputPath: 'nested/lib/dist/native/dev', artifacts: [library] };

it.each<[Host, boolean]>([
  ['aarch64-apple-darwin', true],
  ['x86_64-unknown-linux-gnu', true],
  ['x86_64-pc-windows-msvc', true],
  ['aarch64-unknown-linux-gnu', false],
  ['x86_64-unknown-linux-musl', false],
  ['x86_64-apple-darwin', false],
  ['aarch64-pc-windows-msvc', false],
])(
  'selects cache eligibility before lookup on %s and keeps the same outputs',
  async (host, cache) => {
    jest.mocked(rustHost).mockReturnValue(host);
    output = JSON.stringify(cacheMetadata());
    const legacy = await graph({ members: { [nested]: { cacheBuilds: {} } } });
    const build = legacy.projects['rust-lib'].targets?.['cargo-build'];
    expect(build?.cache).toBe(cache);
    expect(
      build?.inputs?.some(
        (input) => typeof input === 'object' && 'runtime' in input
      )
    ).toBe(cache);
    expect(legacy.edges).not.toThrow();
    const { projects, edges } = await graph({
      members: {
        [nested]: { stageBuilds: { dev: { ...dev, localCache: {} } } },
      },
    });
    const targets = projects['rust-lib'].targets;
    if (!targets) throw new Error('Missing Cargo targets');
    expect(targets).toMatchObject({
      'cargo-build-check': { cache: false },
      'cargo-build-compile': { cache, dependsOn: ['cargo-build-check'] },
      'cargo-build': {
        cache: false,
        dependsOn: ['cargo-build-compile'],
        outputs: ['{workspaceRoot}/' + dev.outputPath],
      },
    });
    expect(edges).not.toThrow();
    targets['cargo-build-compile'].cache = !cache;
    expect(edges).toThrow(/fixed stageBuilds localCache policy/);
  }
);

it('stages only configured inferred profiles and preserves named producer dependencies', async () => {
  output = JSON.stringify(cacheMetadata());
  const { projects, edges } = await graph({
    members: {
      [nested]: {
        stageBuilds: { dev: { ...dev, noDefaultFeatures: true } },
        targetNames: { build: 'native' },
      },
    },
  });
  const targets = projects['rust-lib'].targets;
  expect(targets?.native).toMatchObject({
    cache: false,
    outputs: ['{workspaceRoot}/' + dev.outputPath],
    options: { features: [], noDefaultFeatures: true },
  });
  expect(targets?.['cargo-build-release'].outputs).toEqual([]);
  expect(projects['rust-parent'].targets?.['cargo-build'].dependsOn).toEqual([
    { projects: ['rust-lib'], target: 'native' },
  ]);
  expect(edges).not.toThrow();
  if (!targets) throw new Error('Missing targets');
  targets.native.cache = true;
  expect(edges).toThrow(/fixed stageBuilds/);
  targets.native.cache = false;
  targets.native.configurations = { extra: { features: ['other'] } };
  expect(edges).toThrow(/fixed stageBuilds/);
});

it('guards the live input check, cacheable compile and verified public build', async () => {
  output = JSON.stringify(cacheMetadata());
  const { projects, edges } = await graph({
    members: {
      [nested]: {
        targetNames: { build: 'native' },
        stageBuilds: {
          dev: { ...dev, localCache: { sharedInputs: ['shared/data'] } },
        },
      },
    },
  });
  const targets = projects['rust-lib'].targets;
  if (!targets) throw new Error('Missing targets');
  expect(targets['native-check']).toMatchObject({
    cache: false,
    inputs: ['{workspaceRoot}/shared/data'],
    outputs: ['{workspaceRoot}/' + dev.outputPath + '-inputs'],
  });
  expect(targets['native-compile']).toMatchObject({
    cache: true,
    dependsOn: ['native-check'],
    outputs: ['{workspaceRoot}/' + dev.outputPath + '-compiled'],
  });
  expect(targets.native).toMatchObject({
    cache: false,
    dependsOn: ['native-compile'],
    outputs: ['{workspaceRoot}/' + dev.outputPath],
  });
  expect(projects['rust-parent'].targets?.['cargo-build'].dependsOn).toEqual([
    { projects: ['rust-lib'], target: 'native' },
  ]);
  expect(edges).not.toThrow();
  for (const key of ['native', 'native-check', 'native-compile']) {
    const task = targets[key];
    task.cache = !task.cache;
    expect(edges).toThrow(/fixed stageBuilds localCache policy/);
    task.cache = !task.cache;
  }
  projects.tools = {
    root: 'tools',
    targets: {
      copy: { outputs: ['{workspaceRoot}/' + dev.outputPath + '-compiled'] },
    },
  };
  expect(edges).toThrow(/overlaps tools:copy/);
});

it('rejects stageBuilds cache helpers that would replace another action', () => {
  output = JSON.stringify(cacheMetadata());
  const stageBuilds = { dev: { ...dev, localCache: {} } };
  expect(() =>
    nodes({
      members: {
        [nested]: { stageBuilds, targetNames: { lint: 'cargo-build-check' } },
      },
    })
  ).toThrow(/already owned/);
  write(
    'nested/lib/project.json',
    JSON.stringify({ targets: { 'cargo-build-compile': { command: 'own' } } })
  );
  expect(() => nodes({ members: { [nested]: { stageBuilds } } })).toThrow(
    /already owned/
  );
});

it('distinguishes an absent lint report from configured Nx fallback output paths', async () => {
  output = JSON.stringify(cacheMetadata());
  const { projects, edges } = await graph({
    members: { [nested]: { stageBuilds: { dev } } },
  });
  const lint: TargetConfiguration = {
    outputs: ['{options.cwd ?? .}/{options.o ?? options.output-file}'],
  };
  projects.tools = { root: 'tools', targets: { lint } };
  expect(edges).not.toThrow();
  lint.options = { o: ['out'] };
  expect(edges).toThrow(/overlaps tools:lint/);
  lint.options = { cwd: 'nested/lib', 'output-file': 'reports/lint.json' };
  expect(edges).not.toThrow();
  lint.configurations = { ci: { o: 'dist/native/dev/report.json' } };
  expect(edges).toThrow(/overlaps tools:lint/);
  lint.configurations = {
    ci: { cwd: '.', 'output-file': dev.outputPath + '/report.json' },
  };
  expect(edges).toThrow(/overlaps tools:lint/);
});

it('retains explicit and disabled builds without claiming their staging directory', async () => {
  write(
    'nested/lib/project.json',
    JSON.stringify({ targets: { 'cargo-build': { command: 'own' } } })
  );
  const { projects } = await graph({
    targetNames: { buildRelease: false },
    members: {
      [nested]: {
        stageBuilds: { dev, release: dev },
      },
    },
  });
  expect(projects['rust-lib'].metadata?.nxRust.staged).toBeUndefined();
  expect(projects['rust-lib'].targets?.['cargo-build']).toBeUndefined();
});

it('rejects invalid Cargo artifact selections and conflicting staging policies', async () => {
  output = JSON.stringify(cacheMetadata());
  const select = (config: RustPluginOptions['members']) =>
    nodes({ members: config });
  expect(() =>
    select({ [nested]: { cacheBuilds: {}, stageBuilds: { dev } } })
  ).toThrow(/either stageBuilds or cacheBuilds/);
  for (const invalid of [
    { ...dev, outputPath: 'dist/../src' },
    { ...dev, localCache: { reviewedRegistry: 'inspect' } },
    { ...dev, localCache: { reviewedRegistry: 'any' } },
    {
      ...dev,
      localCache: {},
      artifacts: [{ name: 'lib', kind: 'cdylib' as const }],
    },
    { ...dev, localCache: { sharedInputs: ['../escape'] } },
    { ...dev, localCache: { sharedInputs: ['dist/output'] } },
    { ...dev, localCache: { sharedInputs: ['shared/**'] } },
    { ...dev, artifacts: [] },
    { ...dev, artifacts: [library, library] },
    { ...dev, artifacts: [{ name: 'lib', kind: 'example' as const }] },
    { ...dev, artifacts: [{ ...library, name: '../lib' }] },
  ])
    expect(() =>
      select({ [nested]: { stageBuilds: { dev: invalid } } })
    ).toThrow(/stageBuilds/);
  const { edges } = await graph({
    members: {
      [nested]: {
        stageBuilds: {
          dev,
          release: { ...dev, outputPath: dev.outputPath + '/nested' },
        },
      },
    },
  });
  expect(edges).toThrow(/overlaps/);
});

it('declares unique final artifacts only for opted-in builds and checks the resolved policy', async () => {
  output = JSON.stringify(cacheMetadata());
  const { projects, edges } = await graph({
    members: {
      [nested]: { cacheBuilds: {}, targetNames: { build: 'native' } },
    },
  });
  const targets = projects['rust-lib'].targets;
  expect(targets?.native).toMatchObject({
    cache: true,
    outputs: [
      '{projectRoot}/dist/nx-rust/aarch64-apple-darwin/dev/default/liblib.rlib',
    ],
    inputs: expect.arrayContaining([
      {
        fileset: '{projectRoot}/**/*',
        dependencies: true,
        includeIgnored: true,
      },
      { runtime: expect.stringContaining('/fingerprint') },
    ]),
  });
  expect(targets?.['cargo-build-release'].outputs).toEqual([
    '{projectRoot}/dist/nx-rust/aarch64-apple-darwin/release/default/liblib.rlib',
  ]);
  expect(targets?.['cargo-test'].cache).toBe(false);
  expect(projects['rust-parent'].targets?.['cargo-build'].cache).toBe(false);
  expect(edges).not.toThrow();
  if (!targets) throw new Error('Missing targets');
  targets.native.inputs = [];
  expect(edges).toThrow(/fixed inputs/);
});

it.each(['custom-build', 'proc-macro', 'cdylib'])(
  'rejects a transitive %s before caching a consumer',
  (kind) => {
    const data = cacheMetadata();
    data.packages[1].targets[0].kind = [kind];
    output = JSON.stringify(data);
    expect(() =>
      nodes({ members: { [manifest]: { cacheBuilds: {} } } })
    ).toThrow(/Remove cacheBuilds from parent/);
  }
);

it('rejects invalid fixed build selections', () => {
  output = JSON.stringify(cacheMetadata());
  expect(() =>
    nodes({
      members: {
        [manifest]: { cacheBuilds: {} },
        [nested]: { enabled: false },
      },
    })
  ).toThrow(/inferred workspace-only dependencies/);
  expect(() =>
    nodes({
      members: {
        [nested]: { cacheBuilds: { target: 'wasm32-unknown-unknown' } },
      },
    })
  ).toThrow(/native target/);
  expect(() =>
    nodes({ members: { [nested]: { cacheBuilds: { features: [''] } } } })
  ).toThrow(/features/);
});

it('rejects a configuration-specific output through another directory alias', async () => {
  output = JSON.stringify(cacheMetadata());
  symlinkSync(join(root, 'nested/lib'), join(root, 'via-link'), 'dir');
  const { projects, edges } = await graph({
    members: { [nested]: { cacheBuilds: {} } },
  });
  projects.other = {
    root: 'other',
    targets: {
      copy: {
        outputs: ['{options.outputPath}'],
        options: { outputPath: 'dist/other' },
        configurations: { conflict: { outputPath: 'via-link/dist/nx-rust' } },
      },
    },
  };
  expect(edges).toThrow(/overlaps other:copy/);
});

it('omits project targets, package targets and included scripts, preserving the remaining actions', async () => {
  write(
    'project.json',
    JSON.stringify({ targets: { verify: { command: 'check' } } })
  );
  write(
    'package.json',
    JSON.stringify({
      name: 'root',
      scripts: { 'cargo-test': 'test', 'cargo-format': 'fmt' },
      nx: {
        includedScripts: ['cargo-test'],
        targets: { 'cargo-build': { executor: 'other:build' } },
      },
    })
  );
  const { projects } = await graph({
    targetNames: { check: 'verify', lint: false },
  });
  expect(Object.keys(projects.root.targets ?? {}).sort()).toEqual([
    'cargo-build-release',
    'cargo-format',
  ]);
});

it('keeps dev-only edges for affected selection and test builds without a build cycle', async () => {
  const snapshot = metadata();
  const [parent, child] = snapshot.resolve.nodes;
  output = JSON.stringify({
    ...snapshot,
    resolve: {
      nodes: [
        parent,
        {
          ...child,
          dependencies: [parent.id],
          deps: [
            {
              pkg: parent.id,
              name: 'parent',
              dep_kinds: [{ kind: 'dev', target: null }],
            },
          ],
        },
      ],
    },
  });
  const { projects, edges } = await graph({
    targetNames: { build: 'dev' },
    members: { [nested]: { targetNames: { build: 'compile' } } },
  });
  expect(edges()).toHaveLength(2);
  expect(projects['rust-parent'].targets?.dev.dependsOn).toEqual([
    { projects: ['rust-lib'], target: 'compile' },
  ]);
  const targets = projects['rust-lib'].targets;
  expect(targets?.compile.dependsOn).toEqual([]);
  expect(targets?.['cargo-build-release'].dependsOn).toEqual([]);
  expect(targets?.['cargo-test'].dependsOn).toEqual([
    { projects: ['rust-parent'], target: 'dev' },
  ]);
});

it('requires a producer for each enabled action and accepts an explicit equivalent', async () => {
  const options = {
    targetNames: { build: 'dev' },
    members: { [nested]: { targetNames: { build: false } } },
  } as const;
  expect(() => nodes(options)).toThrow(
    /requires rust-lib:dev.*explicit equivalent/
  );
  write(
    'nested/lib/project.json',
    JSON.stringify({ targets: { dev: { command: 'cargo build' } } })
  );
  const { projects } = await graph(options);
  expect(projects['rust-lib'].targets?.dev).toBeUndefined();
  expect(projects['rust-parent'].targets?.['cargo-test'].dependsOn).toEqual([
    { projects: ['rust-lib'], target: 'dev' },
  ]);
});

it('locates the parent via a filtered member and only emits selected members', async () => {
  const results = await nodes(
    { members: { [nested]: { projectName: 'custom' } } },
    [nested]
  );
  expect(results).toHaveLength(1);
  expect(results[0][1].projects?.['nested/lib'].name).toBe('custom');
  expect(spawn.mock.calls[0][1]).toContain(join(root, nested));
  expect(spawn.mock.calls[1][1]).toContain(join(root, manifest));
});

it('keeps explicit owners and skips disabled members', async () => {
  write('nested/lib/project.json', '{"name":"existing"}');
  const results = await nodes({ members: { [manifest]: { enabled: false } } });
  expect(results).toEqual([
    [
      nested,
      {
        projects: {
          'nested/lib': expect.objectContaining({ name: 'existing' }),
        },
      },
    ],
  ]);
  expect(() =>
    nodes({ members: { [nested]: { projectName: 'different' } } })
  ).toThrow(/explicit owner existing/);
});

it('distinguishes no matches from an excluded or missing required root without invoking Cargo', () => {
  expect(nodes({}, [])).toEqual([]);
  expect(() => nodes({ workspaceManifests: [manifest] }, [])).toThrow(
    /excluded/
  );
  expect(() => nodes({ workspaceManifests: ['gone/Cargo.toml'] })).toThrow(
    /gone.*cannot resolve/
  );
  expect(spawn).not.toHaveBeenCalled();
});

it('rejects roots that are members, stale overrides, duplicate selectors and escaping symlinks', () => {
  expect(() => nodes({ workspaceManifests: [nested] })).toThrow(
    /workspace root/
  );
  write('other/Cargo.toml');
  expect(() =>
    nodes({ members: { 'other/Cargo.toml': {} } }, [
      ...files,
      'other/Cargo.toml',
    ])
  ).toThrow(/no selected Cargo member/);
  expect(() =>
    nodes({ workspaceManifests: [manifest, './Cargo.toml'] })
  ).toThrow(/duplicate workspace/);
  const outside = mkdtempSync(join(tmpdir(), 'rust-outside-'));
  try {
    writeFileSync(join(outside, manifest), '');
    symlinkSync(outside, join(root, 'external'), 'dir');
    expect(() => nodes({}, ['external/Cargo.toml'])).toThrow(
      /inside the Nx root/
    );
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

it.each([
  [{ bad: true }, /Unknown option/],
  [{ isolateDiscovery: 'true' }, /isolateDiscovery.*boolean/],
  [{ isolateDiscovery: null }, /isolateDiscovery.*boolean/],
  [{ members: { [nested]: { extra: true } } }, /Unknown option/],
  [{ targetNames: { build: 'cargo-test' } }, /multiple actions/],
  [
    {
      targetNames: { lint: 'quality' },
      members: { [nested]: { targetNames: { test: 'quality' } } },
    },
    /multiple actions/,
  ],
  [{ targetNames: { test: '' } }, /nonempty/],
  [{ targetNames: { test: '__proto__' } }, /different target name/],
  [{ members: { [nested]: { enabled: 0 } } }, /boolean/],
  [{ members: { [nested]: { python: {} } } }, /python.pyproject/],
  [
    {
      members: {
        [nested]: {
          python: { pyproject: 'pyproject.toml', consumers: ['app', 'app'] },
        },
      },
    },
    /distinct Nx project/,
  ],
  [{ members: { [nested]: { nodeApi: true } } }, /nodeApi must be an object/],
  [{ members: { [nested]: { nodeApi: {} } } }, /nodeApi.packageJson/],
  [
    {
      members: {
        [nested]: {
          nodeApi: { packageJson: 'js/package.json', semanticManifest: '' },
        },
      },
    },
    /nodeApi.semanticManifest/,
  ],
  [
    { members: { [nested]: { nodeApi: { build: true } } } },
    /Unknown option.*nodeApi.build/,
  ],
] as const)('rejects invalid options %j', (options, pattern) => {
  expect(() => nodes(options as RustPluginOptions)).toThrow(pattern);
  expect(spawn).not.toHaveBeenCalled();
});

it.each([
  [{ error: new Error('spawn cargo ENOENT') }, /ENOENT/],
  [{ status: 1, stderr: 'manifest broken' }, /manifest broken/],
  [{ status: null, signal: 'SIGTERM', stderr: '' }, /SIGTERM/],
] as const)(
  'reports a Cargo failure with context and recovery',
  (result, pattern) => {
    spawn.mockReturnValue(result);
    expect(() => nodes()).toThrow(pattern);
    expect(() => nodes({ isolateDiscovery: true })).toThrow(
      /Cargo.toml.*Check Cargo and rustc on PATH/
    );
  }
);

it.each([
  ['not json', /invalid Cargo metadata/],
  [{ version: 2 }, /format version 1/],
  [{ workspace_members: [] }, /missing workspace members/],
  [{ workspace_default_members: ['unknown'] }, /invalid default members/],
  [{ workspace_members: ['opaque-3'] }, /unknown or duplicate/],
  [{ resolve: null }, /missing dependency resolution/],
  [{ resolve: { nodes: [] } }, /incomplete resolution/],
  [
    { resolve: { nodes: [{ id: 'opaque-1', deps: [{ pkg: 'missing' }] }] } },
    /unresolved dependency/,
  ],
] as const)(
  'fails closed on malformed or unsupported metadata %j',
  (change, pattern) => {
    output =
      typeof change === 'string'
        ? change
        : JSON.stringify({ ...metadata(), ...change });
    expect(() => nodes()).toThrow(pattern);
    expect(() => nodes()).toThrow(/Cargo.toml.*Check cargo metadata/);
  }
);

it('joins opaque IDs to exact roots, deduplicates aliases and keeps external versions separate', async () => {
  const snapshot = metadata();
  const [parent] = snapshot.resolve.nodes;
  const [alias] = parent.deps;
  output = JSON.stringify({
    ...snapshot,
    packages: [
      ...snapshot.packages,
      ...['1', '2'].map((version) => ({
        ...snapshot.packages[1],
        id: 'external-' + version,
        version,
        source: 'registry+example',
        manifest_path: '/registry/' + version + '/Cargo.toml',
      })),
    ],
    resolve: {
      nodes: [
        {
          ...parent,
          dependencies: ['external-2', 'opaque-2', 'external-1'],
          deps: [
            alias,
            {
              ...alias,
              name: 'second',
              dep_kinds: [{ kind: 'dev', target: null }],
            },
            { ...alias, pkg: 'external-2' },
            { ...alias, pkg: 'external-1' },
          ],
        },
        snapshot.resolve.nodes[1],
        ...['1', '2'].map((version) => ({
          id: 'external-' + version,
          deps: [],
          dependencies: [],
        })),
      ],
    },
  });
  const { projects, edges } = await graph({
    members: { [nested]: { projectName: 'semantic' } },
  });
  projects.lib = {
    root: 'js',
    metadata: { cargo: { localDependencies: ['missing'] } },
  };
  expect(projects['rust-parent'].metadata?.cargo.externalDependencies).toEqual([
    'lib@1',
    'lib@2',
  ]);
  expect(edges()).toEqual([
    { source: 'rust-parent', target: 'semantic', type: 'implicit' },
  ]);
  expect(edges()).toEqual(edges());
  expect(spawn).toHaveBeenCalledTimes(2);
});

it.each(['filtered', 'disabled'])(
  'requires an exact owner for a %s path dependency',
  async (mode) => {
    const options =
      mode === 'filtered' ? {} : { members: { [nested]: { enabled: false } } };
    const candidates = mode === 'filtered' ? [manifest] : files;
    expect(() => nodes(options, candidates)).toThrow(
      /rust-parent.*nested\/lib\/Cargo.toml.*exact root/
    );
    write(
      'nested/lib/project.json',
      JSON.stringify({
        name: 'explicit',
        targets: {
          'cargo-build': { command: 'cargo build' },
          'cargo-build-release': { command: 'cargo build --release' },
        },
      })
    );
    const { projects, edges } = await graph(options, candidates);
    projects.distribution = { root: 'nested' };
    expect(edges).toThrow(/rust-parent.*nested\/lib\/Cargo.toml.*exact root/);
    projects.explicit = { root: 'nested/lib' };
    expect(edges()).toEqual([
      { source: 'rust-parent', target: 'explicit', type: 'implicit' },
    ]);
  }
);

it('reports ambiguous canonical roots and inconsistent final owners', async () => {
  const { projects, edges } = await graph();
  symlinkSync(join(root, 'nested'), join(root, 'alias'), 'dir');
  projects.second = { root: 'alias/lib' };
  expect(edges).toThrow(/rust-lib.*second.*distinct roots/);
  delete projects.second;
  projects.competing = projects['rust-lib'];
  delete projects['rust-lib'];
  expect(edges).toThrow(/nx-rust.*rust-lib.*competing.*other.*filter/);
});

it('rejects duplicate names and contradictory project and package Nx claims', () => {
  expect(() =>
    nodes({ members: { [nested]: { projectName: 'rust-parent' } } })
  ).toThrow(/nested.*Cargo.toml.*rust-parent.*unique/);
  write('nested/lib/project.json', '{"name":"first"}');
  write(
    'nested/lib/package.json',
    '{"name":"@scope/lib","nx":{"name":"second"}}'
  );
  expect(() => nodes()).toThrow(
    /project.json.*first.*package.json.*second.*Align/
  );
});

it('rejects conflicting IDs on a single canonical manifest', () => {
  const data = metadata();
  data.packages[1].manifest_path = data.packages[0].manifest_path;
  output = JSON.stringify(data);
  expect(() => nodes()).toThrow(/Cargo.toml.*opaque-1.*opaque-2.*distinct/);
});

it('rejects missing path edges even if both resolved lists are empty', () => {
  const data = metadata();
  data.packages[0].dependencies = [{ path: join(root, 'nested/lib') }];
  data.resolve.nodes[0].deps = [];
  data.resolve.nodes[0].dependencies = [];
  output = JSON.stringify(data);
  expect(() => nodes()).toThrow(/unresolved local dependency.*nested\/lib/);
});

it('rejects inconsistent ID lists and unsupported dependency conditions', () => {
  const data = metadata();
  data.resolve.nodes[0].dependencies = [];
  output = JSON.stringify(data);
  expect(() => nodes()).toThrow(/inconsistent dependency IDs/);
  data.resolve.nodes[0].deps[0].dep_kinds = [];
  output = JSON.stringify(data);
  expect(() => nodes()).toThrow(/unsupported dependency conditions/);
});

it('keeps distribution names separate from explicit Nx names and diagnoses a contradictory root', async () => {
  write('nested/lib/project.json', '{"name":"semantic","root":"nested/lib/"}');
  write(
    'nested/lib/package.json',
    '{"name":"@scope/lib","nx":{"name":"semantic"}}'
  );
  const { edges } = await graph();
  expect(edges()).toEqual([
    { type: 'implicit', source: 'rust-parent', target: 'semantic' },
  ]);
  write('nested/lib/project.json', '{"name":"semantic","root":"elsewhere"}');
  expect(() => nodes()).toThrow(/project.json.*elsewhere.*nested\/lib.*Align/);
});

it('ignores unrelated plugin metadata but diagnoses a damaged inference snapshot', async () => {
  const { projects, edges } = await graph();
  projects['rust-parent'].metadata = {
    nxRust: { project: 'rust-parent', root: '.' },
  };
  expect(edges).toThrow(/incomplete Cargo metadata.*rust-parent/);
  delete projects['rust-parent'];
  delete projects['rust-lib'];
  projects.unrelated = {
    root: '.',
    metadata: { cargo: { localDependencies: ['absent'] } },
  };
  expect(edges()).toEqual([]);
});

it('permits disjoint registrations and rejects an overlapping manifest', async () => {
  const context = {
    workspaceRoot: root,
    nxJsonConfiguration: {
      plugins: [
        { plugin: name, include: [manifest] },
        { plugin: name, include: [nested] },
      ],
    },
  };
  expect(await createNodes[1]([nested], {}, context)).toHaveLength(1);
  context.nxJsonConfiguration.plugins[0].include.push(nested);
  expect(() => createNodes[1]([nested], {}, context)).toThrow(
    /nested.*nx-rust.*nx-rust.*disjoint/
  );
});

describe('opt-in binding discovery', () => {
  const packageJson = 'js/package.json';
  const options = { members: { [manifest]: { nodeApi: { packageJson } } } };
  const cdylib = { name: 'adapter', kind: ['cdylib'], crate_types: ['cdylib'] };

  function binding(runtime = 'napi') {
    const data = metadata();
    const dependency = {
      ...data.packages[1],
      id: 'opaque-runtime',
      name: runtime,
      source: 'registry+https://example.invalid',
      manifest_path: join(root, 'registry', runtime, 'Cargo.toml'),
    };
    const [parent, lib] = data.packages;
    const node = data.resolve.nodes[0];
    const api = { ...node.deps[0], pkg: dependency.id, name: 'bridge' };
    return {
      ...data,
      packages: [
        { ...parent, publish: [] as string[], targets: [cdylib] },
        lib,
        dependency,
      ],
      resolve: {
        nodes: [
          {
            ...node,
            dependencies: [lib.id, dependency.id],
            deps: [...node.deps, api],
          },
          data.resolve.nodes[1],
          { id: dependency.id, dependencies: [], deps: [] },
        ],
      },
    };
  }

  beforeEach(() => {
    write(packageJson, '{"name":"@sample/js","nx":{"name":"distribution"}}');
    output = JSON.stringify(binding());
  });

  describe('Python distribution discovery', () => {
    const pyproject = 'pyproject.toml';
    const project = '[project]\nname="sample_name"\nversion="1.0"\n';
    const backend = '[build-system]\nbuild-backend="maturin"\n[tool.maturin]\n';
    const active = { members: { [manifest]: { python: { pyproject } } } };

    beforeEach(() => {
      write(pyproject, project + backend);
      output = JSON.stringify(binding('pyo3'));
    });

    const scheduled = (tasks: PythonTasks | false) => ({
      members: { [manifest]: { python: { pyproject, tasks } } },
    });
    const wheel = {
      executor: 'nx:run-commands',
      options: { command: 'uv build --no-sources --wheel' },
      outputs: ['{projectRoot}/dist'],
      cache: false,
    };

    it('schedules a local wheel once and respects renamed Cargo and binding targets', async () => {
      const { projects, edges } = await graph({
        ...scheduled({
          producer: 'pack',
          build: 'assemble',
          test: 'host',
          prepare: 'ready',
        }),
        targetNames: { test: 'unit' },
      });
      const { targets } = projects['rust-parent'];
      if (!targets) throw new Error('Expected Python tasks');
      targets.pack = wheel;
      expect(edges()).toHaveLength(1);
      for (const [key, dependency] of [
        ['assemble', 'pack'],
        ['host', 'unit'],
        ['ready', 'assemble'],
      ]) {
        expect(targets[key]).toMatchObject({
          executor: 'nx:noop',
          cache: false,
          outputs: [],
          dependsOn: [dependency],
        });
      }
      expect(targets.pack).toBe(wheel);
      expect(targets['python-build']).toBeUndefined();
      targets.ready.dependsOn = ['pack'];
      expect(edges).toThrow(/ready.*conflicts.*python.tasks/);
    });

    it('preserves explicit builds and package scripts even when a producer is configured', async () => {
      write(
        'project.json',
        JSON.stringify({ name: 'host', targets: { 'python-build': wheel } })
      );
      write(
        'package.json',
        JSON.stringify({ scripts: { 'python-test': 'pytest' } })
      );
      const { projects, edges } = await graph(
        scheduled({ producer: 'unused' })
      );
      const { targets } = projects.host;
      if (!targets) throw new Error('Expected Python tasks');
      expect(targets['python-test']).toBeUndefined();
      expect(targets['python-build']).toBeUndefined();
      expect(targets['python-prepare'].dependsOn).toEqual(['python-build']);
      // Simulate the final target merged by the project.json provider.
      targets['python-build'] = wheel;
      expect(edges()).toHaveLength(1);
    });

    it('can schedule preparation directly on a Python provider without adding a reverse project edge', async () => {
      const file = 'dist-owner/pyproject.toml';
      write(file, project + backend + 'manifest-path="../Cargo.toml"');
      const tasks = {
        producer: 'package',
        producerProject: 'host',
        build: false,
        test: false,
      } as const;
      const { projects, edges } = await graph({
        members: { [manifest]: { python: { pyproject: file, tasks } } },
      });
      projects.host = {
        root: 'dist-owner',
        targets: {
          package: { ...wheel, executor: '@nxlv/python:run-commands' },
        },
      };
      const { targets } = projects['rust-parent'];
      if (!targets) throw new Error('Expected Python tasks');
      expect(targets['python-test']).toBeUndefined();
      expect(targets['python-build']).toBeUndefined();
      expect(targets['python-prepare'].dependsOn).toEqual([
        { projects: ['host'], target: 'package' },
      ]);
      expect(edges()).toEqual([
        { source: 'rust-parent', target: 'rust-lib', type: 'implicit' },
        { source: 'host', target: 'rust-parent', type: 'implicit' },
      ]);
    });

    it('keeps test-only and discovery-only registrations independent of wheel production', async () => {
      const host = await graph(scheduled({ build: false, prepare: false }));
      expect(
        host.projects['rust-parent'].targets?.['python-test'].dependsOn
      ).toEqual(['cargo-test']);
      expect(host.edges()).toHaveLength(1);
      const off = await graph(scheduled(false));
      expect(
        off.projects['rust-parent'].metadata?.nxRust.pythonTasks
      ).toBeUndefined();
      expect(off.edges()).toHaveLength(1);
    });

    it('rejects invalid producer selections and conflicting task names', async () => {
      expect(() => nodes(scheduled({ producerProject: 'host' }))).toThrow(
        /producerProject/
      );
      expect(() =>
        nodes(scheduled({ producerProject: '*', producer: 'wheel' }))
      ).toThrow(/literal/);
      expect(() => nodes(scheduled({ producer: '^wheel' }))).toThrow(/literal/);
      expect(() => nodes(scheduled({}))).toThrow(/distinct producer/);
      expect(() => nodes(scheduled({ producer: 'python-build' }))).toThrow(
        /distinct producer/
      );
      expect(() => nodes(scheduled({ build: 'cargo-build' }))).toThrow(
        /multiple actions/
      );
      expect(() =>
        nodes(scheduled({ build: 'wheel', prepare: 'wheel' }))
      ).toThrow(/multiple actions/);
      const other = await graph(
        scheduled({ producer: 'pack', producerProject: 'rust-lib' })
      );
      expect(other.edges).toThrow(/producerProject must be/);
    });

    it('requires a single wheel output and detects overlapping writers in the merged graph', async () => {
      const { projects, edges } = await graph(scheduled({ producer: 'pack' }));
      const { targets } = projects['rust-parent'];
      if (!targets) throw new Error('Expected Python tasks');
      expect(edges).toThrow(/needs rust-parent:pack/);
      for (const invalid of [
        { outputs: [] },
        { outputs: ['{projectRoot}/dist/*.whl'] },
        { outputs: ['{projectRoot}/dist', '{projectRoot}/extra'] },
        { executor: 'nx:noop' },
        { executor: name + ':cargo' },
        { continuous: true },
      ]) {
        targets.pack = { ...wheel, ...invalid };
        expect(edges).toThrow(/wheel producer/);
      }
      targets.pack = { ...wheel, outputs: ['{workspaceRoot}/nested'] };
      expect(edges).toThrow(/contains a project root/);
      targets.pack = wheel;
      const copy = { outputs: ['{workspaceRoot}/dist/wheels/**/*.whl'] };
      projects.other = { root: 'other', targets: { copy } };
      expect(edges).toThrow(/pack output.*overlaps other:copy/);
      copy.outputs = ['{projectRoot}/dist'];
      expect(edges()).toHaveLength(1);
    });

    it('uses the existing project, resolves renamed dependencies and runs Cargo only', async () => {
      write('project.json', '{"name":"py-host"}');
      const { projects, edges } = await graph(active);
      expect(projects['py-host'].metadata?.nxRust.python).toEqual({
        target: 'adapter',
        semantic: { manifest: nested, project: 'rust-lib' },
        distribution: { pyproject, name: 'sample_name', version: '1.0' },
        consumers: [],
      });
      expect(edges()).toEqual([
        { source: 'py-host', target: 'rust-lib', type: 'implicit' },
      ]);
      expect(spawn.mock.calls.map(([cmd]) => cmd)).toEqual(['cargo', 'cargo']);
    });

    it('does not execute a backend or infer the Cargo version for dynamic metadata', async () => {
      write(
        pyproject,
        project.replace('version="1.0"', 'dynamic=["version"]') + backend
      );
      const { projects } = await graph(active);
      const info = projects['rust-parent'].metadata?.nxRust.python.distribution;
      expect(info.dynamicVersion).toBe(true);
      expect(info).not.toHaveProperty('version');
    });

    it('ignores malformed unselected metadata and recovers after correction', async () => {
      write(pyproject, '[');
      expect(() => nodes(active)).toThrow(/pyproject.*TOML/);
      const disabled = await graph({
        members: { [manifest]: { python: false } },
      });
      expect(
        disabled.projects['rust-parent'].metadata?.nxRust
      ).not.toHaveProperty('python');
      write(pyproject, project + backend);
      expect((await graph(active)).edges()).toHaveLength(1);
    });

    it.each([
      [project, /maturin build backend/],
      [project + backend + 'bindings="cffi"', /PyO3/],
      [
        project + backend + 'manifest-path="nested/lib/Cargo.toml"',
        /manifest-path/,
      ],
      [project + backend + 'manifest-path="../Cargo.toml"', /Nx-root-relative/],
      [project + backend + 'manifest-path="C:/Cargo.toml"', /manifest-path/],
      [project + backend + 'module-name=42', /module-name/],
      [project.replace('sample_name', 'bad name') + backend, /project.name/],
      [project + 'dynamic=["version"]\n' + backend, /project.version/],
    ] as const)('rejects invalid mapping %s', (value, error) => {
      write(pyproject, value);
      expect(() => nodes(active)).toThrow(error);
    });

    it('rejects an escaping Python symlink before parsing it', () => {
      const outside = mkdtempSync(join(tmpdir(), 'external-python-'));
      try {
        writeFileSync(join(outside, pyproject), '[');
        symlinkSync(outside, join(root, 'external'), 'dir');
        expect(() =>
          nodes({
            members: {
              [manifest]: { python: { pyproject: 'external/pyproject.toml' } },
            },
          })
        ).toThrow(/inside the Nx root/);
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }
    });

    it('requires a private binding, a normal PyO3 dependency and a reachable semantic crate', () => {
      output = JSON.stringify(binding('napi'));
      expect(() => nodes(active)).toThrow(/normal pyo3/);
      const data = binding('pyo3');
      output = JSON.stringify(data);
      expect(() =>
        nodes({
          members: {
            [manifest]: { python: { pyproject, semanticManifest: manifest } },
          },
        })
      ).toThrow(/reachable local normal/);
      output = JSON.stringify({
        ...data,
        packages: data.packages.map((pkg) => ({ ...pkg, publish: null })),
      });
      expect(() => nodes(active)).toThrow(/publish = false/);
    });

    it('rejects two owners of the same normalized Python package name', async () => {
      const { projects, edges } = await graph(active);
      const other = projects['rust-lib'].metadata?.nxRust;
      const python = projects['rust-parent'].metadata?.nxRust.python;
      other.python = {
        ...python,
        distribution: {
          ...python.distribution,
          name: 'Sample..Name',
          pyproject: 'nested/lib/pyproject.toml',
        },
      };
      expect(edges).toThrow(/both claim Python distribution/);
    });

    it('rejects a distribution edge that closes a cycle through Cargo', async () => {
      const file = 'nested/lib/pyproject.toml';
      write(file, project + backend + 'manifest-path="../../Cargo.toml"');
      const { edges } = await graph({
        members: { [manifest]: { python: { pyproject: file } } },
      });
      expect(edges).toThrow(/rust-parent already depends on rust-lib.*python/);
    });

    it('uses final Nx project identities and preserves explicit edges without duplicates', async () => {
      const file = 'dist-owner/pyproject.toml';
      write(file, project + backend + 'manifest-path="../Cargo.toml"');
      const { projects, edges } = await graph({
        members: {
          [manifest]: { python: { pyproject: file, consumers: ['client'] } },
        },
      });
      expect(edges).toThrow(/exactly one Nx project/);
      projects.wheel = {
        root: 'dist-owner',
        implicitDependencies: ['rust-parent'],
      };
      expect(edges).toThrow(/distinct Nx project/);
      projects.client = { root: 'app' };
      expect(edges()).toContainEqual({
        source: 'client',
        target: 'wheel',
        type: 'implicit',
      });
      expect(edges()).toHaveLength(2);
      projects.client.implicitDependencies = ['wheel'];
      expect(edges()).toHaveLength(1);
      projects['rust-lib'].implicitDependencies = ['client'];
      expect(edges).toThrow(/cycle/);
      projects.duplicate = { root: 'dist-owner' };
      expect(edges).toThrow(/exactly one Nx project/);
    });
  });

  describe('browser WASM', () => {
    const wasm = { packageJson, outputPath: 'dist/web' };
    const active = { members: { [manifest]: { wasm } } };

    beforeEach(() => {
      output = JSON.stringify(binding('wasm-bindgen'));
    });

    it('uses the frozen snapshot without adding tasks, invoking tools or changing ownership', async () => {
      const initial = await graph();
      const disabled = await graph({
        members: { [manifest]: { wasm: false } },
      });
      expect(disabled.projects).toEqual(initial.projects);
      expect(
        initial.projects['rust-parent'].metadata?.nxRust
      ).not.toHaveProperty('wasm');
      spawn.mockClear();
      const { projects, edges } = await graph(active);
      const adapter = projects['rust-parent'];
      expect(adapter.targets).toEqual(initial.projects['rust-parent'].targets);
      projects.distribution = { root: 'js' };
      expect(edges()).toEqual(initial.edges());
      expect(adapter.metadata?.nxRust.wasm).toEqual({
        target: 'adapter',
        tool: 'wasm-bindgen',
        rustTarget: 'wasm32-unknown-unknown',
        outputPath: wasm.outputPath,
        semantic: {
          manifest: nested,
          packageName: 'lib',
          dependencyName: 'alias',
          project: 'rust-lib',
        },
        distribution: {
          packageJson,
          packageName: '@sample/js',
          project: 'distribution',
        },
      });
      expect(
        spawn.mock.calls.map(([cmd, args]) => [cmd, ...args.slice(0, 2)])
      ).toEqual([
        ['cargo', 'locate-project', '--frozen'],
        ['cargo', 'metadata', '--frozen'],
      ]);
      for (const [, , config] of spawn.mock.calls)
        expect(config.env.CARGO_NET_OFFLINE).toBe('true');
    });

    it('requires Nx to resolve the distribution at the configured root', async () => {
      const { projects, edges } = await graph(active);
      expect(edges).toThrow(/distribution.*js\/package.json/);
      projects.distribution = { root: 'elsewhere' };
      expect(edges).toThrow(/distribution.*js\/package.json/);
    });

    it('owns one uncached web build and uses the selected features for host tests', async () => {
      const options = { features: ['browser'], noDefaultFeatures: true };
      const { projects, edges } = await graph({
        members: {
          [manifest]: {
            wasm: {
              ...wasm,
              tasks: { build: 'web', test: 'verify' },
              execution: { profile: 'release', ...options },
            },
          },
        },
      });
      projects.distribution = { root: 'js' };
      const { targets, metadata } = projects['rust-parent'];
      expect(metadata?.nxRust).toMatchObject({
        actions: { web: 'buildRelease', verify: 'test' },
        wasmTasks: { execution: { build: 'web', version: '0.0.1', options } },
      });
      const task = { executor: name + ':cargo', cache: false, options };
      expect(targets).toMatchObject({
        web: { ...task, outputs: ['{workspaceRoot}/dist/web'] },
        verify: { ...task, outputs: [] },
        'wasm-prepare': { dependsOn: ['web'], outputs: [] },
      });
      expect(edges).not.toThrow();
      if (!targets) throw new Error('Expected WASM targets');
      targets.web.cache = true;
      expect(edges).toThrow(/cannot cache/);
      targets.web.cache = false;
      targets.web.outputs = ['{workspaceRoot}/dist/other'];
      expect(edges).toThrow(/single output/);
    });

    it('keeps unqualified WASM generation fresh and guarded', async () => {
      jest.mocked(rustHost).mockReturnValue('x86_64-unknown-linux-gnu');
      const { projects, edges } = await graph({
        members: {
          [manifest]: { wasm: { ...wasm, execution: { localCache: true } } },
        },
      });
      projects.distribution = { root: 'js' };
      const targets = projects['rust-parent'].targets;
      expect(targets?.['wasm-build-generate']).toMatchObject({
        cache: false,
        dependsOn: ['wasm-build-check'],
      });
      expect(edges).not.toThrow();
    });

    it('checks, caches generation and verifies the public WASM output in order', async () => {
      const { projects, edges } = await graph({
        members: {
          [manifest]: {
            wasm: {
              ...wasm,
              tasks: { build: 'web' },
              execution: { localCache: true },
            },
          },
        },
      });
      projects.distribution = { root: 'js' };
      const { targets } = projects['rust-parent'];
      if (!targets) throw new Error('Expected WASM targets');
      expect(targets).toMatchObject({
        'web-check': {
          cache: false,
          outputs: ['{workspaceRoot}/dist/web-inputs'],
        },
        'web-generate': {
          cache: true,
          dependsOn: ['web-check'],
          outputs: ['{workspaceRoot}/dist/web-generated'],
        },
        web: {
          cache: false,
          dependsOn: ['web-generate'],
          outputs: ['{workspaceRoot}/dist/web'],
        },
        'wasm-prepare': { dependsOn: ['web'] },
      });
      expect(edges).not.toThrow();
      for (const dir of ['web', 'web-generated', 'web-inputs']) {
        projects.distribution.targets = {
          copy: { outputs: ['{workspaceRoot}/dist/' + dir + '/file'] },
        };
        expect(edges).toThrow(/overlaps distribution:copy/);
      }
      projects.distribution.targets = {};
      targets.web.cache = true;
      expect(edges).toThrow(/fixed WASM/);
      targets.web.cache = false;
      targets['web-generate'].inputs = [];
      expect(edges).toThrow(/fixed WASM/);
    });

    it('defaults to dev and preserves explicit test ownership', async () => {
      write(
        'project.json',
        JSON.stringify({
          name: 'rust-parent',
          targets: { 'wasm-test': { command: 'node test.js' } },
        })
      );
      const { projects } = await graph({
        members: { [manifest]: { wasm: { ...wasm, execution: {} } } },
      });
      const { metadata, targets } = projects['rust-parent'];
      expect(metadata?.nxRust.actions['wasm-build']).toBe('build');
      expect(targets?.['wasm-test']).toBeUndefined();
      expect(targets?.['wasm-build'].options).toEqual({
        features: [],
        noDefaultFeatures: false,
      });
    });

    async function schedule(tasks: BindingTasks | false) {
      const { projects, edges } = await graph({
        targetNames: { test: 'verify-rust' },
        members: { [manifest]: { wasm: { ...wasm, tasks } } },
      });
      projects.distribution = { root: 'js' };
      const { targets } = projects['rust-parent'];
      if (!targets) throw new Error('Expected Cargo targets');
      return { projects, targets, edges };
    }

    const producer = {
      executor: 'nx:run-commands',
      options: { command: 'node build.mjs' },
      cache: false,
      outputs: ['{workspaceRoot}/dist/web'],
    };

    it('schedules a single producer and respects the renamed Cargo test', async () => {
      const { projects, targets, edges } = await schedule({
        build: 'compile',
        test: 'verify',
        prepare: 'ready',
        producer: 'stage',
      });
      targets.stage = producer;
      for (const [alias, dependency] of Object.entries({
        compile: 'stage',
        ready: 'compile',
        verify: 'verify-rust',
      })) {
        expect(targets[alias]).toMatchObject({
          executor: 'nx:noop',
          cache: false,
          outputs: [],
          dependsOn: [dependency],
        });
      }
      expect(edges()).toContainEqual({
        source: 'distribution',
        target: 'rust-parent',
        type: 'implicit',
      });
      projects.distribution.implicitDependencies = ['rust-parent'];
      expect(edges()).toHaveLength(1);
      targets.ready.dependsOn = ['unexpected'];
      expect(edges).toThrow(/ready.*wasm.tasks/);
    });

    it('preserves explicit tasks and package scripts without inferring a second writer', async () => {
      write(
        'project.json',
        JSON.stringify({
          name: 'rust-parent',
          targets: { 'wasm-build': producer },
        })
      );
      write('package.json', '{"scripts":{"wasm-test":"node test.js"}}');
      const { targets, edges } = await schedule({});
      expect(targets['wasm-build']).toBeUndefined();
      expect(targets['wasm-test']).toBeUndefined();
      expect(targets['wasm-prepare'].dependsOn).toEqual(['wasm-build']);
      targets['wasm-build'] = producer;
      expect(edges()).toHaveLength(2);
    });

    it('allows direct preparation and a return to discovery only', async () => {
      const { targets, edges } = await schedule({
        producer: 'stage',
        build: false,
        test: false,
      });
      expect(targets['wasm-build']).toBeUndefined();
      expect(targets['wasm-test']).toBeUndefined();
      expect(targets['wasm-prepare'].dependsOn).toEqual(['stage']);
      expect(edges).toThrow(/needs rust-parent:stage/);
      targets.stage = producer;
      expect(edges()).toHaveLength(2);
      const disabled = await schedule(false);
      expect(disabled.targets['wasm-prepare']).toBeUndefined();
      expect(disabled.edges()).toHaveLength(1);
    });

    it.each([
      [{}, /wasm-build needs a distinct producer/],
      [{ producer: 'wasm-prepare' }, /independent producer/],
      [{ build: 'cargo-build' }, /multiple actions/],
      [{ test: 'wasm-prepare' }, /multiple actions/],
      [{ producer: 'other:stage' }, /literal target name/],
      [{ producer: 'compile*' }, /literal target name/],
    ] as const)('rejects invalid scheduling %j', async (tasks, message) => {
      await expect(schedule(tasks)).rejects.toThrow(message);
    });

    it('rejects a cached, missing, ambiguous or mismatched staging output', async () => {
      const { targets, edges } = await schedule({ producer: 'stage' });
      for (const patch of [
        { cache: true },
        { executor: undefined },
        { executor: name + ':cargo' },
        { executor: 'nx:noop' },
        { outputs: [] },
        { outputs: ['{workspaceRoot}/dist/**'] },
        { outputs: ['{workspaceRoot}/dist/other'] },
        { outputs: ['{workspaceRoot}/dist/web', '{workspaceRoot}/dist/other'] },
      ]) {
        targets.stage = { ...producer, ...patch };
        expect(edges).toThrow(/stage.*uncached producer.*dist\/web/);
      }
    });

    it('rejects output overlaps with another project and transitive return paths', async () => {
      const { projects, targets, edges } = await schedule({
        producer: 'stage',
      });
      targets.stage = producer;
      for (const output of ['dist', 'dist/web', 'dist/web/glue.js']) {
        projects.distribution.targets = {
          assemble: { outputs: ['{workspaceRoot}/' + output] },
        };
        expect(edges).toThrow(/stage.*overlaps distribution:assemble/);
      }
      projects.distribution.targets = {};
      projects['rust-lib'].implicitDependencies = ['distribution'];
      expect(edges).toThrow(/cycle.*wasm.tasks/);
    });

    it('honors disabled members and requires both runtimes for shared bindings', async () => {
      const disabled = { ...wasm, packageJson: 'missing/package.json' };
      expect(
        await nodes({
          members: { [manifest]: { enabled: false, wasm: disabled } },
        })
      ).toHaveLength(1);
      expect(() =>
        nodes({ members: { [manifest]: { wasm, nodeApi: { packageJson } } } })
      ).toThrow(/direct normal napi/);
    });

    it.each([
      [{ tool: 'wasm-pack' }, /wasm.tool/],
      [{ execution: { profile: 'custom' } }, /dev or release/],
      [{ execution: { features: [''] } }, /nonempty strings/],
      [{ execution: { localCache: 'yes' } }, /must be boolean/],
      [
        {
          execution: { localCache: true },
          tasks: { test: 'wasm-build-check' },
        },
        /already owned/,
      ],
      [{ execution: { target: 'native' } }, /Unknown option/],
      [{ execution: {}, tasks: false }, /requires enabled/],
      [{ execution: {}, tasks: { build: false } }, /own enabled build/],
      [{ execution: {}, tasks: { producer: 'manual' } }, /own enabled build/],
      [{ rustTarget: 'wasm32-wasip1' }, /wasm.rustTarget/],
      [{ outputPath: 'dist/../src' }, /wasm.outputPath/],
      [{ outputPath: 'dist' }, /wasm.outputPath/],
      [{ outputPath: 'dist/**' }, /wasm.outputPath/],
      [{ packageJson: '../other/package.json' }, /Nx-root-relative/],
      [{ packageJson: 'absent/package.json' }, /cannot resolve/],
      [{ semanticManifest: manifest }, /wasm.semanticManifest/],
      [{ loader: 'index.js' }, /Unknown option/],
    ] as const)('rejects invalid mappings %j', (patch, message) => {
      const invalid = { ...wasm, ...patch };
      expect(() =>
        nodes({
          members: { [manifest]: { wasm: invalid } },
        } as RustPluginOptions)
      ).toThrow(message);
    });

    it('rejects symlinked staging directories', () => {
      symlinkSync(join(root, 'js'), join(root, 'dist'), 'dir');
      expect(() => nodes(active)).toThrow(/wasm.outputPath.*symlink/);
    });

    it('requires a distinct distribution and an eligible private library', () => {
      write(packageJson, '{"name":"rust-parent"}');
      expect(() => nodes(active)).toThrow(/distinct Nx project/);
      for (const patch of [
        { publish: null },
        { targets: [] },
        { targets: [cdylib, cdylib] },
      ]) {
        const data = binding('wasm-bindgen');
        Object.assign(data.packages[0], patch);
        output = JSON.stringify(data);
        expect(() => nodes(active)).toThrow(
          /wasm requires publish = false.*cdylib/
        );
      }
    });

    it('requires the actual wasm-bindgen package through a normal dependency', () => {
      const data = binding('unrelated');
      const dep = data.resolve.nodes[0].deps[1];
      dep.name = 'wasm_bindgen';
      output = JSON.stringify(data);
      expect(() => nodes(active)).toThrow(/direct normal wasm-bindgen/);
      data.packages[2].name = 'wasm-bindgen';
      Object.assign(dep, { dep_kinds: [{ kind: 'dev', target: null }] });
      output = JSON.stringify(data);
      expect(() => nodes(active)).toThrow(/direct normal wasm-bindgen/);
    });
  });

  describe('shared Node-API and browser binding', () => {
    const host = 'cfg(not(target_arch = "wasm32"))';
    const web = 'cfg(target_arch = "wasm32")';
    const nodeApi = { packageJson, semanticManifest: nested };
    const wasm = { packageJson, outputPath: 'dist/web' };
    function shared(
      nodeTarget: string | null = host,
      webTarget: string | null = web
    ) {
      const data = binding();
      const runtime = {
        ...binding('wasm-bindgen').packages[2],
        id: 'web-runtime',
      };
      data.packages.push(runtime);
      const [parent] = data.resolve.nodes;
      parent.dependencies.push(runtime.id);
      parent.deps[1].dep_kinds = [{ kind: null, target: nodeTarget }];
      parent.deps.push({
        name: 'wasm_bindgen',
        pkg: runtime.id,
        dep_kinds: [{ kind: null, target: webTarget }],
      });
      data.resolve.nodes.push({ id: runtime.id, dependencies: [], deps: [] });
      return data;
    }
    beforeEach(() => {
      output = JSON.stringify(shared());
    });

    it('can leave either or both bindings unscheduled', async () => {
      const { projects, edges } = await graph({
        members: { [manifest]: { nodeApi, wasm } },
      });
      projects.distribution = { root: 'js' };
      const info = projects['rust-parent'].metadata?.nxRust;
      expect(info.nodeApi.semantic).toEqual(info.wasm.semantic);
      expect(info).not.toHaveProperty('nodeTasks');
      expect(info).not.toHaveProperty('wasmTasks');
      expect(edges()).toHaveLength(1);
      const active = await graph({
        members: { [manifest]: { nodeApi: { ...nodeApi, native }, wasm } },
      });
      active.projects.distribution = { root: 'js' };
      expect(active.projects['rust-parent'].targets).not.toHaveProperty(
        'wasm-build'
      );
      expect(active.edges()).toHaveLength(2);
    });

    it('keeps both records and only schedules the opted-in web producer', async () => {
      const { projects, edges } = await graph({
        members: { [manifest]: { nodeApi, wasm: { ...wasm, execution: {} } } },
      });
      projects.distribution = { root: 'js' };
      const { metadata, targets } = projects['rust-parent'];
      expect(metadata?.nxRust.wasm).toMatchObject(metadata?.nxRust.nodeApi);
      expect(metadata?.nxRust).not.toHaveProperty('nodeTasks');
      expect(targets).not.toHaveProperty('node-build');
      expect(targets?.['wasm-build'].outputs).toEqual([
        '{workspaceRoot}/dist/web',
      ]);
      expect(edges()).toHaveLength(2);
      expect(spawn).toHaveBeenCalledTimes(2);
    });

    it('validates both plans, deduplicates edges and rejects cycles', async () => {
      const { projects, edges } = await graph({
        members: {
          [manifest]: {
            nodeApi: { ...nodeApi, native },
            wasm: { ...wasm, execution: {} },
          },
        },
      });
      projects.distribution = { root: 'js' };
      const { metadata, targets } = projects['rust-parent'];
      expect(metadata?.nxRust).toMatchObject({
        nodeTasks: { native: { build: 'node-build' } },
        wasmTasks: { execution: { build: 'wasm-build' } },
        actions: { 'node-build': 'buildRelease', 'wasm-build': 'build' },
      });
      expect(
        (await edges()).map(({ source, target }) => [source, target])
      ).toEqual([
        ['rust-parent', 'rust-lib'],
        ['distribution', 'rust-parent'],
      ]);
      if (!targets) throw new Error('Expected binding targets');
      for (const key of ['node-prepare', 'wasm-prepare']) {
        targets[key].cache = true;
        expect(edges).toThrow(/conflicts with the binding task/);
        targets[key].cache = false;
      }
      projects['rust-lib'].implicitDependencies = ['distribution'];
      expect(edges).toThrow(/cycle/);
    });

    it.each([
      [web, host],
      [null, web],
      [host, null],
      [host, host],
    ])('rejects incompatible target conditions %s and %s', (a, b) => {
      output = JSON.stringify(shared(a, b));
      expect(() =>
        nodes({ members: { [manifest]: { nodeApi, wasm } } })
      ).toThrow(/target_arch/);
    });

    it('rejects different semantic owners even with a common distribution', () => {
      const data = shared();
      const file = 'other/Cargo.toml';
      write(file);
      write('other/project.json', '{"name":"other"}');
      data.packages.push({
        ...data.packages[1],
        name: 'other',
        id: 'other',
        manifest_path: join(root, file),
      });
      const [parent] = data.resolve.nodes;
      parent.dependencies.push('other');
      parent.deps.push({ ...parent.deps[0], pkg: 'other', name: 'other' });
      data.resolve.nodes.push({ id: 'other', dependencies: [], deps: [] });
      output = JSON.stringify(data);
      expect(() =>
        nodes({
          members: {
            [manifest]: { nodeApi, wasm: { ...wasm, semanticManifest: file } },
          },
        })
      ).toThrow(/same semanticManifest and packageJson/);
    });

    it('keeps cache helpers independent and reserves their targets and outputs', async () => {
      const webPlan = { ...wasm, execution: { localCache: true } };
      const staged = {
        ...nodeApi,
        native: { ...native, localStage: { outputPath: 'dist/selected' } },
      };
      const { projects, edges } = await graph({
        members: { [manifest]: { nodeApi: staged, wasm: webPlan } },
      });
      projects.distribution = { root: 'js' };
      expect(edges()).toHaveLength(2);
      const { targets } = projects['rust-parent'];
      expect(targets?.['node-stage-copy'].dependsOn).toEqual([
        'node-stage-check',
      ]);
      expect(targets?.['wasm-build-generate'].dependsOn).toEqual([
        'wasm-build-check',
      ]);
      expect(() =>
        nodes({
          members: {
            [manifest]: {
              nodeApi: {
                ...nodeApi,
                tasks: { producer: 'wasm-build-generate' },
              },
              wasm: webPlan,
            },
          },
        })
      ).toThrow(/both claim wasm-build-generate/);
      expect(() =>
        nodes({
          members: {
            [manifest]: {
              nodeApi: staged,
              wasm: { ...wasm, tasks: { producer: 'node-stage-copy' } },
            },
          },
        })
      ).toThrow(/both claim node-stage-copy/);
      const overlap = await graph({
        members: {
          [manifest]: {
            nodeApi: {
              ...nodeApi,
              native: { ...native, outputPath: 'dist/web-generated' },
            },
            wasm: webPlan,
          },
        },
      });
      overlap.projects.distribution = { root: 'js' };
      expect(overlap.edges).toThrow(/overlaps/);
    });

    it('requires a common distribution and a semantic dependency on both platforms', () => {
      write('other/package.json', '{"name":"@sample/other"}');
      expect(() =>
        nodes({
          members: {
            [manifest]: {
              nodeApi,
              wasm: { ...wasm, packageJson: 'other/package.json' },
            },
          },
        })
      ).toThrow(/same semanticManifest and packageJson/);
      const data = shared();
      data.resolve.nodes[0].deps[0].dep_kinds = [{ kind: null, target: host }];
      output = JSON.stringify(data);
      expect(() =>
        nodes({ members: { [manifest]: { nodeApi, wasm } } })
      ).toThrow(/both native and wasm32/);
    });

    it('rejects shared task names and overlapping native and web directories', () => {
      expect(() =>
        nodes({
          members: {
            [manifest]: {
              nodeApi: { ...nodeApi, native },
              wasm: { ...wasm, execution: {}, tasks: { prepare: 'node-test' } },
            },
          },
        })
      ).toThrow(/both claim node-test/);
      expect(() =>
        nodes({
          members: {
            [manifest]: {
              nodeApi: { ...nodeApi, native },
              wasm: { ...wasm, outputPath: 'dist/NATIVE/web' },
            },
          },
        })
      ).toThrow(/overlaps wasm.outputPath/);
    });
  });

  it('only adds metadata on opt-in and uses one snapshot per discovery', async () => {
    const project = 'rust-parent';
    const initial = (await graph()).projects[project];
    expect(initial.metadata?.nxRust).not.toHaveProperty('nodeApi');
    expect(
      (await graph({ members: { [manifest]: { nodeApi: false } } })).projects[
        project
      ]
    ).toEqual(initial);
    spawn.mockClear();
    const active = (await graph(options)).projects[project];
    expect(active.targets).toEqual(initial.targets);
    expect(active.metadata?.nxRust.nodeApi).toEqual({
      target: 'adapter',
      semantic: {
        manifest: nested,
        packageName: 'lib',
        dependencyName: 'alias',
        project: 'rust-lib',
      },
      distribution: {
        packageJson,
        packageName: '@sample/js',
        project: 'distribution',
      },
    });
    expect(spawn.mock.calls.map(([cmd, args]) => [cmd, args[0]])).toEqual([
      ['cargo', 'locate-project'],
      ['cargo', 'metadata'],
    ]);
    write(packageJson, '{"name":"@sample/renamed"}');
    write('js/project.json', '{"name":"js-owner"}');
    expect(
      (await graph(options)).projects[project].metadata?.nxRust.nodeApi
        .distribution
    ).toEqual({
      packageJson,
      packageName: '@sample/renamed',
      project: 'js-owner',
    });
  });

  async function scheduled(tasks: BindingTasks, native?: NativeOptions) {
    const result = await graph({
      targetNames: { test: 'verify-rust' },
      members: { [manifest]: { nodeApi: { packageJson, tasks, native } } },
    });
    result.projects.distribution = { root: 'js' };
    const { targets } = result.projects['rust-parent'];
    if (!targets) throw new Error('Expected inferred binding targets');
    return { ...result, targets };
  }

  const native: NativeOptions = {
    profile: 'release',
    outputPath: 'dist/native',
    addon: 'adapter.node',
    declarations: ['js/index.d.ts'],
    noDefaultFeatures: true,
    features: ['selected'],
  };

  describe('Vitest coverage beside a nested native addon', () => {
    const addon = 'bindings/napi/dist/native';
    const key = 'coverage.reportsDirectory';
    const coverage = '../coverage/js';
    const overlap = /node-build.*overlaps distribution:test/;

    async function withCoverage(options: Record<string, unknown>) {
      const file = 'js/bindings/napi/Cargo.toml';
      write(file);
      const data = binding();
      data.packages[0].manifest_path = join(root, file);
      output = JSON.stringify(data);
      const { projects, edges } = await graph(
        {
          members: {
            [file]: {
              nodeApi: {
                packageJson,
                native: { ...native, outputPath: 'js/' + addon },
              },
            },
          },
        },
        [...files, file]
      );
      const test: TargetConfiguration = {
        outputs: [
          '{projectRoot}/{options.coverage.reportsDirectory}',
          '{projectRoot}/test-output/vitest/coverage',
        ],
        options,
      };
      projects.distribution = { root: 'js', targets: { test } };
      return { test, edges };
    }

    it.each([
      ['literal', (path: string) => ({ [key]: path })],
      ['nested', (path: string) => ({ coverage: { reportsDirectory: path } })],
    ] as const)(
      'checks %s paths in defaults and configurations',
      async (_, option) => {
        const { test, edges } = await withCoverage(option(coverage));
        expect(edges).not.toThrow();
        test.configurations = { ci: option('tmp/../' + addon) };
        expect(edges).toThrow(overlap);
      }
    );

    it.each([
      ['collision', { [key]: addon }],
      [
        'conflicting paths',
        { [key]: coverage, coverage: { reportsDirectory: addon } },
      ],
      ['non-string', { [key]: [coverage] }],
      [
        'inherited value',
        { coverage: Object.create({ reportsDirectory: coverage }) },
      ],
      ['missing value', {}],
    ] as const)('rejects unsafe output claims (%s)', async (_, options) => {
      const { edges } = await withCoverage(options);
      expect(edges).toThrow(overlap);
    });
  });

  it('checks ownership and registry review even when the host cannot restore', async () => {
    jest.mocked(rustHost).mockReturnValue('aarch64-pc-windows-msvc');
    const { targets, edges } = await scheduled(
      {},
      { ...native, localStage: { outputPath: 'dist/selected' } }
    );
    expect(targets['node-stage-copy']).toMatchObject({
      cache: false,
      dependsOn: ['node-stage-check'],
    });
    expect(edges).not.toThrow();
    targets['node-stage-copy'].cache = true;
    expect(edges).toThrow(/fixed localStage/);
    const reviewed = await scheduled(
      {},
      { ...native, localCache: { reviewedRegistry: 'inspect' } }
    );
    expect(reviewed.targets['node-build-compile']).toMatchObject({
      cache: false,
      dependsOn: ['node-build-check'],
    });
    expect(reviewed.edges).not.toThrow();
  });

  it('reserves native compilation for a reviewed selection and verifies the public build', async () => {
    const { targets, edges } = await scheduled(
      {},
      {
        ...native,
        localCache: {
          reviewedRegistry: 'a'.repeat(64),
          sharedInputs: ['shared.txt'],
        },
      }
    );
    expect(targets['node-build-compile']).toMatchObject({
      cache: true,
      dependsOn: ['node-build-check'],
      outputs: ['{workspaceRoot}/dist/native-compiled'],
    });
    expect(targets['node-build-check']).toMatchObject({
      cache: false,
      inputs: expect.arrayContaining([
        '{workspaceRoot}/shared.txt',
        '{workspaceRoot}/js/index.d.ts',
      ]),
    });
    expect(targets['node-build']).toMatchObject({
      cache: false,
      dependsOn: ['node-build-compile'],
      outputs: ['{workspaceRoot}/dist/native'],
    });
    expect(targets['node-prepare'].dependsOn).toEqual(['node-build']);
    expect(targets['node-test'].cache).toBe(false);
    expect(edges).not.toThrow();
    targets['node-build-compile'].dependsOn = [];
    expect(edges).toThrow(/fixed nodeApi.native localCache/);
  });

  it('rejects ambiguous or unreviewed addon cache settings', async () => {
    const localCache = { reviewedRegistry: 'inspect' };
    for (const change of [
      { localCache: {} },
      { localCache: { reviewedRegistry: true } },
      { localCache, profile: 'dev' },
      { localCache, localStage: { outputPath: 'dist/copy' } },
      { localCache: { ...localCache, sharedInputs: ['../bad'] } },
    ])
      await expect(
        scheduled({}, { ...native, ...change } as NativeOptions)
      ).rejects.toThrow(/localCache/);
    await expect(
      scheduled({ test: 'node-build-check' }, { ...native, localCache })
    ).rejects.toThrow(/already owned/);
  });

  it('reserves one local copy target with independent verification', async () => {
    const { targets, edges } = await scheduled(
      {},
      {
        ...native,
        localStage: {
          outputPath: 'dist/selected',
          targetName: 'handoff',
          sharedInputs: ['shared.txt'],
        },
      }
    );
    expect(targets['node-build'].cache).toBe(false);
    expect(targets['node-prepare'].dependsOn).toEqual(['node-build']);
    expect(targets.handoff).toMatchObject({
      executor: name + ':stage',
      cache: false,
      outputs: [],
      dependsOn: ['handoff-copy'],
    });
    expect(targets['handoff-check']).toMatchObject({
      cache: false,
      outputs: [],
    });
    const copy = targets['handoff-copy'];
    expect(copy).toMatchObject({
      executor: name + ':stage',
      cache: true,
      dependsOn: ['handoff-check'],
      outputs: [
        '{workspaceRoot}/dist/selected/adapter.node',
        '{workspaceRoot}/dist/selected/index.d.ts',
      ],
      inputs: expect.arrayContaining([
        {
          fileset: '{workspaceRoot}/dist/native/.nx-rust.sha256',
          includeIgnored: true,
        },
        { env: 'NX_DISABLE_REMOTE_CACHE' },
      ]),
    });
    expect(edges()).toHaveLength(2);
    targets.handoff.cache = true;
    expect(edges).toThrow(/fixed localStage/);
    targets.handoff.cache = false;
    copy.inputs = [];
    expect(edges).toThrow(/fixed localStage/);
  });

  it('rejects overlapping local output trees even across case aliases', async () => {
    const { edges } = await scheduled(
      {},
      { ...native, localStage: { outputPath: 'dist/NATIVE/stage' } }
    );
    expect(edges).toThrow(/overlaps/);
  });

  it.each([
    [{ outputPath: 'dist/stage', targetName: 'node-build' }, /already owned/],
    [{ outputPath: 'dist/stage', targetName: 'bad*' }, /literal/],
    [{ outputPath: 'dist/stage', sharedInputs: ['../other'] }, /sharedInputs/],
    [
      { outputPath: 'dist/stage', sharedInputs: ['dist/output'] },
      /sharedInputs/,
    ],
    [{ outputPath: 'src/staged' }, /outputPath/],
  ] as const)('rejects unsafe local staging %j', async (localStage, error) => {
    await expect(
      scheduled({}, { ...native, localStage } as NativeOptions)
    ).rejects.toThrow(error);
  });

  it('uses the selected Cargo profile and keeps exactly one uncached native writer', async () => {
    const { targets, projects, edges } = await scheduled(
      { build: 'addon', test: 'check-addon' },
      native
    );
    expect(targets.addon).toMatchObject({
      executor: name + ':cargo',
      options: {
        features: ['selected'],
        noDefaultFeatures: true,
      },
      outputs: ['{workspaceRoot}/dist/native'],
      cache: false,
      dependsOn: [{ projects: ['rust-lib'], target: 'cargo-build-release' }],
    });
    expect(targets.addon.options).not.toHaveProperty('target');
    expect(targets.addon.inputs).toContain('{workspaceRoot}/js/index.d.ts');
    expect(targets['cargo-build'].inputs).not.toContain(
      '{workspaceRoot}/js/index.d.ts'
    );
    expect(targets['check-addon']).toMatchObject({
      executor: name + ':cargo',
      options: targets.addon.options,
      outputs: [],
      cache: false,
      dependsOn: [{ projects: ['rust-lib'], target: 'cargo-build' }],
    });
    expect(targets['node-prepare'].dependsOn).toEqual(['addon']);
    expect(targets['cargo-build'].outputs).toEqual([]);
    expect(projects['rust-parent'].metadata?.nxRust.actions).toMatchObject({
      addon: 'buildRelease',
      'check-addon': 'test',
    });
    expect(edges()).toHaveLength(2);
    targets.addon.cache = true;
    expect(edges).toThrow(/cache: false/);
    targets.addon.cache = false;
    projects.sibling = {
      root: 'wasm',
      targets: { compile: { outputs: ['{workspaceRoot}/dist/NATIVE/other'] } },
    };
    expect(edges).toThrow(/rust-parent:addon.*overlaps sibling:compile/);
  });

  it.each([
    [{ outputPath: 'src/native' }, /outputPath/],
    [{ outputPath: 'dist/../src' }, /outputPath/],
    [{ addon: '../lib.node' }, /filename/],
    [{ declarations: ['../index.d.ts'] }, /declarations/],
    [{ declarations: ['js/index.d.ts', 'types/INDEX.d.ts'] }, /distinct/],
    [{ target: 'wasm32-unknown-unknown' }, /native target/],
    [{ profile: 'other' }, /dev or release/],
  ] as const)('rejects invalid native settings %j', async (invalid, error) => {
    await expect(
      scheduled({}, { ...native, ...invalid } as NativeOptions)
    ).rejects.toThrow(error);
  });

  it('requires an unambiguous producer and accepts a renamed native target beside an explicit one', async () => {
    await expect(scheduled({ producer: 'other' }, native)).rejects.toThrow(
      /own enabled build/
    );
    write(
      'project.json',
      JSON.stringify({
        name: 'rust-parent',
        targets: { 'node-build': { command: 'node existing.js' } },
      })
    );
    await expect(scheduled({}, native)).rejects.toThrow(/Rename the build/);
    const { targets } = await scheduled(
      { build: 'addon', test: false },
      native
    );
    expect(targets['node-build']).toBeUndefined();
    expect(targets['node-test']).toBeUndefined();
    expect(targets.addon.outputs).toEqual(['{workspaceRoot}/dist/native']);
  });

  it('connects the owning distribution and schedules renamed tasks without claiming files', async () => {
    const { projects, edges, targets } = await scheduled({
      build: 'compile',
      test: 'verify',
      prepare: 'ready',
      producer: 'native',
    });
    targets.native = {
      executor: 'nx:run-commands',
      outputs: ['{projectRoot}/dist/native'],
    };
    expect(targets.compile).toMatchObject({
      dependsOn: ['native'],
      cache: false,
      outputs: [],
      executor: 'nx:noop',
    });
    expect(targets.verify.dependsOn).toEqual(['verify-rust']);
    expect(targets.ready.dependsOn).toEqual(['compile']);
    expect(edges()).toContainEqual({
      source: 'distribution',
      target: 'rust-parent',
      type: 'implicit',
    });
    projects.distribution.implicitDependencies = ['rust-parent'];
    expect(edges()).toHaveLength(1);
    projects.distribution.root = 'other';
    expect(edges).toThrow(/distribution.*js\/package.json/);
  });

  it('keeps explicit binding tasks and included package scripts authoritative', async () => {
    write(
      'project.json',
      JSON.stringify({
        name: 'rust-parent',
        targets: { 'node-build': { command: 'node build.js' } },
      })
    );
    write(
      'package.json',
      JSON.stringify({ scripts: { 'node-test': 'node test.js' } })
    );
    const { targets, edges } = await scheduled({});
    expect(targets['node-build']).toBeUndefined();
    expect(targets['node-test']).toBeUndefined();
    expect(targets['node-prepare'].dependsOn).toEqual(['node-build']);
    targets['node-build'] = {
      executor: 'nx:run-commands',
      outputs: ['{projectRoot}/dist'],
    };
    expect(edges()).toHaveLength(2);
  });

  it('allows direct producer scheduling and requires declared outputs only for inferred preparation', async () => {
    const { targets, edges } = await scheduled({
      build: false,
      test: false,
      producer: 'stage',
    });
    expect(targets['node-build']).toBeUndefined();
    expect(targets['node-test']).toBeUndefined();
    expect(targets['node-prepare'].dependsOn).toEqual(['stage']);
    expect(edges).toThrow(/needs rust-parent:stage/);
    targets.stage = { executor: 'nx:run-commands', outputs: [] };
    expect(edges).toThrow(/stage must declare outputs/);
    expect((await scheduled({})).edges).toThrow(
      /cargo-build must declare outputs/
    );
    expect((await scheduled({ prepare: false })).edges()).toHaveLength(2);
  });

  it('rejects a replaced alias even if its executor name survives merging', async () => {
    const { targets, edges } = await scheduled({ prepare: false });
    targets['node-build'].dependsOn = ['unexpected'];
    expect(edges).toThrow(/node-build.*nx-rust.*other.*filter/);
  });

  it('does not make the semantic crate depend on its own binding', async () => {
    write('nested/lib/package.json', '{"name":"@sample/core"}');
    const { edges } = await graph({
      members: {
        [manifest]: {
          nodeApi: {
            packageJson: 'nested/lib/package.json',
            tasks: { prepare: false },
          },
        },
      },
    });
    expect(edges).toThrow(/rust-parent already depends on @sample\/core/);
  });

  it('requires an enabled test producer unless the binding test is opted out', async () => {
    const config = (tasks: BindingTasks): RustPluginOptions => ({
      targetNames: { test: false },
      members: { [manifest]: { nodeApi: { packageJson, tasks } } },
    });
    await expect(graph(config({ prepare: false }))).rejects.toThrow(
      /node-test needs a distinct producer/
    );
    const { projects } = await graph(config({ prepare: false, test: false }));
    expect(projects['rust-parent'].targets).not.toHaveProperty('node-test');
  });

  it.each([
    [{ build: 'cargo-build' }, /multiple actions/],
    [{ build: 'node-test' }, /multiple actions/],
    [{ producer: 'node-prepare' }, /independent producer/],
    [{ producer: 'node-build' }, /distinct producer/],
    [{ prepare: '^build' }, /literal target name/],
    [{ test: '' }, /nonempty/],
  ] as const)('rejects ambiguous task settings %j', async (tasks, error) => {
    await expect(scheduled(tasks)).rejects.toThrow(error);
  });

  it('keeps the manifest alias separate from the import, package and Nx names', async () => {
    const data = binding();
    data.resolve.nodes[0].deps[0].name = 'my_engine';
    Object.assign(data.packages[0], {
      dependencies: [
        { path: join(root, 'nested/lib'), kind: null, rename: 'my-engine' },
      ],
    });
    write('nested/lib/project.json', '{"name":"semantic"}');
    output = JSON.stringify(data);
    const { projects } = await graph(options);
    expect(projects['rust-parent'].metadata?.nxRust.nodeApi.semantic).toEqual({
      manifest: nested,
      packageName: 'lib',
      dependencyName: 'my_engine',
      alias: 'my-engine',
      project: 'semantic',
    });
  });

  it('respects disabled members even if the package has moved', async () => {
    const results = await nodes({
      members: {
        [manifest]: {
          enabled: false,
          nodeApi: { packageJson: 'missing/package.json' },
        },
      },
    });
    expect(results).toHaveLength(1);
    expect(results[0][0]).toBe(nested);
  });

  it.each([
    { publish: null },
    { publish: ['private'] },
    { targets: [] },
    { targets: [{ ...cdylib, kind: ['example'] }] },
    { targets: [cdylib, cdylib] },
  ])('rejects ineligible library metadata %j only on opt-in', (patch) => {
    const data = binding();
    Object.assign(data.packages[0], patch);
    output = JSON.stringify(data);
    expect(() => nodes()).not.toThrow();
    expect(() => nodes(options)).toThrow(/Cargo.toml.*publish = false.*cdylib/);
  });

  it('requires a normal dependency on the actual napi package, even when renamed', () => {
    const data = binding();
    const dep = data.resolve.nodes[0].deps[1];
    Object.assign(dep, {
      name: 'napi',
      dep_kinds: [{ kind: 'build', target: null }],
    });
    output = JSON.stringify(data);
    expect(() => nodes(options)).toThrow(/direct normal napi/);
    Object.assign(dep, { dep_kinds: [{ kind: null, target: null }] });
    data.packages[2].name = 'other';
    output = JSON.stringify(data);
    expect(() => nodes(options)).toThrow(/direct normal napi/);
  });

  it('requires a local normal dependency and rejects a stale semantic selector', () => {
    expect(() =>
      nodes({
        members: {
          [manifest]: { nodeApi: { packageJson, semanticManifest: manifest } },
        },
      })
    ).toThrow(/semanticManifest.*Cargo.toml.*nested\/lib/);
    for (const kind of ['build', 'dev']) {
      const data = binding();
      Object.assign(data.resolve.nodes[0].deps[0], {
        dep_kinds: [{ kind, target: null }],
      });
      output = JSON.stringify(data);
      expect(() => nodes(options)).toThrow(/semanticManifest.*none/);
    }
  });

  it('rejects missing, escaping and contradictory distribution mappings', () => {
    for (const path of [
      'missing/package.json',
      '../package.json',
      join(root, packageJson),
      'js/other.json',
    ]) {
      expect(() =>
        nodes({ members: { [manifest]: { nodeApi: { packageJson: path } } } })
      ).toThrow(/package.json/);
    }
    const outside = mkdtempSync(join(tmpdir(), 'outside-distribution-'));
    try {
      writeFileSync(join(outside, 'package.json'), '{"name":"elsewhere"}');
      symlinkSync(outside, join(root, 'alias'), 'dir');
      expect(() =>
        nodes({
          members: {
            [manifest]: { nodeApi: { packageJson: 'alias/package.json' } },
          },
        })
      ).toThrow(/alias\/package.json.*inside the Nx root/);
      writeFileSync(join(outside, 'project.json'), '{}');
      symlinkSync(join(outside, 'project.json'), join(root, 'js/project.json'));
      expect(() => nodes(options)).toThrow(/project.json.*outside the Nx root/);
      rmSync(join(root, 'js/project.json'));
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
    write(packageJson, '{}');
    expect(() => nodes(options)).toThrow(/npm package name.*js\/package.json/);
    write(packageJson, '{"name":"@sample/js","nx":{"name":"rust-parent"}}');
    expect(() => nodes(options)).toThrow(
      /js\/package.json.*rust-parent.*distinct/
    );
    write('js/project.json', '{"name":"conflict"}');
    expect(() => nodes(options)).toThrow(/conflict.*rust-parent/);
  });
});
