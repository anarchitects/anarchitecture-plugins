import type { ExecutorContext } from '@nx/devkit';
import childProcess = require('node:child_process');
import fs = require('node:fs');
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
import { PassThrough } from 'node:stream';
import { cargoCommand } from '../../utils/command';
import { hosts, type Host } from '../../utils/host';
import { nativePlan, packageIdentity } from '../../utils/native';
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
  jest
    .spyOn(childProcess, 'execFileSync')
    .mockReturnValue('rustc 1.100.1\nhost: aarch64-apple-darwin\n');
  child = Object.assign(new EventEmitter(), { kill: jest.fn() });
  spawn = jest
    .spyOn(childProcess, 'spawn')
    .mockReturnValue(child as unknown as childProcess.ChildProcess);
});
afterEach(() => {
  jest.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe('web binding producer', () => {
  const target = 'wasm32-unknown-unknown';
  const options = { features: ['browser'], noDefaultFeatures: true };
  const id = 'opaque-web-package';
  let ctx: ExecutorContext;
  let stdout: PassThrough;
  let stage: string;
  let pending: string;
  beforeEach(() => {
    ctx = context('buildRelease');
    const owner = ctx.projectGraph.nodes.semantic.data.metadata?.nxRust;
    owner.wasm = {
      tool: 'wasm-bindgen',
      target: 'web',
      rustTarget: target,
      outputPath: 'dist/web',
    };
    owner.wasmTasks = {
      execution: {
        build: 'custom',
        profile: 'release',
        version: '0.2.130',
        packageId: packageIdentity(id),
        options,
      },
    };
    jest
      .mocked(childProcess.execFileSync)
      .mockReturnValueOnce('host: aarch64-apple-darwin\n')
      .mockReturnValueOnce('wasm-bindgen 0.2.130\n');
    stdout = new PassThrough();
    Object.assign(child, { stdout });
    stage = join(root, 'dist/web');
    pending = join(root, 'dist/.nx-rust-web');
  });

  it('rejects feature overrides and protects unrelated files in the stage', async () => {
    await expect(cargo({}, ctx)).rejects.toThrow(
      /without target or feature overrides/
    );
    mkdirSync(stage, { recursive: true });
    writeFileSync(join(stage, 'web.js'), 'previous');
    writeFileSync(join(stage, 'loader.js'), 'owned');
    await expect(cargo(options, ctx)).rejects.toThrow(/Unexpected file/);
    expect(readFileSync(join(stage, 'web.js'), 'utf8')).toBe('previous');
    expect(readFileSync(join(stage, 'loader.js'), 'utf8')).toBe('owned');
    expect(spawn).not.toHaveBeenCalled();
  });

  function report(packageId = id) {
    const scratch = spawn.mock.calls[0][2].env.CARGO_TARGET_DIR;
    const directory = join(scratch, target, 'release');
    mkdirSync(directory, { recursive: true });
    const artifact = join(directory, 'web.wasm');
    writeFileSync(artifact, 'cargo output');
    stdout.end(
      JSON.stringify({
        reason: 'compiler-artifact',
        profile: { test: false },
        package_id: packageId,
        manifest_path: join(root, projectRoot, 'Cargo.toml'),
        target: { name: 'web', crate_types: ['cdylib'] },
        filenames: [artifact],
      }) + '\n'
    );
    child.emit('close', 0, null);
    return artifact;
  }

  it('never sends another crate’s matching filename to wasm-bindgen', async () => {
    const run = cargo(options, ctx);
    report('other');
    await expect(run).rejects.toThrow(/exactly one matching Cargo artifact/);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(existsSync(pending)).toBe(false);
  });

  it.each(['invalid', 'glue', 'declarations', 'exit', 'interrupt'])(
    'discards failed generation (%s)',
    async (mode) => {
      const error = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      const on = jest.spyOn(process, 'on');
      const tool = Object.assign(new EventEmitter(), { kill: jest.fn() });
      spawn.mockReturnValueOnce(child).mockReturnValueOnce(tool);
      const run = cargo(options, ctx);
      const artifact = report();
      await new Promise((resolve) => setImmediate(resolve));
      expect(spawn.mock.calls[1][1]).toEqual([
        artifact,
        '--target',
        'web',
        '--out-name',
        'web',
        '--out-dir',
        pending,
      ]);
      for (const suffix of ['.js', '.d.ts', '_bg.wasm', '_bg.wasm.d.ts'])
        writeFileSync(join(pending, 'web' + suffix), 'invalid');
      if (mode === 'glue' || mode === 'declarations') {
        writeFileSync(
          join(pending, 'web_bg.wasm'),
          Buffer.from('0061736d01000000', 'hex')
        );
        if (mode === 'declarations')
          writeFileSync(
            join(pending, 'web.js'),
            "export const file = 'web_bg.wasm';"
          );
      }
      if (mode === 'interrupt') {
        on.mock.calls.find(([event]) => event === 'SIGTERM')?.[1]('SIGTERM');
        expect(tool.kill).toHaveBeenCalledWith('SIGTERM');
        expect(child.kill).not.toHaveBeenCalled();
      }
      tool.emit('close', mode === 'exit' ? 7 : 0, null);
      if (mode === 'invalid')
        await expect(run).rejects.toThrow(/invalid WebAssembly module/);
      else if (mode === 'glue' || mode === 'declarations')
        await expect(run).rejects.toThrow(new RegExp('invalid web ' + mode));
      else {
        await expect(run).resolves.toEqual({ success: false });
        expect(error).toHaveBeenCalledWith(
          expect.stringContaining(mode === 'exit' ? 'exit 7' : 'SIGTERM')
        );
      }
      expect(existsSync(stage)).toBe(false);
      expect(existsSync(pending)).toBe(false);
      expect(existsSync(artifact)).toBe(false);
    }
  );
});

describe('native addon producer', () => {
  const config = {
    outputPath: 'dist/binding',
    addon: 'addon.node',
    declarations: ['types.d.ts'],
  };
  const id = 'opaque-package-id';
  let ctx: ExecutorContext;
  let stdout: PassThrough;
  let output: string;
  let pending: string;
  beforeEach(() => {
    ctx = context('build');
    const metadata = ctx.projectGraph.nodes.semantic.data.metadata?.nxRust;
    metadata.nodeApi = { target: 'bridge' };
    metadata.nodeTasks = {
      native: nativePlan(config, 'custom', projectRoot, id, root),
    };
    stdout = new PassThrough();
    Object.assign(child, { stdout });
    writeFileSync(join(root, 'types.d.ts'), 'export {};');
    output = join(root, config.outputPath);
    pending = join(root, 'dist/.nx-rust-binding');
  });

  it.each(Object.keys(hosts) as Host[])(
    'sets an install name only for the selected macOS library on %s',
    (host) => {
      const [platform, cpu] = hosts[host];
      jest.spyOn(os, 'platform').mockReturnValue(platform);
      jest.spyOn(os, 'arch').mockReturnValue(cpu);
      jest.spyOn(childProcess, 'execFileSync').mockReturnValue('host: ' + host);
      if (platform === 'linux') {
        jest.spyOn(process.report, 'getReport').mockReturnValue({
          header: host.endsWith('-gnu') ? { glibcVersionRuntime: '2.36' } : {},
          sharedObjects: ['/lib/ld-musl-x86_64.so.1'],
        });
      }
      const { args } = cargoCommand({}, ctx);
      expect(args[0]).toBe(platform === 'darwin' ? 'rustc' : 'build');
      expect(args.slice(args.indexOf('--lib'))).toEqual([
        '--lib',
        '--message-format=json-render-diagnostics',
        ...(platform === 'darwin'
          ? ['--', '-Clink-arg=-Wl,-install_name,@rpath/addon.node']
          : []),
      ]);
    }
  );

  function fixture() {
    const scratch = spawn.mock.calls[0][2].env.CARGO_TARGET_DIR;
    const directory = join(scratch, 'aarch64-apple-darwin/debug');
    mkdirSync(directory, { recursive: true });
    const library = join(directory, 'libbridge.dylib');
    const record = {
      reason: 'compiler-artifact',
      profile: { test: false },
      package_id: id,
      manifest_path: join(root, projectRoot, 'Cargo.toml'),
      target: { name: 'bridge', crate_types: ['cdylib'] },
      filenames: [join(directory, 'other.rlib'), library],
    };
    const send = (overrides = {}) =>
      stdout.write(JSON.stringify({ ...record, ...overrides }) + '\n');
    return { library, send };
  }

  it('accepts only the selected crate and cdylib and serializes writers to one directory', async () => {
    const run = cargo({}, ctx);
    const { library, send } = fixture();
    expect(spawn.mock.calls[0][1]).toEqual(
      expect.arrayContaining([
        '--lib',
        '--message-format=json-render-diagnostics',
      ])
    );
    await expect(cargo({}, ctx)).rejects.toThrow(/another writer/);
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(existsSync(output)).toBe(false);
    const binary = Buffer.alloc(32);
    binary.writeUInt32LE(0xfeedfacf);
    binary.writeUInt32LE(0x0100000c, 4);
    binary.writeUInt32LE(6, 12);
    writeFileSync(library, binary);
    send({ package_id: 'other' });
    send({ manifest_path: join(root, 'other/Cargo.toml') });
    send({ target: { name: 'bridge', crate_types: ['rlib'] } });
    send({ target: { name: 'another', crate_types: ['cdylib'] } });
    send({ profile: { test: true } });
    send();
    child.emit('close', 0, null);
    await expect(run).resolves.toEqual({ success: true });
    expect(readFileSync(join(output, 'addon.node'))).toEqual(binary);
    expect(readFileSync(join(output, 'types.d.ts'), 'utf8')).toBe('export {};');
    expect(existsSync(pending)).toBe(false);
  });

  it.each([
    'absent',
    'duplicate',
    'missing',
    'outside',
    'symlink',
    'lost declaration',
  ])('leaves no stale files for %s output', async (failure) => {
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, 'addon.node'), 'stale');
    const run = cargo({}, ctx);
    const { library, send } = fixture();
    if (failure === 'duplicate') {
      send();
      send();
    }
    if (failure === 'missing') send();
    if (failure === 'outside')
      send({ filenames: [join(root, 'libbridge.dylib')] });
    if (failure === 'symlink') {
      symlinkSync(join(root, 'types.d.ts'), library);
      send();
    }
    if (failure === 'lost declaration') {
      writeFileSync(library, 'binary');
      rmSync(join(root, 'types.d.ts'));
      send();
    }
    child.emit('close', 0, null);
    await expect(run).rejects.toThrow(/exactly one|Missing or empty|symlink/);
    expect(existsSync(output)).toBe(false);
    expect(existsSync(pending)).toBe(false);
  });

  it('preserves unrelated files and rejects symlinks or missing declarations before compilation', async () => {
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, 'other'), 'keep');
    await expect(cargo({}, ctx)).rejects.toThrow(/Unexpected file/);
    expect(readFileSync(join(output, 'other'), 'utf8')).toBe('keep');
    rmSync(output, { recursive: true });
    symlinkSync(root, output, 'dir');
    await expect(cargo({}, ctx)).rejects.toThrow(/symlink/);
    rmSync(output);
    rmSync(join(root, 'types.d.ts'));
    await expect(cargo({}, ctx)).rejects.toThrow(/Missing or empty/);
    expect(existsSync(pending)).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('reports a locked addon without running Cargo or leaving a writer lock', async () => {
    mkdirSync(output, { recursive: true });
    const addon = join(output, 'addon.node');
    writeFileSync(addon, 'locked');
    jest.spyOn(fs, 'unlinkSync').mockImplementationOnce(() => {
      throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    });
    await expect(cargo({}, ctx)).rejects.toThrow(/Close processes/);
    expect(spawn).not.toHaveBeenCalled();
    expect(readFileSync(addon, 'utf8')).toBe('locked');
    expect(existsSync(pending)).toBe(false);
  });

  it('rejects native publication after cancellation even with a complete artifact', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const on = jest.spyOn(process, 'on');
    const run = cargo({}, ctx);
    const { library, send } = fixture();
    writeFileSync(library, 'binary');
    send();
    on.mock.calls.find(([event]) => event === 'SIGTERM')?.[1]('SIGTERM');
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
    child.emit('close', 0, null);
    await expect(run).resolves.toEqual({ success: false });
    expect(existsSync(output)).toBe(false);
    expect(existsSync(pending)).toBe(false);
  });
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
        'aarch64-apple-darwin',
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

it('stops only the Windows Cargo tree on Ctrl+Break and waits for close', async () => {
  jest.spyOn(os, 'platform').mockReturnValue('win32');
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest
    .mocked(childProcess.execFileSync)
    .mockReturnValue('host: x86_64-pc-windows-msvc\r\n');
  const stop = jest
    .spyOn(childProcess, 'spawnSync')
    .mockReturnValue({ status: 0 } as childProcess.SpawnSyncReturns<Buffer>);
  const on = jest.spyOn(process, 'on');
  const original = process.env;
  process.env = { ...original, SystemRoot: root };
  try {
    Object.assign(child, { pid: 54321, exitCode: null });
    const run = cargo({}, context('build'));
    const interrupt = on.mock.calls.find(
      ([event]) => event === 'SIGBREAK'
    )?.[1];
    interrupt?.('SIGBREAK');
    child.emit('close', 0, null);
    await expect(run).resolves.toEqual({ success: false });
    expect(stop).toHaveBeenCalledWith(
      join(root, 'System32', 'taskkill.exe'),
      ['/PID', '54321', '/T', '/F'],
      expect.objectContaining({ windowsHide: true })
    );
    expect(child.kill).not.toHaveBeenCalled();
  } finally {
    process.env = original;
  }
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

it.each([
  'wrong kind',
  'wrong executable',
  'duplicate',
  'wrong package',
  'wrong profile',
  'failed build',
])(
  'invalidates the entire staged output on %s and releases the writer lock',
  async (failure) => {
    const ctx = context('buildRelease');
    const metadata = ctx.projectGraph.nodes.semantic.data.metadata;
    if (!metadata) throw new Error('Missing fixture');
    const host = 'aarch64-apple-darwin';
    const options = { features: ['extra'], noDefaultFeatures: true };
    metadata.nxRust.staged = {
      custom: {
        host,
        packageId: packageIdentity('tool'),
        options,
        outputPath: 'dist/native',
        artifacts: [
          { name: 'tool', kind: 'rlib', file: 'libtool.rlib' },
          { name: 'probe', kind: 'example', file: 'probe' },
        ],
      },
    };
    const output = join(root, 'dist/native');
    mkdirSync(output, { recursive: true });
    writeFileSync(join(output, 'probe'), 'stale');
    expect(() => cargoCommand({}, ctx)).toThrow(/without overrides/);
    const stdout = new PassThrough();
    Object.assign(child, { stdout });
    const build = cargo(options, ctx);
    const [, args, { env }] = spawn.mock.calls[0];
    expect(args.slice(-6)).toEqual([
      '--no-default-features',
      '--features=extra',
      '--lib',
      '--example',
      'probe',
      '--message-format=json-render-diagnostics',
    ]);
    expect(existsSync(output)).toBe(false);
    await expect(cargo(options, ctx)).rejects.toThrow(/another writer/);
    const compiled = join(env.CARGO_TARGET_DIR, host, 'release');
    mkdirSync(join(compiled, 'examples'), { recursive: true });
    const lib = join(compiled, 'libtool.rlib');
    const exe = join(compiled, 'examples', 'probe');
    writeFileSync(lib, 'library');
    writeFileSync(exe, 'probe');
    const record = {
      reason: 'compiler-artifact',
      manifest_path: join(root, projectRoot, 'Cargo.toml'),
      package_id: 'tool',
      profile: { test: false },
    };
    stdout.write(
      JSON.stringify({
        ...record,
        target: { name: 'tool', kind: ['rlib'], crate_types: ['rlib'] },
        filenames: [lib],
      }) + '\n'
    );
    const path =
      failure === 'wrong profile'
        ? join(env.CARGO_TARGET_DIR, host, 'debug/examples/probe')
        : exe;
    const example =
      JSON.stringify({
        ...record,
        package_id: failure === 'wrong package' ? 'other' : 'tool',
        target: {
          name: 'probe',
          kind: [failure === 'wrong kind' ? 'bin' : 'example'],
          crate_types: ['bin'],
        },
        filenames: [path],
        executable: failure === 'wrong executable' ? null : path,
      }) + '\n';
    stdout.write(example);
    if (failure === 'duplicate') stdout.write(example);
    child.emit('close', failure === 'failed build' ? 1 : 0, null);
    if (failure === 'failed build')
      await expect(build).resolves.toEqual({ success: false });
    else
      await expect(build).rejects.toThrow(
        /exactly one matching Cargo artifact for probe/
      );
    for (const path of [
      output,
      join(root, 'dist/.nx-rust-native'),
      env.CARGO_TARGET_DIR,
    ])
      expect(existsSync(path)).toBe(false);
  }
);

it('cannot report a partial or stale build as successful and never shares scratch', async () => {
  const ctx = context('build');
  const metadata = ctx.projectGraph.nodes.semantic.data.metadata;
  if (!metadata) throw new Error('Missing fixture');
  metadata.nxRust.selection = {
    host: 'aarch64-apple-darwin',
    packageId: packageIdentity('tool'),
    artifacts: ['one', 'two'].map((file) => ({
      name: file,
      kind: 'bin',
      file,
    })),
    options: {},
  };
  const triple = 'aarch64-apple-darwin';
  const output = join(root, projectRoot, 'dist/nx-rust', triple, 'dev/default');
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'one'), 'stale');
  const stdout = new PassThrough();
  Object.assign(child, { stdout });
  const build = cargo({}, ctx);
  const scratch = spawn.mock.calls[0][2].env.CARGO_TARGET_DIR;
  const compiled = join(scratch, triple, 'debug');
  mkdirSync(compiled, { recursive: true });
  writeFileSync(join(compiled, 'one'), 'new');
  const executable = join(compiled, 'one');
  stdout.write(
    JSON.stringify({
      reason: 'compiler-artifact',
      manifest_path: join(root, projectRoot, 'Cargo.toml'),
      package_id: 'tool',
      target: { name: 'one', crate_types: ['bin'] },
      profile: { test: false },
      executable,
      filenames: [executable],
    }) + '\n'
  );
  child.emit('close', 0, null);
  await expect(build).rejects.toThrow(
    /exactly one matching Cargo artifact for two/
  );
  expect(readFileSync(join(output, 'one'), 'utf8')).toBe('stale');
  expect(existsSync(scratch)).toBe(false);
  Object.assign(child, { stdout: new PassThrough() });
  const next = cargo({}, ctx);
  const second = spawn.mock.calls[1][2].env;
  expect(second.CARGO_TARGET_DIR).not.toBe(scratch);
  expect(second.CARGO_HOME).toBe(join(second.CARGO_TARGET_DIR, 'home'));
  child.emit('close', 0, null);
  await expect(next).rejects.toThrow(
    /exactly one matching Cargo artifact for one/
  );
  expect(existsSync(second.CARGO_TARGET_DIR)).toBe(false);
});
