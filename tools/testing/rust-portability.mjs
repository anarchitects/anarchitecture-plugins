// One packed host, one real binding. The package-specific consumer suites
// separately exercise distribution, loaders, fallback and migration.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { packageArchive, runNpm } from './package-archive.mjs';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'nx rust portability ')));
const path = (file) => join(root, file);
const write = (file, data) =>
  writeFileSync(
    path(file),
    typeof data === 'string' ? data : JSON.stringify(data)
  );
const digest = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const env = {
  ...process.env,
  NX_DAEMON: 'false',
  NX_NO_CLOUD: 'true',
  NX_DISABLE_REMOTE_CACHE: 'true',
  NX_SKIP_NX_CACHE: 'false',
  NX_DISABLE_NX_CACHE: 'false',
  NX_PROFILE: path('trace.json'),
  CARGO_NET_OFFLINE: 'true',
  RUSTUP_AUTO_INSTALL: '0',
};
const options = { cwd: root, env, encoding: 'utf8', timeout: 600_000 };
function nx(args, status = 0) {
  const bin = JSON.parse(readFileSync(path('node_modules/nx/package.json'))).bin
    .nx;
  const result = spawnSync(
    process.execPath,
    [path('node_modules/nx/' + bin), ...args],
    options
  );
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  assert.equal(result.status, status, output);
  return status === 0 ? result.stdout : output;
}
function task(id, ...args) {
  nx(['run', id, '--output-style=static', ...args]);
  return JSON.parse(readFileSync(path('trace.json'))).find(
    (e) => e.ph === 'X' && e.name === id
  ).args.status;
}
const clean = { recursive: true, force: true, maxRetries: 5 };
try {
  const { archive, manifest } = packageArchive(
    resolve(import.meta.dirname, '../../packages/rust'),
    root
  );
  const host = /^host: (\S+)/m.exec(execFileSync('rustc', ['-vV'], options))[1];
  if (process.env.EXPECT_RUST_HOST)
    assert.equal(host, process.env.EXPECT_RUST_HOST);
  const cached = host === 'aarch64-apple-darwin';
  console.log(
    'Packed plugin',
    digest(archive),
    host,
    process.version,
    process.arch
  );
  cpSync(join(import.meta.dirname, 'rust-native'), root, {
    recursive: true,
    filter: (file) => !/[\\/]target$/.test(file),
  });
  const lock = digest(path('Cargo.lock'));
  write('package.json', {
    name: 'portable-consumer',
    private: true,
    devDependencies: {
      nx: '24.1.0',
      '@nx/devkit': '24.1.0',
      [manifest.name]: 'file:./plugin.tgz',
    },
  });
  cpSync(archive, path('plugin.tgz'));
  runNpm(['install', '--ignore-scripts', '--no-fund', '--no-audit'], options);
  const binding = 'packages/first/native';
  const addon = 'dist/native/first.node';
  const replay = 'dist/restored/first.node';
  write('.gitignore', 'node_modules/\n.nx/\ndist/\ntarget/\n');
  write('packages/first/package.json', { name: '@sample/first' });
  write('packages/first/project.json', { name: 'consumer' });
  // The cacheable Cargo proof has a closed graph. Even a sibling workspace
  // member using NAPI-RS would require an index in the isolated compiler home.
  cpSync(path('engine'), path('tool'), { recursive: true });
  write(
    'tool/Cargo.toml',
    readFileSync(path('engine/Cargo.toml'), 'utf8') +
      '\n[workspace]\nresolver = "3"\n'
  );
  execFileSync(
    'cargo',
    ['generate-lockfile', '--offline', '--manifest-path', 'tool/Cargo.toml'],
    options
  );
  write(
    'tool/src/main.rs',
    'fn main() {\n    println!("{}", engine::value());\n}\n'
  );
  const native = {
    outputPath: 'dist/native',
    addon: 'first.node',
    features: ['selected'],
    noDefaultFeatures: true,
    profile: 'release',
    ...(cached && { localStage: { outputPath: 'dist/restored' } }),
  };
  const members = {
    'tool/Cargo.toml': { projectName: 'tool', cacheBuilds: {} },
    [binding + '/Cargo.toml']: {
      projectName: 'binding',
      nodeApi: { packageJson: 'packages/first/package.json', native },
    },
  };
  write('nx.json', {
    plugins: [
      {
        plugin: manifest.name,
        options: {
          workspaceManifests: ['Cargo.toml', 'tool/Cargo.toml'],
          members,
        },
      },
    ],
  });
  const project = JSON.parse(nx(['show', 'project', 'tool', '--json']));
  const build = project.targets['cargo-build'];
  assert.equal(build.cache, cached);
  const binary = process.platform === 'win32' ? 'engine.exe' : 'engine';
  const dir = 'tool/dist/nx-rust/' + host + '/dev/default/';
  const files = [binary, 'libengine.rlib'];
  assert.deepEqual(
    build.outputs.sort(),
    files
      .map((file) => '{projectRoot}/' + dir.slice('tool/'.length) + file)
      .sort()
  );
  assert.equal(task('tool:cargo-build'), 'success');
  assert.equal(execFileSync(path(dir + binary), [], options).trim(), '40');
  const hashes = files.map((file) => digest(path(dir + file)));
  rmSync(path(dir), clean);
  const restored = task('tool:cargo-build');
  if (cached) {
    assert.match(restored, /^local-cache/);
    assert.deepEqual(
      files.map((file) => digest(path(dir + file))),
      hashes
    );
  } else assert.equal(restored, 'success');
  for (const action of ['check', 'lint', 'format', 'test'])
    task('tool:cargo-' + action);
  assert.match(
    nx(
      [
        'run',
        'tool:cargo-check',
        '--output-style=static',
        '--verbose',
        '--',
        '--target=' +
          (cached ? 'x86_64-pc-windows-msvc' : 'aarch64-apple-darwin'),
      ],
      1
    ),
    /native target/
  );
  task('binding:node-build');
  const hash = digest(path(addon));
  if (cached) {
    task('binding:node-stage');
    rmSync(path('dist/restored'), clean);
    task('binding:node-stage');
    const trace = JSON.parse(readFileSync(path('trace.json')));
    assert.match(
      trace.find((e) => e.name === 'binding:node-stage-copy').args.status,
      /^local-cache/
    );
    assert.equal(digest(path(replay)), hash);
  }
  mkdirSync(path('installed app'));
  cpSync(path(cached ? replay : addon), path('installed app/first.node'));
  execFileSync(
    process.execPath,
    [
      '-e',
      `
    const assert = require('node:assert/strict');
    const addon = require('./first.node');
    assert.equal(addon.value(),40);
    assert(!require('node:fs').existsSync(addon.buildDir()));
  `,
    ],
    {
      cwd: path('installed app'),
      env: { PATH: '', SystemRoot: process.env.SystemRoot },
    }
  );
  if (process.platform === 'darwin') {
    // The cleanup probe above deliberately embeds OUT_DIR in the addon.
    // Compare fresh release builds of a binding without that export.
    write(
      binding + '/src/lib.rs',
      '#[napi_derive::napi]\npub fn value() -> u32 { engine::value() }\n'
    );
    const freshBuild = () => {
      options.env = { ...env, TMPDIR: mkdtempSync(path('scratch ')) };
      assert.equal(task('binding:node-build'), 'success');
      const id = execFileSync('otool', ['-D', addon], options).trim();
      assert.equal(id.split('\n').at(-1), '@rpath/first.node');
      execFileSync(
        process.execPath,
        [
          '-e',
          "require('node:assert/strict').equal(require('./dist/native/first.node').value(), 40)",
        ],
        options
      );
      return digest(path(addon));
    };
    const firstHash = freshBuild();
    assert.equal(freshBuild(), firstHash);
    options.env = env;
    console.log(
      'Verified matching fresh macOS addons',
      native.addon,
      firstHash
    );
  }
  write(
    binding + '/src/lib.rs',
    'compile_error!("intentional portable failure");'
  );
  assert.match(
    nx(['run', 'binding:node-build', '--output-style=static'], 1),
    /intentional portable failure/
  );
  assert(!existsSync(path(addon)) && !existsSync(path(replay)));
  assert.equal(digest(path('Cargo.lock')), lock);
  assert(!existsSync(path('target')));
  console.log(
    'Verified native load, failure cleanup and Cargo tasks',
    host,
    hash,
    cached ? 'local restoration' : 'uncached'
  );
} finally {
  rmSync(root, clean);
}
