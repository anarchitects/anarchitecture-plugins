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
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { packageArchive, runNpm } from './package-archive.mjs';

const rust = resolve(import.meta.dirname, '../../packages/rust');
const semver = createRequire(join(rust, 'package.json'))('semver');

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

// Resolve once, then install an exact matching pair. The two packages can
// appear on the registry at different times during an Nx release.
function selectNx(peers) {
  const range = peers.nx;
  assert.equal(peers['@nx/devkit'], range);
  const selection = env.RUST_PORTABILITY_NX ?? 'minimum';
  if (selection === 'minimum') return semver.minVersion(range).version;
  if (selection !== 'latest') {
    assert(
      semver.valid(selection) && semver.satisfies(selection, range),
      `Expected minimum, latest or an exact Nx version in ${range}`
    );
    return selection;
  }
  const versions = (name) => {
    const result = runNpm(
      ['view', name + '@' + range, 'version', '--json', '--prefer-online'],
      options
    );
    return [JSON.parse(result)].flat();
  };
  const devkit = new Set(versions('@nx/devkit'));
  const latest = semver.maxSatisfying(
    versions('nx').filter((v) => devkit.has(v)),
    range
  );
  assert(latest, 'No aligned stable Nx and Devkit release in ' + range);
  return latest;
}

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
  const { archive, manifest } = packageArchive(rust, root);
  const compiler = execFileSync('rustc', ['-vV'], options);
  const cargo = execFileSync('cargo', ['-vV'], options);
  const host = /^host: (\S+)/m.exec(compiler)[1];
  const release = /^release: (\S+)/m.exec(compiler)[1];
  assert.equal(
    /^release: (\S+)/m.exec(cargo)[1],
    release,
    'Rust and Cargo toolchain mismatch'
  );
  if (env.EXPECT_RUST_HOST) {
    assert.equal(host, env.EXPECT_RUST_HOST);
    assert(
      semver.satisfies(release, '>=1.100.1 <2'),
      'Unexpected CI Rust version ' + release
    );
    if (env.RUSTUP_TOOLCHAIN && env.RUSTUP_TOOLCHAIN !== 'stable')
      assert.equal(release, env.RUSTUP_TOOLCHAIN);
  }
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
  const version = selectNx(manifest.peerDependencies);
  console.log('Native consumer', 'Rust/Cargo', release, 'Nx/Devkit', version);
  write('package.json', {
    name: 'portable-consumer',
    private: true,
    devDependencies: {
      nx: version,
      '@nx/devkit': version,
      [manifest.name]: 'file:./plugin.tgz',
    },
  });
  cpSync(archive, path('plugin.tgz'));
  runNpm(['install', '--ignore-scripts', '--no-fund', '--no-audit'], options);
  for (const name of ['nx', '@nx/devkit']) {
    const installed = JSON.parse(
      readFileSync(path('node_modules/' + name + '/package.json'))
    );
    assert.equal(installed.version, version, name + ' version mismatch');
  }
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
    'engine/Cargo.toml': {
      projectName: 'engine',
      stageBuilds: {
        dev: {
          outputPath: 'dist/selected',
          artifacts: [
            { kind: 'rlib', name: 'engine' },
            { kind: 'example', name: 'probe' },
          ],
        },
      },
    },
    'tool/Cargo.toml': { projectName: 'tool', cacheBuilds: {} },
    [binding + '/Cargo.toml']: {
      projectName: 'binding',
      nodeApi: { packageJson: 'packages/first/package.json', native },
    },
  };
  mkdirSync(path('engine/examples'));
  write(
    'engine/examples/probe.rs',
    'fn main() { println!("{}", engine::value()); }\n'
  );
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
  assert.equal(task('engine:cargo-build'), 'success');
  const probe = process.platform === 'win32' ? 'probe.exe' : 'probe';
  assert(readFileSync(path('dist/selected/libengine.rlib')).length);
  assert.equal(
    execFileSync(path('dist/selected/' + probe), [], options).trim(),
    '40'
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
