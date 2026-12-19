import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

export function prepareNestedTasks(ws, paths, capabilities) {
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
  expected['studio:smoke'] = [meta + ':binding-install-check'];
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
  write(paths[meta + '-napi'] + '/src/lib.rs', '');
  console.log(
    'Verified nested task order and reuse of the unchanged Node sibling'
  );
  return () => {
    assert.deepEqual(tasks('studio', 'smoke'), expected);
    write('runs.log', '');
    nx('run', 'studio:smoke', '--skipNxCache');
  };
}
