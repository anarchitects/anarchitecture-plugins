import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

// Community #810. Read the committed tree, never the developer's worktree.
const revision = '9285dc5d9a8e96aa9554b7a58e82225b6163e37b';
const core = 'governance-core';
const rust = core + '-rust';
const binding = core + '-napi';
const pkg = 'packages/governance/core';
const crate = pkg + '/rust';
const napi = pkg + '/bindings/napi';
const native = napi + '/dist/native';
const addon = native + '/governance-core.node';
const library = crate + '/dist/native/libanarchitects_governance_core.rlib';
const outputs = 'dist/governance-core-candidate';
const pack = core + ':pack-native-candidate';
const release = '.release/governance-809';
const previous = release + '/inputs/published-0.4.4.tgz';
const published = release + '/anarchitects-governance-core-0.4.5.tgz';

function extract({ root, read, write }) {
  const source =
    process.env.NX_RUST_COMMUNITY_REPO ||
    resolve(import.meta.dirname, '../../../anarchitecture-community');
  const archive = execFileSync(
    'git',
    [
      '--no-replace-objects',
      '-C',
      source,
      'archive',
      revision,
      'LICENSE',
      'NOTICE',
      'Cargo.toml',
      'Cargo.lock',
      'rust-toolchain.toml',
      'nx.json',
      'tsconfig.base.json',
      pkg,
      'tools/governance-cargo',
      published,
      previous,
      release + '/versions.json',
    ],
    { maxBuffer: 32 * 1024 * 1024 }
  );
  execFileSync('tar', ['-xf', '-'], { cwd: root, input: archive });
  const digest = (file, algorithm, encoding) =>
    createHash(algorithm)
      .update(readFileSync(join(root, file)))
      .digest(encoding);
  assert.equal(
    digest(published, 'sha256', 'hex'),
    '336c145c007f7b6f1dd274f3f749ee6a750c94818d686a789dadc8d551a8dd0d'
  );
  assert.equal(
    'sha512-' + digest(previous, 'sha512', 'base64'),
    read(release + '/versions.json').rollback.integrity
  );
  console.log('Community reference', revision);
  for (const file of ['assemble.mjs', 'install.mjs', 'probe.mjs'])
    copyFileSync(
      join(import.meta.dirname, 'rust-governance', file),
      join(root, file)
    );
  write('.gitignore', 'node_modules/\n.nx/\ndist/\ntarget/\n');
  write('package.json', { ...read('package.json'), workspaces: [pkg] });
  const config = read('nx.json');
  write('nx.json', {
    plugins: config.plugins.filter(({ plugin }) =>
      ['@nx/js/typescript', '@nx/vite/plugin'].includes(plugin)
    ),
    namedInputs: { governanceCargo: config.namedInputs.governanceCargo },
  });
  write('app/project.json', {
    name: 'app',
    implicitDependencies: [core],
    targets: {
      smoke: {
        command: 'node install.mjs',
        cache: false,
        dependsOn: [{ projects: [core], target: 'assemble' }],
      },
    },
  });
  const owner = read(pkg + '/package.json');
  owner.nx.targets.assemble = {
    command: 'node assemble.mjs',
    cache: false,
    dependsOn: ['pack-native-candidate'],
    outputs: ['{workspaceRoot}/dist/portable'],
  };
  write(pkg + '/package.json', owner);
}

function registration(plugin) {
  return {
    plugin,
    options: {
      workspaceManifests: ['Cargo.toml'],
      members: {
        // The existing release producer materializes the rlib for this external
        // dependency graph. Ordinary inferred Cargo builds discard their outputs.
        [crate + '/Cargo.toml']: {
          projectName: rust,
          targetNames: { build: false, buildRelease: 'cargo-build' },
        },
        [napi + '/Cargo.toml']: {
          projectName: binding,
          targetNames: { build: false },
          nodeApi: {
            packageJson: pkg + '/package.json',
            tasks: { build: 'cargo-build', test: false },
            native: {
              profile: 'release',
              noDefaultFeatures: true,
              outputPath: native,
              addon: 'governance-core.node',
            },
          },
        },
      },
    },
  };
}

export function verifyGovernance(ws, plugin) {
  const { root, graph, localGraph, read, write, check, affected } = ws;
  extract(ws);
  const bytes = (file) => readFileSync(join(root, file));
  const lock = bytes('Cargo.lock');
  const config = read('nx.json');
  const owner = read(pkg + '/package.json');
  const producer = bytes(napi + '/project.json').toString();
  const chain = [
    rust + ':cargo-build',
    binding + ':cargo-build',
    pack,
    core + ':assemble',
    'app:smoke',
  ];
  const stages = [library, addon, outputs, 'dist/portable'];
  function run(label, restore = false) {
    const tasks = restore ? chain.slice(0, 2) : chain;
    for (const file of stages)
      rmSync(join(root, file), { recursive: true, force: true });
    const output = check(
      ['run', tasks.at(-1), '--parallel=2', '--output-style=static'],
      0
    );
    const trace = read('trace.json').filter((event) => event.ph === 'X');
    const event = (id) => {
      const task = trace.find((item) => item.name === id);
      assert(task, 'Missing task ' + id);
      return task;
    };
    for (let i = 1; i < tasks.length; i++) {
      const before = event(tasks[i - 1]);
      assert(before.ts + before.dur <= event(tasks[i]).ts, tasks[i]);
    }
    if (!restore) {
      const build = event(core + ':build');
      assert(build.ts + build.dur <= event(pack).ts);
      for (const id of tasks.slice(2))
        assert.equal(event(id).args.status, 'success');
    }
    assert(bytes(library).length && bytes(addon).length);
    assert.deepEqual(bytes('Cargo.lock'), lock);
    console.log(
      label,
      tasks.map((id) => id + '=' + event(id).args.status).join(' ')
    );
    console.log(
      output
        .split('\n')
        .filter((line) => line.includes('Installed Core'))
        .join('\n')
    );
    return event;
  }
  const baseline = graph();
  const project = (g, name) => g.nodes[name].data;
  const target = (g, name) => project(g, name).targets['cargo-build'];
  const edges = localGraph(baseline);
  assert.deepEqual(edges[rust], []);
  assert.deepEqual(edges[binding], [rust]);
  assert.deepEqual(edges[core], [binding]);
  assert.deepEqual(edges.app, [core]);
  for (const name of [rust, binding]) {
    assert.equal(target(baseline, name).cache, true);
    assert.deepEqual(target(baseline, name).outputs, [
      '{projectRoot}/dist/native',
    ]);
  }
  const checkChanges = () => {
    affected(crate + '/src/lib.rs', [rust, binding, core, 'app']);
    affected(napi + '/build.rs', [binding, core, 'app']);
    affected(pkg + '/src/index.ts', [core, 'app']);
  };
  checkChanges();
  run('explicit');
  const digest = (file) =>
    createHash('sha256').update(bytes(file)).digest('hex');
  const digests = () => [library, addon].map(digest);
  const expected = digests();
  const integration = registration(plugin);
  write('nx.json', { ...config, plugins: [integration, ...config.plugins] });
  write(napi + '/project.json', {
    name: binding,
    projectType: JSON.parse(producer).projectType,
  });
  const inferredOwner = structuredClone(owner);
  delete inferredOwner.nx.implicitDependencies;
  write(pkg + '/package.json', inferredOwner);
  const actual = graph();
  assert.deepEqual(localGraph(actual), edges);
  assert.deepEqual(target(actual, rust), target(baseline, rust));
  for (const name of ['build', 'pack-native-candidate', 'test-native-binding'])
    assert.deepEqual(
      project(actual, core).targets[name],
      project(baseline, core).targets[name]
    );
  const build = target(actual, binding);
  assert.equal(build.executor, plugin + ':cargo');
  assert.equal(build.cache, false);
  assert.deepEqual(build.outputs, ['{workspaceRoot}/' + native]);
  assert.equal(build.options.noDefaultFeatures, true);
  const api = project(actual, binding).metadata.nxRust.nodeApi;
  assert.equal(api.semantic.packageName, 'anarchitects-governance-core');
  assert.equal(api.distribution.packageName, '@anarchitects/governance-core');
  checkChanges();
  const inferred = run('inferred');
  assert.equal(inferred(chain[1]).args.status, 'success');
  console.log('Inferred addon SHA-256', addon, digest(addon));
  const source = napi + '/src/lib.rs';
  const original = bytes(source);
  write(source, 'compile_error!("intentional Governance failure");');
  rmSync(join(root, 'dist/portable'), { recursive: true });
  assert.match(
    check(['run', 'app:smoke', '--output-style=static'], 1),
    /intentional Governance failure/
  );
  assert(!existsSync(join(root, addon)));
  assert(!existsSync(join(root, 'dist/portable')));
  write(source, original.toString());
  write('nx.json', config);
  write(pkg + '/package.json', owner);
  write(napi + '/project.json', producer);
  const rollback = graph();
  assert.deepEqual(localGraph(rollback), edges);
  assert.deepEqual(target(rollback, binding), target(baseline, binding));
  const replay = run('restored explicit', true);
  assert.deepEqual(digests(), expected);
  for (const id of chain.slice(0, 2))
    assert.match(replay(id).args.status, /^local-cache/);
  console.log(
    'Verified explicit restoration, inference, failure isolation and JS fallback'
  );
}
