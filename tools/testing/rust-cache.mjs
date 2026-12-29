import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  readFileSync,
  rmSync,
  readdirSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { join } from 'node:path';

const core = 'packages/model/native';
const binding = 'packages/model/adapters/node';
const sibling = 'packages/model/adapters/other';
const crates = { core, binding, sibling };
const triple = 'aarch64-apple-darwin';
const dev = 'cargo-build';
const release = 'cargo-build-release';
const profiles = [dev, release];
const output = (path, profile) =>
  path + '/dist/nx-rust/' + triple + '/' + profile + '/default/';
const binary = output(binding, 'dev') + 'probe';

function fixture({ write, cargo }, plugin) {
  const members = {};
  write('package.json', { name: 'cache-consumer', private: true });
  write(
    '.gitignore',
    'node_modules/\n.nx/\ntarget/\ndist/\ntrace.json\nignored.rs\n'
  );
  write(
    'Cargo.toml',
    `[workspace]
members = ${JSON.stringify(Object.values(crates))}
resolver = "3"
[profile.dev]
debug = 0
incremental = false
`
  );
  for (const [name, dir] of Object.entries(crates)) {
    members[dir + '/Cargo.toml'] = { projectName: name, cacheBuilds: {} };
    write(
      dir + '/Cargo.toml',
      `[package]
name = "model-${name}"
version = "0.0.1"
edition = "2024"
` +
        (dir === binding
          ? `[dependencies]
alias = { package = "model-core", path = "../../native" }
[features]
extra = []
[[bin]]
name = "probe"
path = "src/main.rs"
`
          : '')
    );
    write(
      dir + '/src/lib.rs',
      dir === binding
        ? 'pub fn value() -> u32 { alias::value() + cfg!(feature="extra") as u32 }\n'
        : 'pub fn value() -> u32 { 42 }\n'
    );
  }
  write(
    binding + '/src/main.rs',
    'fn main() { println!("{}", model_binding::value()); }\n'
  );
  write('packages/model/project.json', {
    name: 'parent',
    implicitDependencies: ['binding'],
    targets: {
      'parent-only': {
        command: 'node --version',
        cache: true,
        inputs: ['{projectRoot}/**/*'],
        outputs: [],
      },
      consume: {
        command: 'node consume.cjs',
        cache: false,
        dependsOn: [{ projects: ['binding'], target: dev }],
      },
    },
  });
  write('packages/model/index.js', '// parent');
  write(
    'consume.cjs',
    `const actual = require('node:child_process').execFileSync('./${binary}', {encoding:'utf8'}).trim();
require('node:assert/strict').equal(actual,process.env.EXPECTED || '42');`
  );
  write('nx.json', { plugins: [{ plugin, options: { members } }] });
  cargo('generate-lockfile', '--offline');
}

export function verifyCache(ws, env, plugin) {
  const { root, write, read, check } = ws;
  fixture(ws, plugin);
  const bytes = (file) => readFileSync(join(root, file));
  const digest = (file) =>
    createHash('sha256').update(bytes(file)).digest('hex');
  const files = ['dev', 'release'].flatMap((p) => [
    output(core, p) + 'libmodel_core.rlib',
    output(binding, p) + 'libmodel_binding.rlib',
    output(binding, p) + 'probe',
    output(sibling, p) + 'libmodel_sibling.rlib',
  ]);
  const digests = () => files.map(digest);
  const all = Object.keys(crates);
  function run(label, fresh, actions = [dev], parent = false) {
    const targets = [
      ...actions,
      'parent-only',
      ...(actions.includes(dev) ? ['consume'] : []),
    ];
    check(
      ['run-many', '-t', ...targets, '--parallel=6', '--output-style=static'],
      0
    );
    const trace = read('trace.json').filter((e) => e.ph === 'X');
    const expected = Object.fromEntries(
      actions.flatMap((a) =>
        all.map((id) => [id + ':' + a, fresh.includes(id)])
      )
    );
    expected['parent:parent-only'] = parent;
    if (targets.includes('consume')) expected['parent:consume'] = true;
    assert.deepEqual(
      trace.map((e) => e.name).sort(),
      Object.keys(expected).sort(),
      label
    );
    for (const event of trace) {
      const status = event.args.status;
      if (expected[event.name])
        assert.equal(status, 'success', label + ' ' + event.name);
      else
        assert.match(
          status,
          /^local-cache(?:-kept-existing)?$/,
          label + ' ' + event.name
        );
    }
    console.log(
      'Verified',
      label,
      trace
        .map((e) => e.name + '=' + e.args.status)
        .sort()
        .join(' ')
    );
    return trace;
  }

  const cold = run('cold', all, profiles, true);
  const builds = cold.filter((e) => e.name.includes(':cargo-build'));
  assert(
    builds.some((a) =>
      builds.some(
        (b) =>
          a.tid !== b.tid &&
          a.args.target.target !== b.args.target.target &&
          a.args.target.project !== b.args.target.project &&
          a.ts < b.ts + b.dur &&
          b.ts < a.ts + a.dur
      )
    )
  );
  const original = digests();
  for (const dir of Object.values(crates)) {
    const staged = readdirSync(join(root, dir, 'dist'), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((f) => !f.isDirectory())
      .map((f) => join(f.parentPath, f.name));
    assert.deepEqual(
      staged.sort(),
      files
        .filter((f) => f.startsWith(dir + '/'))
        .map((f) => join(root, f))
        .sort()
    );
  }
  assert.notEqual(digest(binary), digest(output(binding, 'release') + 'probe'));
  run('warm', [], profiles);
  for (const dir of Object.values(crates))
    rmSync(join(root, dir, 'dist'), { recursive: true });
  run('clean restore', [], profiles);
  assert.deepEqual(digests(), original);
  assert(!existsSync(join(root, 'target')));
  write(binary, 'stale');
  run('stale output', []);
  assert.deepEqual(digests(), original);
  check(
    [
      'run-many',
      '-t',
      ...profiles,
      '--parallel=6',
      '--skipNxCache',
      '--output-style=static',
    ],
    0
  );
  assert.deepEqual(digests(), original, 'fresh rebuild');

  function change(file, update, misses) {
    const before = bytes(file).toString();
    write(file, update(before));
    run(file, misses);
    write(file, before);
  }
  write('packages/model/index.js', '// parent changed');
  run('parent edit', [], [dev], true);
  change(binding + '/src/lib.rs', (s) => s + '// changed\n', ['binding']);
  change(binding + '/Cargo.toml', (s) => s + '# changed\n', ['binding']);
  change(sibling + '/src/lib.rs', (s) => s + '// changed\n', ['sibling']);
  write(binding + '/src/ignored.rs', '// ignored Rust input');
  run('ignored source', ['binding']);
  unlinkSync(join(root, binding, 'src/ignored.rs'));
  env.EXPECTED = '43';
  change(core + '/src/lib.rs', (s) => s.replace('42', '43'), [
    'core',
    'binding',
  ]);
  delete env.EXPECTED;
  run('original probe', []);
  change('Cargo.toml', (s) => s + 'opt-level = 1\n', all);
  change('Cargo.lock', (s) => s + '# changed\n', all);
  // Change the toolchain file without requiring a second rustup installation.
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], {
    cwd: root,
    env,
    encoding: 'utf8',
  }).trim();
  for (const [file, contents] of [
    ['rust-toolchain.toml', `[toolchain]\npath = ${JSON.stringify(sysroot)}\n`],
    ['.cargo/config.toml', '[net]\noffline = true\n'],
  ]) {
    write(file, contents);
    run(file, all);
    unlinkSync(join(root, file));
  }
  env.MACOSX_DEPLOYMENT_TARGET = '14.0';
  run('deployment target', all);
  delete env.MACOSX_DEPLOYMENT_TARGET;
  env.RUSTC_WRAPPER = '/usr/bin/env';
  assert.match(
    check(['run', 'binding:' + dev, '--output-style=static', '--verbose'], 1),
    /RUSTC_WRAPPER/
  );
  delete env.RUSTC_WRAPPER;
  run('unwrapped', []);
  const project = read('packages/model/project.json');
  project.targets.conflict = {
    command: 'node --version',
    outputs: ['{projectRoot}/adapters/node/dist/**/*'],
  };
  write('packages/model/project.json', project);
  assert.match(
    check(['show', 'projects', '--verbose'], 1),
    /binding:cargo-build.*overlaps parent:conflict/
  );
  delete project.targets.conflict;
  write('packages/model/project.json', project);
  unlinkSync(join(root, binary));
  symlinkSync(join(root, 'Cargo.toml'), join(root, binary));
  assert.match(check(['show', 'projects', '--verbose'], 1), /symlink/);
  unlinkSync(join(root, binary));
  run('missing binary', []);

  const replace = (file, from, to) =>
    write(file, bytes(file).toString().replaceAll(from, to));
  replace(binding + '/Cargo.toml', 'alias =', 'renamed =');
  replace(binding + '/src/lib.rs', 'alias::', 'renamed::');
  run('dependency alias', ['binding']);
  for (const dir of [core, binding])
    replace(dir + '/Cargo.toml', 'model-core', 'anarchitects-model-core');
  ws.cargo('generate-lockfile', '--offline');
  run('branded Cargo identity', all);
  assert(
    existsSync(
      join(root, output(core, 'dev'), 'libanarchitects_model_core.rlib')
    )
  );
  replace(core + '/Cargo.toml', '0.0.1', '0.0.2');
  ws.cargo('generate-lockfile', '--offline');
  run('dependency version', all);
  const config = read('nx.json');
  const member = config.plugins[0].options.members[binding + '/Cargo.toml'];
  member.cacheBuilds = {
    features: ['extra'],
    noDefaultFeatures: true,
    target: triple,
  };
  write('nx.json', config);
  const task = ws.graph().nodes.binding.data.targets[dev];
  const probe = task.outputs
    .find((f) => f.endsWith('/probe'))
    .replace('{projectRoot}', binding);
  assert.notEqual(probe, binary);
  replace('consume.cjs', binary, probe);
  env.EXPECTED = '43';
  // Changing plugin registration in nx.json invalidates the workspace.
  run('feature selection', all, [dev], true);
  run('feature replay', []);
  assert.notEqual(digest(probe), digest(binary));
  assert.match(
    check(
      [
        'run',
        'binding:' + dev,
        '--output-style=static',
        '--',
        '--target=wasm32-unknown-unknown',
      ],
      1
    ),
    /aarch64-apple-darwin/
  );
  assert.match(
    check(
      [
        'run',
        'binding:' + dev,
        '--output-style=static',
        '--',
        '--features=other',
      ],
      1
    ),
    /fixed build options/
  );
}

// Exercise the same path dependency with explicit artifact mappings. Keep
// the application fresh so a successful Nx replay has to be runnable.
export function verifyStagedCache(ws, env, plugin) {
  const { root, read, write, check, affected } = ws;
  fixture(ws, plugin);
  const config = read('nx.json');
  const members = config.plugins[0].options.members;
  const dir = (profile) => binding + '/dist/native/' + profile;
  const shared = 'shared/value.txt';
  const lib = { name: 'model_binding', kind: 'rlib' };
  const selection = {
    dev: {
      outputPath: dir('dev'),
      localCache: { sharedInputs: [shared] },
      artifacts: [lib, { kind: 'example', name: 'probe' }],
    },
    release: {
      outputPath: dir('release'),
      localCache: {},
      artifacts: [lib, { kind: 'bin', name: 'probe' }],
    },
  };
  members[binding + '/Cargo.toml'] = {
    projectName: 'binding',
    stageBuilds: selection,
  };
  members[core + '/Cargo.toml'] = { projectName: 'core' };
  write('nx.json', config);
  write('.cargo/config.toml', '[build]\nincremental = false\n');
  write(shared, 'baseline');
  write(
    binding + '/examples/probe.rs',
    'fn main(){println!("example {}", model_binding::value());}'
  );
  const parent = read('packages/model/project.json');
  parent.targets.consume.dependsOn.push({
    projects: ['binding'],
    target: release,
  });
  write('packages/model/project.json', parent);
  write(
    'consume.cjs',
    `
const run = file => require('node:child_process').execFileSync('./'+file, {encoding:'utf8'}).trim();
const assert = require('node:assert/strict');
assert.equal(run('${dir(
      'dev'
    )}/probe'), 'example '+(process.env.EXPECTED || '42'));
assert.equal(run('${dir('release')}/probe'), '42');
require('node:fs').writeFileSync('consumed','ok');
`
  );
  const args = [
    'run',
    'parent:consume',
    '--parallel=4',
    '--output-style=static',
  ];
  const snapshot = () =>
    ['dev', 'release'].flatMap((profile) =>
      ['libmodel_binding.rlib', 'probe'].map((name) =>
        createHash('sha256')
          .update(readFileSync(join(root, dir(profile), name)))
          .digest('hex')
      )
    );
  function run(label, hits, actions = profiles) {
    write('consumed', 'pending');
    check(args, 0);
    const trace = read('trace.json').filter((t) => t.ph === 'X');
    const status = (id) => trace.find((t) => t.name === id)?.args.status;
    for (const action of actions) {
      const target = 'binding:' + action;
      assert.match(
        status(target + '-compile'),
        hits.includes(action) ? /^local-cache/ : /^success$/,
        label + ' ' + action
      );
      for (const task of [target + '-check', target, 'parent:consume'])
        assert.equal(status(task), 'success', task);
    }
    assert.equal(readFileSync(join(root, 'consumed'), 'utf8'), 'ok');
    console.log('staged', label, 'hits', hits);
    return snapshot();
  }
  affected(core + '/src/lib.rs', ['binding', 'core', 'parent']);
  affected(shared, ['binding', 'parent']);
  const cold = run('cold', []);
  assert.deepEqual(run('warm', profiles), cold);
  rmSync(join(root, binding, 'dist/native'), { recursive: true });
  assert.deepEqual(run('restored', profiles), cold);

  write(dir('dev') + '-compiled/probe', 'corrupt');
  assert.match(
    check(
      [
        'run-many',
        '-p',
        'binding',
        '-t',
        dev,
        '--excludeTaskDependencies',
        '--output-style=static',
      ],
      1
    ),
    /stageBuilds digest mismatch/
  );
  assert(!existsSync(join(root, dir('dev'))));
  write(shared, 'changed');
  run('shared input', [release]);
  selection.dev.features = ['extra'];
  env.EXPECTED = '43';
  write('nx.json', config);
  // Nx can also invalidate the sibling profile when project metadata changes.
  run('features', [], [dev]);
  delete env.EXPECTED;
  delete selection.dev.features;
  write('nx.json', config);
  run('restore selection', [release, dev]);
  write(core + '/ignored.rs', '// still part of the dependency');
  run('ignored dependency input', []);
  write(
    'Cargo.lock',
    readFileSync(join(root, 'Cargo.lock'), 'utf8') + '\n# updated\n'
  );
  run('lock', []);
  const deployment = env.MACOSX_DEPLOYMENT_TARGET;
  env.MACOSX_DEPLOYMENT_TARGET = deployment === '14.0' ? '13.0' : '14.0';
  run('compiler environment', []);
  if (deployment) env.MACOSX_DEPLOYMENT_TARGET = deployment;
  else delete env.MACOSX_DEPLOYMENT_TARGET;
  write('consumed', 'pending');
  write(binding + '/build.rs', 'fn main(){}');
  assert.match(
    check(args, 1),
    /localCache does not support local build scripts/
  );
  unlinkSync(join(root, binding, 'build.rs'));
  write(
    binding + '/examples/probe.rs',
    'compile_error!("cached failure control");'
  );
  assert.match(check(args, 1), /cached failure control/);
  assert(!existsSync(join(root, dir('dev'))));
  assert.equal(readFileSync(join(root, 'consumed'), 'utf8'), 'pending');
}
