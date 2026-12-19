import assert from 'node:assert/strict';
import { readFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const base = 'rust-modeling-core';
const model = 'rust-modeling-metamodel';

export function verifySplitTasks(ws, registration, core, meta) {
  const { write, graph, tasks, nx, check } = ws;
  const options = {
    ...registration.options,
    targetNames: { build: 'compile', lint: false },
    members: {
      [core + '/Cargo.toml']: {
        projectName: 'foundation',
        targetNames: { build: 'dev', buildRelease: 'optimized' },
      },
      [meta + '/Cargo.toml']: { targetNames: { lint: 'clippy' } },
    },
  };
  write('nx.json', {
    plugins: [{ ...registration, options }],
    targetDefaults: {
      'cargo-test': {
        options: {
          features: ['renamed'],
          noDefaultFeatures: true,
          target: 'aarch64-apple-darwin',
        },
      },
    },
  });
  const targets = graph().nodes[model].data.targets;
  assert.equal(targets.compile.executor, registration.plugin + ':cargo');
  assert.equal(targets['cargo-build'], undefined);
  assert.equal(targets['cargo-lint'], undefined);
  assert.equal(targets.clippy.cache, false);
  assert.deepEqual(targets['cargo-test'].options.features, ['renamed']);
  assert.deepEqual(
    tasks(model, 'compile', 'cargo-build-release', 'cargo-test'),
    {
      [model + ':compile']: ['foundation:dev'],
      [model + ':cargo-build-release']: ['foundation:optimized'],
      [model + ':cargo-test']: ['foundation:dev'],
      'foundation:dev': [],
      'foundation:optimized': [],
    }
  );
  const output = check(
    ['run', model + ':cargo-test', '--output-style=static'],
    0
  );
  assert.match(output, /1 passed/);
  nx(
    'run-many',
    '-p',
    model,
    '-t',
    'compile',
    'cargo-build-release',
    'cargo-check',
    'clippy',
    '--parallel=2'
  );
  options.members[core + '/Cargo.toml'].targetNames.build = false;
  write('nx.json', { plugins: [{ ...registration, options }] });
  assert.match(
    check(['show', 'projects', '--verbose'], 1),
    /requires foundation:compile.*Enable build/
  );

  write('nx.json', { plugins: [registration] });
  assert.deepEqual(
    tasks(model, 'cargo-build', 'cargo-build-release', 'cargo-test'),
    {
      [model + ':cargo-build']: [base + ':cargo-build'],
      [model + ':cargo-build-release']: [base + ':cargo-build-release'],
      [model + ':cargo-test']: [base + ':cargo-build'],
      [base + ':cargo-build']: [],
      [base + ':cargo-build-release']: [],
    }
  );
  // A formatting check must report the mismatch and leave the source untouched.
  const path = meta + '/src/lib.rs';
  const original = readFileSync(join(ws.root, path), 'utf8');
  assert.match(
    check(['run', model + ':cargo-format', '--output-style=static'], 1),
    /Diff in/
  );
  assert.equal(readFileSync(join(ws.root, path), 'utf8'), original);
  write(path, 'pub fn value() -> u32 {\n    42\n}\n');
  nx('run', model + ':cargo-format');
  write(path, original);
  console.log(
    'Verified inferred profiles, renames, opt-outs, features and read-only formatting'
  );
  checkProviders(ws, registration, core);
  explicitProbe(ws, registration, core, meta);
}

function checkProviders({ write, check, graph }, registration, core) {
  const other = './targets.cjs';
  write(
    other,
    `exports.name = 'other-targets';
    exports.createNodes = ['**/Cargo.toml', files => files.map(file =>
      [file, { projects: { [require('node:path').dirname(file)]: {
        targets: { 'cargo-lint': {command: 'node --version'} }
      } } }]
    )];`
  );
  const competing = { plugin: other, include: [core + '/Cargo.toml'] };
  for (const plugins of [
    [competing, registration],
    [registration, competing],
  ]) {
    write('nx.json', { plugins });
    const error = check(['show', 'projects', '--verbose'], 1);
    for (const pattern of [
      /rust-modeling-core/,
      /cargo-lint/,
      /nx-rust/,
      /targets.cjs/,
      /filter/,
    ])
      assert.match(error, pattern);
  }
  write('nx.json', {
    plugins: [
      {
        ...registration,
        options: { ...registration.options, targetNames: { lint: false } },
      },
      competing,
    ],
  });
  assert.equal(
    graph().nodes[base].data.targets['cargo-lint'].options.command,
    'node --version'
  );
}

function explicitProbe(
  { root, write, graph, tasks, nx },
  registration,
  core,
  meta
) {
  const command = 'sh tools/cargo/native.sh build modeling-metamodel dev';
  const inputs = [
    'cargoSources',
    '^cargoSources',
    { runtime: 'sh tools/cargo/native.sh fingerprint' },
  ];
  const outputs = ['{projectRoot}/dist/native/dev'];
  const config = {
    namedInputs: {
      cargoSources: [
        '{projectRoot}/**/*',
        '!{projectRoot}/dist/**/*',
        '{workspaceRoot}/Cargo.toml',
        '{workspaceRoot}/Cargo.lock',
        '{workspaceRoot}/rust-toolchain.toml',
        '{workspaceRoot}/.cargo/config.toml',
        '{workspaceRoot}/tools/cargo/**/*',
        '{workspaceRoot}/nx.json',
      ],
    },
    targetDefaults: {
      'cargo-build': {
        cache: true,
        inputs,
        outputs,
        dependsOn: ['^cargo-build'],
      },
    },
  };
  write(core + '/project.json', {
    name: base,
    targets: {
      'cargo-build': {
        command: 'sh tools/cargo/native.sh build modeling-core dev',
      },
    },
  });
  write(meta + '/project.json', {
    name: model,
    tags: ['type:metamodel'],
    implicitDependencies: [base],
    targets: {
      'cargo-build': { command },
      'cargo-check': {
        executor: 'nx:run-commands',
        options: { command: 'node --version', cwd: '.', forwardAllArgs: false },
        inputs: ['{projectRoot}/Cargo.toml'],
        outputs: [],
        cache: false,
        dependsOn: ['cargo-build'],
      },
    },
  });
  write(
    meta + '/examples/binding_probe.rs',
    'fn main() { println!("{}", env!("CARGO_PKG_NAME")); }\n'
  );
  write(
    'tools/cargo/native.sh',
    `set -eu
if [ "$1" = fingerprint ]; then rustc -vV; exit 0; fi
out="crates/$2/dist/native/$3"
mkdir -p "$out"
cargo build --frozen -p "$2" --profile "$3" --target-dir "tmp/$2" --lib
if [ "$2" = modeling-metamodel ]; then
  cargo build --frozen -p "$2" --profile "$3" --target-dir "tmp/$2" --example binding_probe
  cp "tmp/$2/debug/examples/binding_probe" "$out/"
fi
cp "tmp/$2/debug/lib$(echo "$2" | tr - _).rlib" "$out/"
`
  );
  write('fixtures/reference/project.json', {
    name: 'node-binding-reference',
    implicitDependencies: [model],
    targets: {
      'binding-check': {
        command: 'node fixtures/reference/check.cjs',
        cache: false,
        dependsOn: [{ projects: [model], target: 'cargo-build' }],
      },
    },
  });
  write(
    'fixtures/reference/check.cjs',
    `const actual = require('node:child_process').execFileSync('./${meta}/dist/native/dev/binding_probe', {encoding:'utf8'}).trim();
require('node:assert/strict').equal(actual,'modeling-metamodel');
require('node:fs').appendFileSync('checks.log',actual+'\\n');`
  );
  write('nx.json', config);
  const explicit = graph().nodes[model].data;
  write('nx.json', { ...config, plugins: [registration] });
  const data = graph().nodes[model].data;
  for (const [target, definition] of Object.entries(explicit.targets))
    assert.deepEqual(data.targets[target], definition, target);
  assert.equal(
    data.targets['cargo-test'].executor,
    registration.plugin + ':cargo'
  );
  assert.deepEqual(data.tags, ['type:metamodel']);
  assert.deepEqual(data.implicitDependencies, [base]);
  const build = data.targets['cargo-build'];
  assert.equal(build.executor, 'nx:run-commands');
  assert.equal(build.options.command, command);
  assert.equal(build.options.commands, undefined);
  assert.equal(build.cache, true);
  assert.deepEqual(build.inputs, inputs);
  assert.deepEqual(build.outputs, outputs);
  assert.deepEqual(tasks('node-binding-reference', 'binding-check'), {
    'node-binding-reference:binding-check': [model + ':cargo-build'],
    [model + ':cargo-build']: [base + ':cargo-build'],
    [base + ':cargo-build']: [],
  });
  for (let i = 0; i < 2; i++) nx('run', 'node-binding-reference:binding-check');
  assert.equal(
    readFileSync(join(root, 'checks.log'), 'utf8'),
    'modeling-metamodel\n'.repeat(2)
  );
  console.log('Preserved explicit native build and ran its staged probe twice');
  for (const file of [
    core + '/project.json',
    meta + '/project.json',
    'fixtures/reference/project.json',
  ])
    unlinkSync(join(root, file));
}

export function verifyNestedTasks(ws, paths, capabilities) {
  const { write, read, tasks, nx, root } = ws;
  const [core, meta] = capabilities;
  const expected = {};
  const run = (name) => ({
    command: 'node mark.cjs ' + name,
    cache: true,
    inputs: ['{projectRoot}/**/*'],
    outputs: [],
  });
  write(
    'mark.cjs',
    "require('node:fs').appendFileSync('runs.log',process.argv[2]+'\\n')"
  );
  for (const id of capabilities) {
    const node = id + '-napi';
    const file = 'packages/' + id + '/project.json';
    const project = read(file);
    write(paths[node] + '/project.json', {
      name: node,
      targets: { 'node-build': run(node) },
    });
    const build = [{ projects: [node], target: 'node-build' }];
    if (id === meta) build.push({ projects: [core], target: 'build' });
    Object.assign(project.targets, {
      build: { ...run(id), dependsOn: build },
      'wasm-build': run(id + '-wasm'),
      'binding-candidate': {
        ...run(id + '-candidate'),
        dependsOn: ['build', 'wasm-build'],
      },
      'binding-install-check': {
        ...run('install'),
        cache: false,
        dependsOn: [{ projects: capabilities, target: 'binding-candidate' }],
      },
    });
    write(file, project);
    expected[node + ':node-build'] = [];
    expected[id + ':build'] = [
      node + ':node-build',
      ...(id === meta ? [core + ':build'] : []),
    ].sort();
    expected[id + ':wasm-build'] = [];
    expected[id + ':binding-candidate'] = [
      id + ':build',
      id + ':wasm-build',
    ].sort();
  }
  expected[meta + ':binding-install-check'] = capabilities.map(
    (id) => id + ':binding-candidate'
  );
  assert.deepEqual(tasks(meta, 'binding-install-check'), expected);
  // A change in one native adapter must not rerun its independent sibling.
  const runNodes = () =>
    nx('run-many', '-p', core + '-napi', meta + '-napi', '-t', 'node-build');
  runNodes();
  const runs = () =>
    readFileSync(join(root, 'runs.log'), 'utf8').trim().split('\n').sort();
  assert.deepEqual(runs(), [core + '-napi', meta + '-napi']);
  write(paths[meta + '-napi'] + '/src/lib.rs', 'pub fn changed() {}\n');
  runNodes();
  assert.deepEqual(runs(), [core + '-napi', meta + '-napi', meta + '-napi']);
  console.log(
    'Verified nested task order and reuse of the unchanged Node sibling'
  );
}
