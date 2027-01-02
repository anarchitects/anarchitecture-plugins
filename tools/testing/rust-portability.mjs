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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { packageArchive, runNpm } from './package-archive.mjs';
import { pythonDiscovery, workspace } from './rust-graph.mjs';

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
  return status(id);
}
function status(id) {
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
  const cached = [
    'aarch64-apple-darwin',
    'x86_64-unknown-linux-gnu',
    'x86_64-pc-windows-msvc',
  ].includes(host);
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
    localStage: { outputPath: 'dist/restored' },
  };
  // One fixed reviewed selection. Registry compilation is still fresh on
  // unqualified hosts. Never turn an inspection result into approval.
  mkdirSync(path('reviewed/src'), { recursive: true });
  write(
    'reviewed/Cargo.toml',
    '[package]\nname = "reviewed"\nversion = "1.0.0"\nedition = "2024"\n[workspace]\n[dependencies]\nunicode-ident = "=1.0.27"\n'
  );
  write(
    'reviewed/src/lib.rs',
    "pub fn check() -> bool { unicode_ident::is_xid_start('a') }\n"
  );
  execFileSync(
    'cargo',
    [
      'generate-lockfile',
      '--offline',
      '--manifest-path',
      'reviewed/Cargo.toml',
    ],
    options
  );
  const reviewed = {
    outputPath: 'dist/reviewed',
    artifacts: [{ kind: 'rlib', name: 'reviewed' }],
    localCache: { reviewedRegistry: 'inspect' },
  };
  const members = {
    'reviewed/Cargo.toml': {
      projectName: 'reviewed',
      stageBuilds: { release: reviewed },
    },
    'engine/Cargo.toml': {
      projectName: 'engine',
      stageBuilds: {
        dev: {
          outputPath: 'dist/selected',
          localCache: { sharedInputs: ['shared.txt'] },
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
  write('shared.txt', 'first');
  write(
    'engine/Cargo.toml',
    readFileSync(path('engine/Cargo.toml'), 'utf8') +
      '\n[features]\nextra = []\n'
  );
  write(
    'engine/examples/probe.rs',
    'fn main() { println!("{}", engine::value() + if cfg!(feature="extra") { 2 } else { 0 }); }\n'
  );
  const configure = () =>
    write('nx.json', {
      plugins: [
        {
          plugin: manifest.name,
          options: {
            workspaceManifests: [
              'Cargo.toml',
              'tool/Cargo.toml',
              'reviewed/Cargo.toml',
            ],
            members,
          },
        },
      ],
    });
  configure();
  const reviewTask = 'reviewed:cargo-build-release';
  const approval =
    '2357a458cd33a185c0fc6ded0bc18aa78c3ae5cbdc3cfad7e48f531c184b9f09';
  const inspect = nx(
    ['run', reviewTask + '-check', '--output-style=static'],
    1
  );
  assert(inspect.includes('reviewedRegistry: ' + approval), inspect);
  reviewed.localCache.reviewedRegistry = approval;
  configure();
  const reviewCache = host === 'aarch64-apple-darwin';
  const profile = JSON.parse(nx(['show', 'project', 'reviewed', '--json']));
  assert.equal(
    profile.targets['cargo-build-release-compile'].cache,
    reviewCache
  );
  for (const repeat of [false, true]) {
    for (const suffix of ['', '-compiled', '-inputs'])
      rmSync(path('dist/reviewed' + suffix), clean);
    assert.equal(task(reviewTask), 'success');
    assert.equal(status(reviewTask + '-check'), 'success');
    assert.match(
      status(reviewTask + '-compile'),
      repeat && reviewCache ? /^local-cache/ : /^success$/
    );
    assert(readFileSync(path('dist/reviewed/libreviewed.rlib')).length);
  }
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
  assert.equal(execFileSync(path(dir + binary), [], options).trim(), '40');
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
          (host === 'aarch64-apple-darwin'
            ? 'x86_64-pc-windows-msvc'
            : 'aarch64-apple-darwin'),
      ],
      1
    ),
    /native target/
  );
  const probe = process.platform === 'win32' ? 'probe.exe' : 'probe';
  const selected = ['libengine.rlib', probe].map((f) =>
    path('dist/selected/' + f)
  );
  const engine = JSON.parse(nx(['show', 'project', 'engine', '--json']));
  assert.equal(engine.targets['cargo-build-compile'].cache, cached);
  const cleanSelection = () => {
    for (const suffix of ['', '-compiled', '-inputs'])
      rmSync(path('dist/selected' + suffix), clean);
  };
  function buildEngine(hit, value = '40') {
    assert.equal(task('engine:cargo-build'), 'success');
    assert.equal(status('engine:cargo-build-check'), 'success');
    assert.match(
      status('engine:cargo-build-compile'),
      hit ? /^local-cache/ : /^success$/
    );
    assert.equal(execFileSync(selected[1], [], options).trim(), value);
    return selected.map(digest);
  }
  const original = buildEngine(false);
  cleanSelection();
  const rebuilt = buildEngine(cached);
  if (cached) assert.deepEqual(rebuilt, original);
  write('shared.txt', 'second');
  buildEngine(false);
  const source = readFileSync(path('engine/src/lib.rs'), 'utf8');
  write('engine/src/lib.rs', source.replace('40', '41'));
  buildEngine(false, '41');
  write('engine/src/lib.rs', source);
  buildEngine(cached);
  const locked = readFileSync(path('Cargo.lock'), 'utf8');
  write('Cargo.lock', locked + '\n# portable invalidation check\n');
  buildEngine(false);
  write('Cargo.lock', locked);
  buildEngine(cached);
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], options).trim();
  write(
    'rust-toolchain.toml',
    '[toolchain]\npath = ' + JSON.stringify(sysroot) + '\n'
  );
  buildEngine(false);
  rmSync(path('rust-toolchain.toml'));
  write('shared.txt', 'first');
  cleanSelection();
  const restoredSelection = buildEngine(cached);
  if (cached) assert.deepEqual(restoredSelection, original);
  const dev = members['engine/Cargo.toml'].stageBuilds.dev;
  dev.features = ['extra'];
  configure();
  buildEngine(false, '42');
  delete dev.features;
  const policy = dev.localCache;
  delete dev.localCache;
  configure();
  cleanSelection();
  assert.equal(task('engine:cargo-build'), 'success');
  assert.equal(execFileSync(selected[1], [], options).trim(), '40');
  dev.localCache = policy;
  configure();
  task('binding:node-build');
  const hash = digest(path(addon));
  task('binding:node-stage');
  assert.equal(status('binding:node-stage-copy'), 'success');
  rmSync(path('dist/restored'), clean);
  task('binding:node-stage');
  assert.match(
    status('binding:node-stage-copy'),
    cached ? /^local-cache/ : /^success$/
  );
  assert.equal(digest(path(replay)), hash);
  mkdirSync(path('installed app'));
  cpSync(path(replay), path('installed app/first.node'));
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
  const bytes = readFileSync(path(addon));
  writeFileSync(path(addon), Buffer.concat([bytes, Buffer.from('tampered')]));
  assert.match(
    nx(['run', 'binding:node-stage', '--output-style=static'], 1),
    /Changed native inputs or snapshot/
  );
  assert(!existsSync(path(replay)));
  writeFileSync(path(addon), bytes);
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
  const pythonRoot = path('python graph');
  mkdirSync(pythonRoot);
  symlinkSync(
    path('node_modules'),
    join(pythonRoot, 'node_modules'),
    'junction'
  );
  const bin = JSON.parse(readFileSync(path('node_modules/nx/package.json'))).bin
    .nx;
  const fixture = workspace(pythonRoot, path('node_modules/nx/' + bin), env);
  fixture.write('package.json', { name: 'graph-consumer', private: true });
  pythonDiscovery(fixture, manifest.name);
} finally {
  rmSync(root, clean);
}
