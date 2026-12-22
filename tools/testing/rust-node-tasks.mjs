import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Real packed plugin, Cargo graph and Nx scheduler. Only the project-owned
// producers use marker files instead of compiling native and WASM binaries.
export function verifyNodeTasks(ws, registration, path, guide) {
  const { root, write, read, graph, tasks, nx, affected, check } = ws;
  const owner = 'packages/example';
  const binding = 'example-node';
  const dist = 'example-js';
  const nested = path.startsWith(owner + '/');
  const config = structuredClone(registration);
  const rust = config.plugins[0];
  const options = rust.options.members[path + '/Cargo.toml'].nodeApi;
  const examples = guide
    .split('## Schedule binding tasks')[1]
    .split('```json\n');
  options.tasks = JSON.parse(examples[1].split('\n```')[0]);
  const assembly = JSON.parse(examples[2].split('\n```')[0]);
  const js = {
    plugin: '@nx/js/typescript',
    include: ['packages/example/tsconfig.json'],
  };
  const needs = (project, target) => ({ projects: [project], target });
  const marker = (id) => ({
    command: 'node marker.cjs ' + id,
    cache: true,
    inputs: ['{projectRoot}/**/*', '^default', '{workspaceRoot}/marker.cjs'],
    outputs: ['{workspaceRoot}/dist/' + id],
  });
  const compile = {
    ...marker('addon'),
    dependsOn: [needs('semantic', 'cargo-build')],
  };
  write(path + '/project.json', {
    name: binding,
    targets: { 'compile-addon': compile },
  });
  write('sibling/project.json', {
    name: 'sibling',
    implicitDependencies: ['semantic'],
    targets: { produce: marker('sibling') },
  });
  write(
    'marker.cjs',
    `
    const fs = require('node:fs');
    const id = process.argv[2];
    fs.appendFileSync('executed.log', id + '\\n');
    fs.mkdirSync('dist/' + id, { recursive: true });
    const semantic = fs.readFileSync('packages/example/rust/src/lib.rs', 'utf8');
    const extra = id === 'addon' ? fs.readFileSync('${path}/src/lib.rs', 'utf8') : '';
    fs.writeFileSync('dist/' + id + '/input', semantic + extra);
  `
  );
  write(owner + '/tsconfig.json', {
    compilerOptions: { types: [], skipLibCheck: true },
    files: ['types.ts'],
  });
  write(owner + '/types.ts', 'export type RecordId = string;');
  if (nested) config.plugins.push(js);
  assembly.dependsOn.push(needs('sibling', 'produce'));
  if (nested) assembly.dependsOn.push('typecheck');
  write(owner + '/project.json', {
    name: dist,
    implicitDependencies: ['sibling'],
    targets: { assemble: assembly },
  });
  write(
    'assemble.cjs',
    `
    const fs = require('node:fs');
    const read = path => fs.readFileSync(path, 'utf8');
    fs.writeFileSync('dist/package.json', JSON.stringify({
      addon: read('dist/addon/input'), sibling: read('dist/sibling/input'),
      loader: read('packages/example/loader.js'),
      entry: JSON.parse(read('packages/example/package.json')).exports['.']
    }));
  `
  );
  write('app/project.json', {
    name: 'app',
    implicitDependencies: [dist],
    targets: {
      smoke: {
        command:
          "node -e \"require('node:fs').copyFileSync('dist/package.json','consumer.json')\"",
        dependsOn: [needs(dist, 'assemble')],
      },
    },
  });
  write('nx.json', config);
  const resolved = graph();
  const project = resolved.nodes[binding].data;
  const producer = project.targets['compile-addon'];
  assert.equal(producer.options.command, compile.command);
  for (const key of ['inputs', 'outputs', 'cache', 'dependsOn'])
    assert.deepEqual(producer[key], compile[key]);
  assert.equal(project.targets.assemble, undefined);
  assert.equal(!!resolved.nodes[dist].data.targets.typecheck, nested);
  assert.equal(
    resolved.dependencies[dist].filter((edge) => edge.target === binding)
      .length,
    1
  );
  const order = tasks('app', 'smoke');
  assert.deepEqual(order['app:smoke'], ['example-js:assemble']);
  assert.deepEqual(order['example-js:assemble'], [
    ...(nested ? ['example-js:typecheck'] : []),
    'example-node:node-prepare',
    'sibling:produce',
  ]);
  assert.deepEqual(order['example-node:node-prepare'], [
    'example-node:node-build',
  ]);
  assert.deepEqual(order['example-node:node-build'], [
    'example-node:compile-addon',
  ]);
  assert.deepEqual(order['example-node:compile-addon'], [
    'semantic:cargo-build',
  ]);
  const tests = tasks(binding, 'node-test');
  assert.deepEqual(tests['example-node:node-test'], [
    'example-node:cargo-test',
  ]);
  assert(tests['example-node:cargo-test'].includes('rust-shared:cargo-build'));

  if (nested) {
    write('nx.json', { plugins: [js, rust] });
    assert.deepEqual(tasks('app', 'smoke'), order);
    write('nx.json', config);
  }
  const run = () => {
    nx('run', 'app:smoke');
    return read('consumer.json');
  };
  const downstream = [dist, 'app'];
  const semantic = owner + '/rust/src/lib.rs';
  const file = path + '/src/lib.rs';
  const initial = run();
  write(semantic, 'pub fn changed() {}');
  affected(semantic, ['semantic', 'sibling', binding, ...downstream]);
  const changed = run();
  assert.notEqual(changed.addon, initial.addon);
  assert.notEqual(changed.sibling, initial.sibling);
  write('executed.log', '');
  write(file, 'pub fn binding_only() {}');
  affected(file, [binding, ...downstream]);
  const edited = run();
  assert.notEqual(edited.addon, changed.addon);
  assert.equal(edited.sibling, changed.sibling);
  assert.equal(readFileSync(join(root, 'executed.log'), 'utf8'), 'addon\n');
  affected('shared/src/lib.rs', ['rust-shared', binding, ...downstream]);
  write(owner + '/loader.js', 'module.exports = {};');
  affected(owner + '/loader.js', downstream);
  assert.equal(run().loader, 'module.exports = {};');
  const pkg = read(owner + '/package.json');
  pkg.exports['.'] = './next.js';
  write(owner + '/package.json', pkg);
  affected(owner + '/package.json', downstream);
  assert.equal(run().entry, './next.js');

  if (!nested) {
    write(
      'claim.cjs',
      `
      exports.createNodes = ['**/Cargo.toml', files => files.map(file =>
        [file, { projects: { 'bindings/node': {
          targets: { 'node-build': { command: 'node --version' } }
        } } }])];
    `
    );
    const other = { plugin: './claim.cjs', include: [path + '/Cargo.toml'] };
    for (const plugins of [
      [rust, other],
      [other, rust],
    ]) {
      write('nx.json', { plugins });
      const error = check(['show', 'projects', '--verbose'], 1);
      for (const claim of [
        'example-node',
        'node-build',
        rust.plugin,
        'claim.cjs',
        'filter',
      ])
        assert(error.includes(claim), error);
    }
    options.tasks.build = 'addon-build';
    options.tasks.test = false;
    write('nx.json', { plugins: [rust, other] });
    const { targets } = graph().nodes[binding].data;
    assert.equal(targets['node-build'].options.command, 'node --version');
    assert.equal(targets['node-test'], undefined);
    assert.deepEqual(targets['node-prepare'].dependsOn, ['addon-build']);
  }
  console.log(
    'Verified binding graph, task order, assembly and sibling reuse at',
    path
  );
}
