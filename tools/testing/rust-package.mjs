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
  copyFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { packageArchive } from './package-archive.mjs';
import { verifyGraph, workspace } from './rust-graph.mjs';
import { provisionRegistry, verifyNative } from './rust-native.mjs';
import { verifyRegistry } from './rust-registry.mjs';
import { verifyModeling } from './rust-modeling.mjs';
import { verifyGovernance } from './rust-governance.mjs';
import { verifyModelingBrowser } from './rust-wasm-modeling.mjs';
import { verifyWasm } from './rust-wasm.mjs';
import { verifyBrowser, verifySharedBinding } from './rust-wasm-browser.mjs';

const modeling = process.argv.includes('--modeling');
const governance = process.argv.includes('--governance');
const cache = process.argv.includes('--wasm-cache');
const modelingBrowser = process.argv.includes('--wasm-modeling');
const browser =
  modelingBrowser || cache || process.argv.includes('--wasm-browser');
const wasm = browser || process.argv.includes('--wasm');
const bindings =
  wasm || governance || modeling || process.argv.includes('--node-api');

const repo = resolve(import.meta.dirname, '../..');
const temp = mkdtempSync(join(tmpdir(), 'nx-rust-'));
const plugin = '@anarchitects/nx-rust';
const manifest = JSON.parse(
  readFileSync(join(repo, 'packages/rust/package.json'), 'utf8')
);

function checkPackage() {
  const cwd = join(repo, 'packages/rust');
  const { archive: candidate, files } = packageArchive(cwd, temp);
  const archive = join(temp, 'nx-rust.tgz');
  // The documented file specifier requires this relative name.
  copyFileSync(candidate, archive);
  assert.equal(manifest.name, plugin);
  assert.equal(manifest.publishConfig.access, 'public');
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
  for (const file of [
    'LICENSE',
    'NOTICE',
    'README.md',
    'executors.json',
    'schemas/cargo.json',
    'schemas/stage.json',
  ]) {
    assert.deepEqual(
      execFileSync('tar', ['-xOf', archive, 'package/' + file]),
      readFileSync(
        join(['LICENSE', 'NOTICE'].includes(file) ? repo : cwd, file)
      )
    );
  }
  console.log(
    plugin + '@' + manifest.version,
    createHash('sha256').update(readFileSync(archive)).digest('hex'),
    files.length,
    'files'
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

function quickStart(root, run, specifier) {
  const readme = readFileSync(
    join(root, 'node_modules', plugin, 'README.md'),
    'utf8'
  );
  // Check literal commands against the shipped guide. Never execute arbitrary Markdown.
  const nx = (...args) => {
    assert(readme.includes(['yarn', 'nx', ...args].join(' ')));
    return run('corepack', ['yarn', 'nx', ...args]);
  };
  assert(readme.includes('yarn nx add ' + specifier));
  assert.match(readme, /^yarn nx add @anarchitects\/nx-rust$/m);
  assert(readme.includes('`' + manifest.peerDependencies.nx + '`'));
  const config = join(root, 'nx.json');
  const [registration, scoped, renamed, cached] = Array.from(
    readme.matchAll(/```json\n([\s\S]*?)\n```/g),
    (match) => JSON.parse(match[1])
  );
  const register = (settings) =>
    writeFileSync(config, JSON.stringify(settings));
  assert.deepEqual(registration, { plugins: [plugin] });
  register(registration);
  const project = 'rust-modeling-core';
  assert(nx('show', 'projects').includes(project));
  const data = JSON.parse(nx('show', 'project', project, '--json'));
  assert.equal(data.root, core);
  assert.equal(data.metadata.cargo.packageName, 'modeling-core');
  assert.equal(data.targets['cargo-check'].executor, plugin + ':cargo');
  nx('run', project + ':cargo-check');
  nx('run', project + ':cargo-test');
  nx('run-many', '-p', project, '-t', 'cargo-test', '--graph=tasks.json');
  assert(existsSync(join(root, 'tasks.json')));
  assert.match(
    nx(
      'run',
      'rust-modeling-metamodel:cargo-test',
      '--output-style=static',
      '--',
      '--features=renamed',
      '--noDefaultFeatures=true'
    ),
    /local_dependency .*ok/
  );
  assert(
    nx(
      'show',
      'projects',
      '--affected',
      '--files=' + core + '/src/lib.rs'
    ).includes('rust-modeling-metamodel')
  );
  register({ plugins: [scoped] });
  const showCore = () =>
    JSON.parse(nx('show', 'project', 'core-native', '--json'));
  assert.equal(showCore().root, core);
  register(renamed);
  const { targets } = JSON.parse(nx('show', 'project', project, '--json'));
  assert.equal(targets['native-dev'].executor, plugin + ':cargo');
  assert.equal(targets.clippy.executor, plugin + ':cargo');
  assert.equal(targets['cargo-lint'], undefined);
  register({ plugins: [cached] });
  const artifact =
    'dist/nx-rust/aarch64-apple-darwin/dev/default/libmodeling_core.rlib';
  assert.deepEqual(showCore().targets['cargo-build'].outputs, [
    '{projectRoot}/' + artifact,
  ]);
  nx('run', 'core-native:cargo-build');
  assert(readme.includes(core + '/' + artifact));
  assert(readFileSync(join(root, core, artifact)).length);
  rmSync(join(root, core, 'dist'), { recursive: true });
  console.log(
    'Verified nx add, manual registration, README commands and optional dependency'
  );
}

function verify(archive, nx, yarn, full) {
  const root = join(temp, nx);
  const home = join(temp, 'cargo-' + nx);
  mkdirSync(root);
  mkdirSync(home);
  const env = {
    ...process.env,
    NX_DAEMON: 'false',
    NX_NO_CLOUD: 'true',
    NX_ISOLATE_PLUGINS: 'true',
    // The outer build may bypass cache. The disposable hosts must exercise
    // their own local cache, including explicit --skipNxCache rollback runs.
    NX_SKIP_NX_CACHE: 'false',
    NX_DISABLE_NX_CACHE: 'false',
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
        ...((full || browser) && { '@nx/vite': nx, vite: '8.1.6' }),
        ...((modeling || governance) && { '@types/node': '20.19.9' }),
        ...(governance && {
          '@nx/vite': nx,
          vite: '8.0.9',
          'vite-plugin-dts': '4.5.4',
          tslib: '2.9.1',
        }),
        typescript: '6.0.3',
      },
    })
  );
  writeFileSync(
    join(root, '.yarnrc.yml'),
    'nodeLinker: node-modules\nnpmMinimalAgeGate: 0\n'
  );
  assert.equal(run('corepack', ['yarn', '--version']), yarn);
  // Start with an installed host and an existing, locked Cargo workspace.
  run('corepack', ['yarn', 'install']);
  // Compare against the host so unrelated warnings (e.g. conformance) remain visible.
  const peerWarnings = () =>
    run('corepack', ['yarn', 'explain', 'peer-requirements'])
      .split('\n')
      .filter((line) => line.includes('✘'))
      .sort();
  const baselineWarnings = peerWarnings();
  const config = join(root, 'nx.json');
  writeFileSync(config, '{}');
  fixture(root);
  const before = snapshot(root);
  const specifier = plugin + '@file:' + relative(root, archive);
  assert(!existsSync(join(root, 'node_modules', plugin)));
  run('corepack', ['yarn', 'nx', 'add', specifier]);
  assert.deepEqual(
    peerWarnings(),
    baselineWarnings,
    'Plugin changed peer diagnostics'
  );
  assert.equal(readFileSync(config, 'utf8'), '{}');
  assert.deepEqual(snapshot(root), before);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.devDependencies[plugin], 'file:' + relative(root, archive));
  const resolutions = readFileSync(join(root, 'yarn.lock'), 'utf8')
    .split('\n')
    .filter((line) => /^ {2}resolution: ".*@npm:/.test(line))
    .sort();
  assert(resolutions.length);
  console.log(
    'Registry resolutions',
    nx,
    createHash('sha256')
      .update(resolutions.join('\n') + '\n')
      .digest('hex')
  );
  Object.assign(env, {
    COREPACK_ENABLE_NETWORK: '0',
    YARN_ENABLE_NETWORK: 'false',
    npm_config_offline: 'true',
  });
  const require = createRequire(join(root, 'package.json'));
  const installed = createRequire(require.resolve(plugin));
  const installedManifest = require(plugin + '/package.json');
  assert.equal(installedManifest.name, plugin);
  assert.equal(installedManifest.version, manifest.version);
  assert.deepEqual(
    installedManifest.peerDependencies,
    manifest.peerDependencies
  );
  assert.equal(installedManifest.publishConfig.access, 'public');
  const collection = require.resolve(plugin + '/executors.json');
  const { cargo } = require(collection).executors;
  const loadExecutor = createRequire(collection);
  assert.equal(typeof loadExecutor(cargo.implementation).default, 'function');
  assert.equal(loadExecutor(cargo.schema).type, 'object');
  assert.equal(typeof require(plugin + '/fingerprint').fingerprint, 'function');
  run(process.execPath, [
    '--input-type=module',
    '--eval',
    `import assert from 'node:assert/strict';
     import { name, createNodes, createNodesV2, createDependencies } from '${plugin}';
     assert.equal(name, '${plugin}');
     assert.equal(typeof createDependencies, 'function');
     assert.equal(createNodes, createNodesV2);`,
  ]);
  assert.equal(
    realpathSync(require.resolve(plugin + '/package.json')),
    join(realpathSync(root), 'node_modules', plugin, 'package.json')
  );
  for (const peer of ['nx', '@nx/devkit']) {
    assert.deepEqual(
      resolutions.filter((line) =>
        line.startsWith('  resolution: "' + peer + '@npm:')
      ),
      ['  resolution: "' + peer + '@npm:' + nx + '"'],
      'Expected a single host resolution for ' + peer
    );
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
  const bin = join(root, 'node_modules/nx', require('nx/package.json').bin.nx);
  if (bindings) {
    provisionRegistry(home);
    for (const layout of modelingBrowser || cache
      ? ['nested']
      : modeling || browser
      ? ['nested', 'split']
      : wasm
      ? ['web', 'shared']
      : governance
      ? ['native']
      : ['native', 'registry']) {
      const dir = root + '-' + layout;
      mkdirSync(dir);
      symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
      const localEnv = {
        ...env,
        NX_PROFILE: join(dir, 'trace.json'),
        NX_DISABLE_REMOTE_CACHE: 'true',
      };
      const ws = workspace(dir, bin, localEnv);
      ws.write('package.json', pkg);
      if (browser || governance)
        copyFileSync(join(root, 'yarn.lock'), join(dir, 'yarn.lock'));
      if (modelingBrowser) verifyModelingBrowser(ws, plugin);
      else if (browser)
        verifyBrowser(ws, plugin, layout, cache ? localEnv : undefined);
      else if (layout === 'shared') verifySharedBinding(ws, plugin);
      else if (wasm) verifyWasm(ws, plugin, localEnv);
      else if (governance) verifyGovernance(ws, plugin);
      else if (modeling) verifyModeling(ws, plugin, layout);
      else if (layout === 'registry') verifyRegistry(ws, plugin, localEnv);
      else verifyNative(ws, plugin, home, localEnv);
    }
    return;
  }
  quickStart(root, run, specifier);
  assert.deepEqual(snapshot(root), before);

  const options = {
    workspaceManifests: ['Cargo.toml'],
    members: { [manifests[2]]: { projectName: 'semantic' } },
  };
  writeFileSync(
    join(root, 'nx.json'),
    JSON.stringify({ plugins: [{ plugin, options }] })
  );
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
  if (process.env.RUST_PACKAGE_CHECK === 'governance') {
    // Exercise the reference host alongside JS and an explicit staging owner.
    writeFileSync(
      config,
      JSON.stringify({ plugins: [{ plugin, options }, '@nx/js/typescript'] })
    );
    const stage = 'node -e "console.log(123)"';
    writeFileSync(
      join(root, core, 'project.json'),
      JSON.stringify({
        name: 'rust-modeling-core',
        targets: {
          'cargo-build': { command: stage },
          'js-check': { command: 'node --version' },
        },
      })
    );
    const { targets } = cli('project', 'rust-modeling-core');
    assert.equal(targets['cargo-build'].options.command, stage);
    assert.equal(targets['js-check'].options.command, 'node --version');
    run(process.execPath, [bin, 'graph', '--file=graph.json']);
    const { graph } = JSON.parse(
      readFileSync(join(root, 'graph.json'), 'utf8')
    );
    assert(
      graph.dependencies.semantic.some(
        (edge) => edge.target === 'rust-modeling-core'
      )
    );
    run(process.execPath, [
      bin,
      'run-many',
      '-p',
      'rust-modeling-core',
      '-t',
      'js-check',
      'cargo-check',
      'cargo-build',
    ]);
    console.log(
      'Verified JS coexistence, Cargo edge, inferred check and explicit build override'
    );
  }
  if (!full) {
    console.log(`Smoke passed for Nx/devkit ${nx} and Yarn ${yarn}`);
    return;
  }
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
  console.log('Disposable consumer root', temp);
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  process.env.CARGO_HTTP_PROXY = 'http://127.0.0.1:' + proxy.address().port;
  process.env.CARGO_HTTP_TIMEOUT = '2';
  process.env.CARGO_NET_RETRY = '0';
  const mode = process.env.RUST_PACKAGE_CHECK ?? 'full';
  assert(
    ['smoke', 'peers', 'full', 'governance'].includes(mode),
    'Invalid Rust package check'
  );
  const archive = checkPackage();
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
    [process.env.RUSTC || 'rustc', '-vV'],
    ...(wasm
      ? [[process.env.WASM_BINDGEN || 'wasm-bindgen', '--version']]
      : []),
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
      basename(tool),
      args.join(' '),
      tool === 'ld' ? JSON.parse(info).version : info.split('\n')[0]
    );
  }
  const full = mode === 'full' && !bindings;
  if (full) nativeCheck();
  if (bindings) {
    verify(archive, governance ? '24.1.1' : '24.1.0', '4.19.0', false);
  } else if (mode === 'governance') {
    verify(archive, '24.1.1', '4.19.0', false);
  } else {
    verify(archive, '24.1.1', '4.18.1', full);
    if (mode !== 'smoke') verify(archive, '24.1.0', '4.19.0', full);
  }
  // Let any queued connections reach the listener after the synchronous hooks.
  await setImmediate();
  await setImmediate();
  assert.equal(connections, 0, 'Unexpected Cargo proxy connections');
} finally {
  proxy.close();
  rmSync(temp, { recursive: true, force: true });
  assert(!existsSync(temp));
}
