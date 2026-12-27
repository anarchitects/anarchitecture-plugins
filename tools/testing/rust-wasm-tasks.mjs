import assert from 'node:assert/strict';

// Inspect the real Nx scheduler without running a compiler or browser.
export function verifyWasmTasks(ws, config, path, guide) {
  const { write, graph, tasks, affected, check } = ws;
  const binding = 'example-browser';
  const dist = 'example-js';
  const owner = 'packages/example';
  const members = config.plugins[0].options.members;
  const { wasm } = members[path + '/Cargo.toml'];
  const examples = guide
    .split('## Schedule browser WASM tasks')[1]
    .split('```json\n');
  wasm.tasks = JSON.parse(examples[1].split('\n```')[0]);
  const producer = JSON.parse(examples[2].split('\n```')[0]);
  const needs = (project, target) => ({ projects: [project], target });
  const assets = { dependentTasksOutputFiles: '**/*' };

  write(
    'tools/build-web.mjs',
    'throw Error("Graph inspection ran the producer");'
  );
  write('glue/project.json', { name: 'glue' });
  write('glue/browser.d.ts', 'export function init(): Promise<void>;');
  write('unrelated/project.json', { name: 'unrelated' });
  write(path + '/project.json', {
    name: binding,
    implicitDependencies: ['glue'],
    targets: { 'compile-web': producer },
  });
  members['addon/Cargo.toml'].nodeApi.tasks = { producer: 'compile-addon' };
  write('addon/project.json', {
    name: 'rust-addon',
    targets: {
      'compile-addon': {
        command: 'node tools/build-addon.mjs',
        dependsOn: [needs('semantic', 'cargo-build')],
        outputs: ['{workspaceRoot}/dist/addon'],
      },
    },
  });
  write(owner + '/tsconfig.json', { files: ['loader.ts'] });
  write(owner + '/loader.ts', 'export const url = "./adapter.wasm";');
  write(owner + '/project.json', {
    name: dist,
    targets: {
      assemble: {
        command: 'node tools/assemble.mjs',
        inputs: ['default', { ...assets, transitive: true }],
        outputs: ['{workspaceRoot}/dist/package'],
        dependsOn: [
          'typecheck',
          needs(binding, 'wasm-prepare'),
          needs('rust-addon', 'node-prepare'),
        ],
        cache: false,
      },
    },
  });
  write('app/index.html', '<main></main>');
  write('app/vite.config.mjs', 'export default {};');
  write('app/project.json', {
    name: 'app',
    implicitDependencies: [dist],
    targets: {
      build: {
        dependsOn: [needs(dist, 'assemble')],
        inputs: ['default', assets],
        cache: false,
      },
    },
  });
  config.plugins.push(
    { plugin: '@nx/js/typescript', include: [owner + '/tsconfig.json'] },
    { plugin: '@nx/vite/plugin', include: ['app/vite.config.mjs'] }
  );
  write('nx.json', config);
  const resolved = graph();
  const targets = resolved.nodes[binding].data.targets;
  assert.deepEqual(targets['compile-web'].inputs, producer.inputs);
  assert.deepEqual(targets['compile-web'].outputs, producer.outputs);
  assert.equal(targets['compile-web'].options.command, producer.command);
  assert.equal(targets['wasm-build'].cache, false);
  assert.deepEqual(targets['wasm-prepare'].outputs, []);
  assert(resolved.nodes[dist].data.targets.typecheck);
  assert.deepEqual(resolved.nodes[dist].data.targets.assemble.inputs, [
    'default',
    { ...assets, transitive: true },
  ]);
  const build = resolved.nodes.app.data.targets.build;
  assert.match(build.options.command, /vite build/);
  assert(
    build.inputs.some((input) => input.dependentTasksOutputFiles === '**/*')
  );
  const local = ws.localGraph(resolved);
  assert.deepEqual(local[dist], [binding, 'rust-addon']);
  assert(local[binding].includes('semantic'));
  assert(local[binding].includes('glue'));
  assert.deepEqual(local.app, [dist]);

  const order = tasks('app', 'build');
  assert.deepEqual(order['app:build'], [dist + ':assemble']);
  assert.deepEqual(order[dist + ':assemble'], [
    binding + ':wasm-prepare',
    dist + ':typecheck',
    'rust-addon:node-prepare',
  ]);
  assert.deepEqual(order[binding + ':wasm-prepare'], [binding + ':wasm-build']);
  assert.deepEqual(order[binding + ':wasm-build'], [binding + ':compile-web']);
  assert.deepEqual(order[binding + ':compile-web'], ['semantic:cargo-build']);
  assert.deepEqual(tasks(binding, 'wasm-test')[binding + ':wasm-test'], [
    binding + ':cargo-test',
  ]);
  const downstream = [binding, dist, 'app'];
  affected(owner + '/rust/src/lib.rs', [
    'semantic',
    'rust-addon',
    ...downstream,
  ]);
  affected(path + '/src/lib.rs', downstream);
  affected('glue/browser.d.ts', ['glue', ...downstream]);
  affected(owner + '/loader.ts', [dist, 'app']);

  // Nx checks cycles between explicit and inferred tasks before execution.
  const project = ws.read(path + '/project.json');
  const compile = project.targets['compile-web'];
  compile.dependsOn.push('wasm-prepare');
  write(path + '/project.json', project);
  assert.match(
    check(['run', binding + ':wasm-prepare'], 1),
    /circular dependency|cycle detected/i
  );
  compile.dependsOn.pop();
  project.implicitDependencies.push(dist);
  write(path + '/project.json', project);
  assert.match(
    check(['show', 'projects', '--verbose'], 1),
    /cycle.*wasm.tasks/
  );
  project.implicitDependencies.pop();
  write(path + '/project.json', project);

  write(
    'claim.cjs',
    `
    exports.createNodes = ['**/Cargo.toml', files => files.map(file =>
      [file, { projects: { '${path}': {
        targets: { 'wasm-build': { command: 'node --version' } }
      } } }])];
  `
  );
  config.plugins.push({
    plugin: './claim.cjs',
    include: [path + '/Cargo.toml'],
  });
  write('nx.json', config);
  assert.match(
    check(['show', 'projects', '--verbose'], 1),
    /wasm-build.*conflicts/
  );
  wasm.tasks = false;
  write('nx.json', config);
  const manual = graph();
  assert.equal(
    manual.nodes[binding].data.targets['wasm-build'].options.command,
    'node --version'
  );
  assert(!manual.nodes[binding].data.targets['wasm-prepare']);
  assert(!ws.localGraph(manual)[dist].includes(binding));
  console.log(
    'Verified packed WASM task graph with TypeScript and Vite at',
    path
  );
}
