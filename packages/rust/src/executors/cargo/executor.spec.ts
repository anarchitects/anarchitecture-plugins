import type { ExecutorContext } from '@nx/devkit';
import childProcess = require('node:child_process');
import os = require('node:os');
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import cargo from './executor';

jest.mock('../../utils/fingerprint', () => ({
  buildEnvironment: () => ({ PATH: process.env.PATH }),
}));

let root: string;
const projectRoot = "nested team's directory/lib";
function context(action: string) {
  return {
    root: join(root, 'link'),
    projectName: 'semantic',
    targetName: 'custom',
    projectGraph: {
      nodes: {
        semantic: {
          data: {
            root: projectRoot,
            metadata: {
              nxRust: {
                project: 'semantic',
                root: projectRoot,
                actions: { custom: action },
              },
              cargo: {
                workspaceManifest: "nested team's directory/Cargo.toml",
                packageName: 'native-package',
                packageVersion: '1.2.3',
              },
            },
          },
        },
      },
    },
  } as unknown as ExecutorContext;
}

let spawn: jest.SpyInstance;
let child: EventEmitter & { kill: jest.Mock };
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(os.tmpdir(), 'rust-task-')));
  mkdirSync(join(root, projectRoot), { recursive: true });
  writeFileSync(
    join(root, "nested team's directory/Cargo.toml"),
    '[workspace]'
  );
  writeFileSync(
    join(root, projectRoot, 'Cargo.toml'),
    '[package]\nname = "native-package"'
  );
  symlinkSync(root, join(root, 'link'), 'dir');
  jest.spyOn(os, 'platform').mockReturnValue('darwin');
  jest.spyOn(os, 'arch').mockReturnValue('arm64');
  child = Object.assign(new EventEmitter(), { kill: jest.fn() });
  spawn = jest
    .spyOn(childProcess, 'spawn')
    .mockReturnValue(child as unknown as childProcess.ChildProcess);
});
afterEach(() => {
  jest.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

it.each([
  ['build', ['build', '--profile', 'dev']],
  ['buildRelease', ['build', '--profile', 'release']],
  ['test', ['test', '--profile', 'test']],
  ['check', ['check']],
  ['lint', ['clippy']],
] as const)(
  'uses the discovered package and fixed %s action',
  async (action, command) => {
    const run = cargo(
      { features: ['foo', 'bar'], noDefaultFeatures: true },
      context(action)
    );
    child.emit('close', 0, null);
    await expect(run).resolves.toEqual({ success: true });
    expect(spawn).toHaveBeenCalledWith(
      'cargo',
      [
        ...command,
        '--manifest-path',
        join(root, projectRoot, 'Cargo.toml'),
        '--package',
        'native-package@1.2.3',
        '--frozen',
        '--target',
        'host-tuple',
        '--no-default-features',
        '--features=foo',
        '--features=bar',
      ],
      expect.objectContaining({
        cwd: join(root, "nested team's directory"),
        stdio: 'inherit',
      })
    );
    expect(existsSync(spawn.mock.calls[0][2].env.CARGO_TARGET_DIR)).toBe(false);
  }
);

it('limits rustfmt to a read-only check and propagates a mismatch', async () => {
  const ctx = context('format');
  await expect(cargo({ features: ['foo'] }, ctx)).rejects.toThrow(
    /fmt --check/
  );
  expect(spawn).not.toHaveBeenCalled();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const run = cargo({}, ctx);
  child.emit('close', 1, null);
  await expect(run).resolves.toEqual({ success: false });
  expect(spawn.mock.calls[0][1]).toEqual([
    'fmt',
    '--check',
    '--manifest-path',
    join(root, projectRoot, 'Cargo.toml'),
    '--package',
    'native-package',
  ]);
});

it('fails before spawning for stale identity, unknown actions or unsupported options', async () => {
  const ctx = context('check');
  await expect(cargo({}, context('other'))).rejects.toThrow(/inferred/);
  await expect(
    cargo({ target: 'wasm32-unknown-unknown' }, ctx)
  ).rejects.toThrow(/native target/);
  await expect(cargo({ features: [' '] }, ctx)).rejects.toThrow(/features/);
  const overrides = { features: ['extra'], package: 'sibling' };
  await expect(cargo(overrides, ctx)).rejects.toThrow(/option "package"/);
  writeFileSync(
    join(root, projectRoot, 'Cargo.toml'),
    '[package]\nname = "sibling"'
  );
  await expect(cargo({}, ctx)).rejects.toThrow(/identity mismatch/);
  expect(spawn).not.toHaveBeenCalled();
});

it('reports unsupported hosts before executing', async () => {
  jest.spyOn(os, 'platform').mockReturnValue('linux');
  await expect(cargo({}, context('check'))).rejects.toThrow(
    /Unsupported nx-rust host linux/
  );
  expect(spawn).not.toHaveBeenCalled();
});

it('forwards cancellation and waits for close even when Cargo exits zero', async () => {
  const error = jest
    .spyOn(console, 'error')
    .mockImplementation(() => undefined);
  const on = jest.spyOn(process, 'on');
  const off = jest.spyOn(process, 'off');
  const run = cargo({}, context('build'));
  const scratch = spawn.mock.calls[0][2].env.CARGO_TARGET_DIR;
  const interrupt = on.mock.calls.find(([event]) => event === 'SIGINT')?.[1];
  interrupt?.('SIGINT');
  expect(child.kill).toHaveBeenCalledWith('SIGINT');
  expect(existsSync(scratch)).toBe(true);
  child.emit('close', 0, null);
  await expect(run).resolves.toEqual({ success: false });
  expect(error).toHaveBeenCalledWith(expect.stringContaining('SIGINT'));
  expect(off).toHaveBeenCalledWith('SIGINT', interrupt);
  expect(existsSync(scratch)).toBe(false);
});

it('reports a real PATH lookup failure under VERCEL', async () => {
  spawn.mockRestore();
  const env = process.env;
  try {
    process.env = { ...env, PATH: root, VERCEL: '1' };
    await expect(cargo({}, context('build'))).rejects.toThrow(
      /cargo build.*ENOENT.*PATH/
    );
  } finally {
    process.env = env;
  }
});

it('cannot report a partial or stale build as successful and never shares scratch', async () => {
  const ctx = context('build');
  const metadata = ctx.projectGraph.nodes.semantic.data.metadata;
  if (!metadata) throw new Error('Missing fixture');
  metadata.nxRust.selection = { files: ['one', 'two'], options: {} };
  const triple = 'aarch64-apple-darwin';
  const output = join(root, projectRoot, 'dist/nx-rust', triple, 'dev/default');
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'one'), 'stale');
  const build = cargo({}, ctx);
  const scratch = spawn.mock.calls[0][2].env.CARGO_TARGET_DIR;
  const compiled = join(scratch, triple, 'debug');
  mkdirSync(compiled, { recursive: true });
  writeFileSync(join(compiled, 'one'), 'new');
  child.emit('close', 0, null);
  await expect(build).rejects.toThrow(/Missing Cargo artifact: two/);
  expect(readFileSync(join(output, 'one'), 'utf8')).toBe('stale');
  expect(existsSync(scratch)).toBe(false);
  const next = cargo({}, ctx);
  const second = spawn.mock.calls[1][2].env;
  expect(second.CARGO_TARGET_DIR).not.toBe(scratch);
  expect(second.CARGO_HOME).toBe(join(second.CARGO_TARGET_DIR, 'home'));
  child.emit('close', 0, null);
  await expect(next).rejects.toThrow(/Missing Cargo artifact: one/);
  expect(existsSync(second.CARGO_TARGET_DIR)).toBe(false);
});
