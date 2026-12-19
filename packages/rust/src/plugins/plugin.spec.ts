import childProcess = require('node:child_process');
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
import type { RustPluginOptions } from '../utils/options';
import { createNodes, createNodesV2 } from './plugin';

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
        { id: 'opaque-1', deps: [{ name: 'alias', pkg: 'opaque-2' }] },
        { id: 'opaque-2', deps: [] },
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

beforeEach(() => {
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
  expect(projects[0][1].projects?.['.']).toEqual({
    name: 'rust-parent',
    metadata: {
      cargo: {
        packageName: 'parent',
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
  output = JSON.stringify(next);
  const updated = await nodes();
  expect(
    updated[0][1].projects?.['.'].metadata?.cargo.localDependencies
  ).toEqual([]);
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
  [{ members: { [nested]: { enabled: 0 } } }, /boolean/],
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
    expect(() => nodes()).toThrow(/Cargo.toml.*Check Cargo and rustc on PATH/);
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
