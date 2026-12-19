import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { verifyGraph } from './rust-graph.mjs';

const repo = resolve(import.meta.dirname, '../..');
const temp = mkdtempSync(join(tmpdir(), 'nx-rust-'));
const plugin = '@anarchitects/nx-rust';

function pack() {
  const cwd = join(repo, 'packages/rust');
  const [artifact] = JSON.parse(
    execFileSync(
      'npm',
      ['pack', '--ignore-scripts', '--json', '--pack-destination', temp],
      {
        cwd,
        encoding: 'utf8',
        env: { ...process.env, npm_config_cache: join(temp, 'npm-cache') },
      }
    )
  );
  const archive = join(temp, artifact.filename);
  assert.equal(artifact.name, plugin);
  const files = artifact.files.map((f) => f.path);
  for (const file of files.filter((f) => /\.(js|d\.ts)$/.test(f))) {
    assert.doesNotMatch(
      execFileSync('tar', ['-xOf', archive, 'package/' + file], {
        encoding: 'utf8',
      }),
      /['"](?:nx|@nx\/[^/'"]+)\/(?:dist\/)?src\//,
      file
    );
  }
  assert(files.includes('dist/index.js') && files.includes('dist/index.d.ts'));
  assert(
    !files.some(
      (file) => file.endsWith('.tsbuildinfo') || file.startsWith('src/')
    )
  );
  for (const file of ['LICENSE', 'NOTICE', 'README.md']) {
    assert.deepEqual(
      execFileSync('tar', ['-xOf', archive, 'package/' + file]),
      readFileSync(join(file === 'README.md' ? cwd : repo, file))
    );
  }
  console.log(
    artifact.filename,
    createHash('sha256').update(readFileSync(archive)).digest('hex')
  );
  return archive;
}

const core = 'crates/modeling-core';
const metamodel = 'crates/modeling-metamodel';
const manifests = [
  'Cargo.toml',
  core + '/Cargo.toml',
  metamodel + '/Cargo.toml',
];

function fixture(root) {
  function write(file, text) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  write(
    'Cargo.toml',
    `[workspace]
resolver = "3"
members = ["crates/*"]
default-members = ["${core}"]
[workspace.package]
edition = "2024"
version = "0.0.0"
`
  );
  for (const crate of [core, metamodel]) {
    write(
      crate + '/src/lib.rs',
      crate === core
        ? 'pub fn value() -> u32 { 42 }\n'
        : '#[cfg(feature = "renamed")]\n#[test]\nfn local_dependency() { assert_eq!(renamed::value(), 42); }\n'
    );
    write(
      crate + '/Cargo.toml',
      `[package]
name = "${crate.slice(7)}"
version.workspace = true
edition.workspace = true
${
  crate === metamodel
    ? '[dependencies]\nrenamed = { path = "../modeling-core", package = "modeling-core", optional = true }'
    : ''
}
`
    );
  }
  write(
    'Cargo.lock',
    `version = 4

[[package]]
name = "modeling-core"
version = "0.0.0"

[[package]]
name = "modeling-metamodel"
version = "0.0.0"
dependencies = [
 "modeling-core",
]
`
  );
}

function snapshot(root) {
  return [
    'Cargo.toml',
    'Cargo.lock',
    ...readdirSync(join(root, 'crates'), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .sort(),
  ].map((file) => {
    const path = resolve(root, file);
    return [path, readFileSync(path, 'utf8')];
  });
}

// Exercise the Cargo-only tree separately. No Node or Nx on the native PATH.
function nativeCheck() {
  const root = join(temp, 'native');
  const bin = join(temp, 'bin');
  mkdirSync(bin);
  for (const tool of ['cargo', 'rustc', 'rustdoc']) {
    symlinkSync(
      execFileSync('which', [tool], { encoding: 'utf8' }).trim(),
      join(bin, tool)
    );
  }
  fixture(root);
  const before = snapshot(root);
  const env = {
    ...process.env,
    PATH: bin + ':/usr/bin:/bin',
    CARGO_HOME: join(temp, 'native-home'),
    RUSTUP_AUTO_INSTALL: '0',
  };
  for (const tool of ['node', 'nx']) {
    assert(!env.PATH.split(':').some((dir) => existsSync(join(dir, tool))));
  }
  for (const action of ['build', 'test']) {
    execFileSync(
      'cargo',
      [
        action,
        '--workspace',
        '--all-features',
        '--frozen',
        '--target-dir',
        join(temp, 'native-target'),
      ],
      { cwd: root, env }
    );
  }
  assert.deepEqual(snapshot(root), before);
  assert(!existsSync(join(root, 'target')));
  console.log('Native Cargo passed without Node or Nx');
}

function nestedCheck(root, hook, context) {
  const dir = join(root, 'tools/probe');
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'src/lib.rs'), '');
  writeFileSync(
    join(dir, 'Cargo.toml'),
    '[workspace]\n[package]\nname = "probe"\nversion = "1.0.0"\nedition = "2024"\n'
  );
  const files = [...manifests, 'tools/probe/Cargo.toml'];
  assert.throws(
    () => hook(files, {}, context),
    /tools\/probe\/Cargo.toml.*missing Cargo.lock/
  );
  assert.equal(
    hook(files, { workspaceManifests: ['Cargo.toml'] }, context).length,
    2
  );
  const lock = 'version = 4\n[[package]]\nname = "probe"\nversion = "1.0.0"\n';
  writeFileSync(join(dir, 'Cargo.lock'), lock);
  const results = hook(files, {}, context);
  assert.equal(results.length, 3);
  const project = results.find(([file]) => file === 'tools/probe/Cargo.toml')[1]
    .projects['tools/probe'];
  assert.equal(
    project.metadata.cargo.workspaceManifest,
    'tools/probe/Cargo.toml'
  );
  assert.equal(readFileSync(join(dir, 'Cargo.lock'), 'utf8'), lock);
  assert(!existsSync(join(dir, 'target')));
}

function verify(archive, nx, yarn) {
  const root = join(temp, nx);
  const home = join(temp, 'cargo-' + nx);
  mkdirSync(root);
  mkdirSync(home);
  const env = {
    ...process.env,
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
    NX_ISOLATE_PLUGINS: 'true',
    YARN_ENABLE_SCRIPTS: 'false',
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
    CARGO_HOME: home,
  };
  const run = (cmd, args, cwd = root) =>
    execFileSync(cmd, args, { cwd, env, encoding: 'utf8' }).trim();
  const host = {
    nx,
    '@nx/devkit': nx,
    '@nx/js': nx,
    ...(nx === '24.1.1' ? { '@nx/conformance': nx } : {}),
  };
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({
      private: true,
      name: 'rust-consumer',
      packageManager: 'yarn@' + yarn,
      devDependencies: {
        ...host,
        typescript: '6.0.3',
        [plugin]: 'file:' + archive,
      },
    })
  );
  writeFileSync(
    join(root, '.yarnrc.yml'),
    'nodeLinker: node-modules\nnpmMinimalAgeGate: 0\n'
  );
  assert.equal(run('corepack', ['yarn', '--version']), yarn);
  // Provision the Nx host before creating any Cargo files.
  run('corepack', ['yarn', 'install']);
  Object.assign(env, {
    COREPACK_ENABLE_NETWORK: '0',
    YARN_ENABLE_NETWORK: 'false',
    npm_config_offline: 'true',
  });
  const require = createRequire(join(root, 'package.json'));
  const installed = createRequire(require.resolve(plugin));
  assert.equal(
    realpathSync(require.resolve(plugin + '/package.json')),
    join(realpathSync(root), 'node_modules', plugin, 'package.json')
  );
  for (const peer of ['nx', '@nx/devkit']) {
    const file = peer + '/package.json';
    assert.equal(installed.resolve(file), require.resolve(file));
    assert.equal(
      createRequire(require.resolve('@nx/devkit')).resolve(file),
      require.resolve(file)
    );
  }
  assert.equal(require('typescript/package.json').version, '6.0.3');
  for (const peer of Object.keys(host))
    assert.equal(require(peer + '/package.json').version, nx);
  const { createNodes, createNodesV2, createDependencies } = require(plugin);
  assert.equal(typeof createDependencies, 'function');
  assert.equal(createNodes, createNodesV2);
  assert.equal(createNodes[0], '**/Cargo.toml');

  const options = {
    workspaceManifests: ['Cargo.toml'],
    members: { [manifests[2]]: { projectName: 'semantic' } },
  };
  writeFileSync(
    join(root, 'nx.json'),
    JSON.stringify({ plugins: [{ plugin, options }] })
  );
  fixture(root);
  const before = snapshot(root);
  const bin = join(root, 'node_modules/nx', require('nx/package.json').bin.nx);
  const cli = (...args) =>
    JSON.parse(
      run(process.execPath, [bin, 'show', ...args, '--json'], join(root, core))
    );
  const projects = cli('projects');
  assert(
    projects.includes('rust-modeling-core') && projects.includes('semantic')
  );
  const model = cli('project', 'semantic');
  assert.equal(model.root, metamodel);
  assert.deepEqual(model.metadata.cargo, {
    packageName: 'modeling-metamodel',
    packageVersion: '0.0.0',
    externalDependencies: [],
    workspaceManifest: 'Cargo.toml',
    defaultMember: false,
    localDependencies: [manifests[1]],
  });
  assert.deepEqual(snapshot(root), before);
  assert(!existsSync(join(home, 'registry')) && !existsSync(join(home, 'git')));
  assert(!existsSync(join(root, 'target')));
  writeFileSync(
    join(root, 'nx.json'),
    JSON.stringify({
      plugins: [
        { plugin, include: ['**/Cargo.toml'], exclude: [manifests[2]] },
      ],
    })
  );
  const filtered = cli('projects');
  assert(
    filtered.includes('rust-modeling-core') &&
      !filtered.includes('rust-modeling-metamodel')
  );

  const alias = join(temp, nx + '-alias');
  symlinkSync(root, alias, 'dir');
  const context = { workspaceRoot: alias, nxJsonConfiguration: {} };
  const discover = () => createNodesV2[1](manifests, options, context);
  // Direct invocation from outside the consumer also exercises a symlinked root.
  const previous = process.env.CARGO_HOME;
  const path = process.env.PATH;
  process.env.CARGO_HOME = home;
  try {
    process.env.PATH = home;
    assert.throws(discover, /ENOENT/);
    process.env.PATH = join(temp, 'bin');
    assert.equal(discover().length, 2);
    for (const [invalid, diagnostic] of [
      [{ unknown: true }, /Unknown option nx-rust.unknown/],
      [{ targetNames: { lint: 'cargo-test' } }, /maps multiple actions/],
      [
        {
          members: {
            [manifests[1]]: { projectName: 'rust-modeling-metamodel' },
          },
        },
        /both claim rust-modeling-metamodel/,
      ],
    ]) {
      assert.throws(
        () => createNodes[1](manifests, invalid, context),
        diagnostic
      );
    }
    const project = join(root, core, 'project.json');
    writeFileSync(
      project,
      JSON.stringify({ name: 'wrong-root', root: metamodel })
    );
    assert.throws(discover, /Align the project root/);
    rmSync(project);
    const lock = join(root, 'Cargo.lock');
    renameSync(lock, lock + '.saved');
    assert.throws(discover, /missing Cargo.lock/);
    assert(!existsSync(lock));
    renameSync(lock + '.saved', lock);
    const manifest = join(root, 'Cargo.toml');
    const original = readFileSync(manifest, 'utf8');
    writeFileSync(manifest, original.replace('0.0.0', '0.0.1'));
    assert.throws(discover, /Cargo.lock/);
    writeFileSync(manifest, '[broken');
    assert.throws(discover, /Cargo.toml.*failed/);
    writeFileSync(manifest, original);
    const dependency = join(root, manifests[1]);
    const pkg = readFileSync(dependency, 'utf8');
    writeFileSync(
      dependency,
      pkg + '\n[dependencies]\nmissing-offline-dep = "1"\n'
    );
    assert.throws(discover, /offline|no matching package/);
    writeFileSync(dependency, pkg);
    assert.equal(discover().length, 2);
    nestedCheck(root, createNodes[1], context);
  } finally {
    process.env.PATH = path;
    if (previous === undefined) delete process.env.CARGO_HOME;
    else process.env.CARGO_HOME = previous;
  }
  assert.deepEqual(snapshot(root), before);
  verifyGraph({ root, bin, env, plugin, nx, core, metamodel });
  // An unavailable offline dependency can create Cargo's cache directory
  // marker. No index, source, git checkout or package download is allowed.
  const registry = join(home, 'registry');
  if (existsSync(registry))
    assert.deepEqual(readdirSync(registry), ['CACHEDIR.TAG']);
  assert(!existsSync(join(home, 'git')));
  assert(!existsSync(join(root, 'target')));
  console.log(`Verified Nx/devkit ${nx} and Yarn ${yarn}`);
}

// Capture unexpected Cargo HTTP attempts even if a failed request would
// otherwise look like the expected missing-dependency diagnostic.
let connections = 0;
const proxy = createServer((socket) => {
  connections++;
  socket.destroy();
});
try {
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  process.env.CARGO_HTTP_PROXY = 'http://127.0.0.1:' + proxy.address().port;
  process.env.CARGO_HTTP_TIMEOUT = '2';
  process.env.CARGO_NET_RETRY = '0';
  const archive = pack();
  console.log(
    'Candidate base',
    execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
    }).trim(),
    process.version,
    process.platform,
    process.arch
  );
  for (const [tool, ...args] of [
    ['rustc', '-vV'],
    ['cargo', '-vV'],
    ['cargo', 'clippy', '--version'],
    ['rustfmt', '--version'],
    ['cc', '--version'],
    ['ld', '-version_details'],
    ['xcrun', '--sdk', 'macosx', '--show-sdk-version'],
    ['sw_vers', '-productVersion'],
  ]) {
    const info = execFileSync(tool, args, { encoding: 'utf8' }).trim();
    console.log(
      tool,
      args.join(' '),
      tool === 'ld' ? JSON.parse(info).version : info.split('\n')[0]
    );
  }
  nativeCheck();
  verify(archive, '24.1.1', '4.18.1');
  verify(archive, '24.1.0', '4.19.0');
  // Let any queued connections reach the listener after the synchronous hooks.
  await setImmediate();
  await setImmediate();
  assert.equal(connections, 0, 'Unexpected Cargo proxy connections');
} finally {
  proxy.close();
  rmSync(temp, { recursive: true, force: true });
}
