import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { verifySplitTasks, prepareNestedTasks } from './rust-targets.mjs';
import { verifyNodeTasks } from './rust-node-tasks.mjs';
import { verifyWasmTasks } from './rust-wasm-tasks.mjs';
import { verifyExecution } from './rust-execution.mjs';
import { verifyCache, verifyStagedCache } from './rust-cache.mjs';
import { verifyStagedBuilds } from './rust-staging.mjs';
import { verifyRollback } from './rust-rollback.mjs';

export function workspace(root, bin, env) {
  const options = { cwd: root, env, encoding: 'utf8' };
  const write = (file, data) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(
      join(root, file),
      typeof data === 'string' ? data : JSON.stringify(data)
    );
  };
  const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
  const cargo = (...args) => execFileSync('cargo', args, options);
  const nx = (...args) =>
    execFileSync(process.execPath, [bin, ...args], options);
  const graph = () => {
    nx('graph', '--file=graph.json');
    return read('graph.json').graph;
  };
  function affected(file, expected) {
    const actual = JSON.parse(
      nx('show', 'projects', '--affected', '--files=' + file, '--json')
    ).sort();
    assert.deepEqual(actual, [...expected].sort(), file);
    console.log(file, '=>', actual.join(', '));
  }
  function check(args, status) {
    const run = spawnSync(process.execPath, [bin, ...args], options);
    const output = run.stdout + run.stderr;
    assert.equal(run.status, status, output);
    return output;
  }
  function tasks(project, ...names) {
    nx('run-many', '-p', project, '-t', ...names, '--graph=tasks.json');
    return Object.fromEntries(
      Object.entries(read('tasks.json').tasks.dependencies).map(
        ([id, deps]) => [id, deps.map((dep) => dep.id).sort()]
      )
    );
  }
  return {
    write,
    read,
    graph,
    affected,
    cargo,
    check,
    root,
    tasks,
    nx,
    localGraph,
  };
}

function localGraph(graph) {
  return Object.fromEntries(
    Object.keys(graph.nodes).map((name) => [name, targets(graph, name)])
  );
}

function targets(graph, name) {
  return graph.dependencies[name]
    .filter((d) => graph.nodes[d.target])
    .map((d) => d.target)
    .sort();
}

// Check independently against Cargo's ID list before interpreting a rule result.
function checkEdges({ cargo, graph }) {
  const data = JSON.parse(
    cargo('metadata', '--frozen', '--all-features', '--format-version', '1')
  );
  const actual = graph();
  const names = new Map();
  for (const pkg of data.packages) {
    const root = relative(data.workspace_root, dirname(pkg.manifest_path));
    const owners = Object.keys(actual.nodes).filter(
      (n) => actual.nodes[n].data.root === root
    );
    assert.equal(owners.length, 1, root);
    names.set(pkg.id, owners[0]);
  }
  assert.equal(names.size, 2);
  const edges = [];
  for (const { id, dependencies } of data.resolve.nodes) {
    const source = names.get(id);
    const expected = dependencies.map((dep) => names.get(dep)).sort();
    assert.deepEqual(
      targets(actual, source),
      expected,
      'Cargo/Nx edge mismatch at ' + source
    );
    for (const target of expected) edges.push(source + ' -> ' + target);
  }
  return edges;
}

function boundaries(ws, registration, core, meta) {
  const { write, read, cargo, check } = ws;
  const rule = '@nx/conformance/enforce-project-boundaries';
  const depConstraints = ['type:core', 'type:metamodel'].map((sourceTag) => ({
    sourceTag,
    onlyDependOnProjectsWithTags: ['type:core'],
  }));
  const config = {
    conformance: { rules: [{ rule, options: { depConstraints } }] },
  };
  const enable = () => write('nx.json', { ...config, plugins: [registration] });
  const base = 'rust-modeling-core';
  const model = 'rust-modeling-metamodel';
  write(core + '/project.json', { name: base, tags: ['type:core'] });
  write(meta + '/project.json', { name: model, tags: ['type:metamodel'] });
  function verify(forbidden) {
    const edges = checkEdges(ws);
    assert.deepEqual(edges, [
      forbidden ? `${base} -> ${model}` : `${model} -> ${base}`,
    ]);
    check(['conformance:check'], forbidden ? 1 : 0);
    const { ruleResults } = read('dist/conformance-result.json');
    assert.equal(ruleResults.length, 1);
    const [result] = ruleResults;
    assert.equal(result.ruleSpecifier, rule);
    assert.equal(result.resolvedStatus, 'enforced');
    const { violations } = result.details;
    assert.equal(violations.length, forbidden ? 1 : 0);
    if (forbidden) {
      assert.equal(violations[0].sourceProject, base);
      assert.match(
        violations[0].message,
        /type:core.*only depend.*rust-modeling-metamodel/
      );
    }
    console.log(rule, edges[0], forbidden ? violations[0].message : 'allowed');
  }
  enable();
  verify(false);

  // Reverse the native dependency. Keep the two explicit projects but remove
  // inference for the negative control, then put the plugin back.
  write(meta + '/Cargo.toml', manifest('modeling-metamodel'));
  write(
    core + '/Cargo.toml',
    manifest('modeling-core') +
      '[dependencies]\nmodeling-metamodel = { path = "../modeling-metamodel" }\n'
  );
  cargo('generate-lockfile', '--offline');
  write('nx.json', config);
  assert.throws(
    () => checkEdges(ws),
    /Cargo\/Nx edge mismatch at rust-modeling-core/
  );
  console.log('Missing reverse edge rejected before conformance');
  enable();
  verify(true);
}

function manifest(name, version = '0.0.1') {
  return `[package]
name = "${name}"
version = "${version}"
edition = "2024"
`;
}

export function verifyGraph({ root, bin, env, plugin, nx, core, metamodel }) {
  const ws = workspace(root, bin, env);
  // Share only the disposable host's installed dependencies within this lane.
  function isolated(name, environment = env) {
    const dir = root + '-' + name;
    mkdirSync(dir);
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
    const fixture = workspace(dir, bin, environment);
    fixture.write('package.json', ws.read('package.json'));
    return fixture;
  }
  nodeApiDiscovery(isolated, plugin, join(root, 'yarn.lock'));
  wasmDiscovery(isolated, join(root, 'yarn.lock'));
  pythonDiscovery(isolated('python'), plugin);
  distributions(isolated('nested'), plugin);
  const split = isolated('split', {
    ...env,
    NX_PROFILE: root + '-split/trace.json',
  });
  for (const file of ['Cargo.toml', 'Cargo.lock', 'crates']) {
    cpSync(join(root, file), join(split.root, file), { recursive: true });
  }
  verifyRollback(split, plugin, core, metamodel);
  verifyStagedBuilds(isolated('staging'), plugin);
  const cacheEnv = { ...env, NX_PROFILE: root + '-cache/trace.json' };
  verifyCache(isolated('cache', cacheEnv), cacheEnv, plugin);
  const stagedEnv = {
    ...env,
    NX_DISABLE_REMOTE_CACHE: 'true',
    NX_PROFILE: root + '-staged-cache/trace.json',
  };
  verifyStagedCache(isolated('staged-cache', stagedEnv), stagedEnv, plugin);
  verifyExecution(ws, bin, env, plugin);
  const registration = {
    plugin,
    options: { workspaceManifests: ['Cargo.toml'] },
  };
  ws.write('nx.json', { plugins: [registration] });
  ws.write('js/project.json', { name: 'modeling-core' });
  ws.write('js/index.js', '');
  assert.deepEqual(checkEdges(ws), [
    'rust-modeling-metamodel -> rust-modeling-core',
  ]);
  ws.affected(core + '/src/lib.rs', [
    'rust-modeling-core',
    'rust-modeling-metamodel',
  ]);
  ws.affected('js/index.js', ['modeling-core']);
  competingProviders(ws, registration, core);
  verifySplitTasks(ws, registration, core, metamodel);
  const filtered = { ...registration, exclude: [core + '/Cargo.toml'] };
  ws.write('nx.json', { plugins: [filtered] });
  assert.match(
    ws.check(['show', 'projects', '--verbose'], 1),
    /rust-modeling-metamodel.*modeling-core\/Cargo.toml.*exact root/
  );
  ws.write(core + '/project.json', {
    name: 'explicit-core',
    tags: ['type:core'],
    targets: {
      verify: { command: 'node --version' },
      'cargo-build': { command: 'cargo build -p modeling-core' },
      'cargo-build-release': {
        command: 'cargo build -p modeling-core --release',
      },
    },
  });
  assert.deepEqual(checkEdges(ws), [
    'rust-modeling-metamodel -> explicit-core',
  ]);
  const owner = ws.graph().nodes['explicit-core'].data;
  assert.deepEqual(owner.tags, ['type:core']);
  assert(owner.targets.verify);
  assert.equal(owner.metadata?.nxRust, undefined);
  if (nx === '24.1.1') boundaries(ws, registration, core, metamodel);
}

function bindingGuide(root, plugin) {
  // npm packs the checkout's line endings. Normalize only the text used
  // to extract fenced examples, leaving the installed archive untouched.
  return readFileSync(
    join(root, 'node_modules', plugin, 'README.md'),
    'utf8'
  ).replaceAll('\r\n', '\n');
}

// Use an offline Cargo stand-in, as in the Node-API graph fixture. This
// exercises resolved identity, aliases and graph selection, never compilation.
export function pythonDiscovery(ws, plugin) {
  const { write, graph, affected, cargo } = ws;
  const section = bindingGuide(ws.root, plugin).split(
    '## Identify a Python distribution'
  )[1];
  const registration = JSON.parse(
    section.split('```json\n')[1].split('\n```')[0]
  );
  const original =
    registration.plugins[0].options.members['python/native/Cargo.toml'];
  const { pyproject } = original.python;
  const metadata = section.split('```toml\n')[1].split('\n```')[0];
  write('core/Cargo.toml', manifest('core-lib'));
  write('core/src/lib.rs', '');
  write(
    'runtime/Cargo.toml',
    manifest('runtime') + '[dependencies]\ncore-lib = { path = "../core" }\n'
  );
  write('runtime/src/lib.rs', '');
  write('support/Cargo.toml', manifest('pyo3'));
  write('support/src/lib.rs', '');
  write('python/project.json', { name: 'wheel' });
  write(
    'python/src/sample/__init__.py',
    'raise RuntimeError("unexpected import")'
  );
  write('reader/project.json', { name: 'reader' });
  write('npm/project.json', {
    name: 'npm',
    implicitDependencies: ['rust-core-lib'],
  });
  write('sibling/project.json', { name: 'sibling' });
  write('sibling/pyproject.toml', 'ignored = [');
  let previous;
  for (const dir of ['python/native', 'bindings/py', 'python']) {
    if (previous) {
      mkdirSync(join(ws.root, dir), { recursive: true });
      for (const file of ['Cargo.toml', 'build.rs', 'lib.rs'])
        renameSync(join(ws.root, previous, file), join(ws.root, dir, file));
    } else {
      write(
        dir + '/build.rs',
        'compile_error!("discovery ran a build script");'
      );
      write(dir + '/lib.rs', '');
      write(
        dir + '/Cargo.toml',
        `[package]
name = "private-bridge"
version.workspace = true
edition.workspace = true
publish = false
[lib]
path = "lib.rs"
name = "_native"
crate-type = ["cdylib"]
[dependencies]
shim.workspace = true
bridge.workspace = true
`
      );
    }
    previous = dir;
    write(
      'Cargo.toml',
      `[workspace]
members = ["core","runtime","support","${dir}"]
resolver = "3"
[workspace.package]
version = "0.5.0"
edition = "2024"
[workspace.dependencies]
shim = { package = "runtime", path = "runtime" }
bridge = { package = "pyo3", path = "support" }
`
    );
    const colocated = dir === 'python';
    const binding = colocated ? 'wheel' : 'private-py';
    const member = colocated ? { python: original.python } : original;
    const options = { members: { [dir + '/Cargo.toml']: member } };
    write('nx.json', { plugins: [{ plugin, options }] });
    write(
      pyproject,
      colocated
        ? metadata.replace(/^manifest-path = .*$/m, '')
        : metadata.replace(
            'native/Cargo.toml',
            relative('python', dir).replaceAll('\\', '/') + '/Cargo.toml'
          )
    );
    cargo('generate-lockfile', '--offline');
    const actual = graph();
    assert(!actual.nodes[binding].data.targets['python-build']);
    const info = actual.nodes[binding].data.metadata.nxRust.python;
    assert.equal(info.semantic.project, 'rust-core-lib');
    assert.deepEqual(info.distribution, {
      pyproject,
      name: 'Sample_Lib',
      version: '1.2.3',
      moduleName: 'sample._native',
    });
    assert.deepEqual(targets(actual, binding), ['rust-pyo3', 'rust-runtime']);
    if (!colocated) assert.deepEqual(targets(actual, 'wheel'), [binding]);
    assert.deepEqual(targets(actual, 'reader'), ['wheel']);
    const downstream = colocated
      ? ['wheel', 'reader']
      : [binding, 'wheel', 'reader'];
    affected('core/src/lib.rs', [
      'rust-core-lib',
      'npm',
      'rust-runtime',
      ...downstream,
    ]);
    affected('runtime/src/lib.rs', ['rust-runtime', ...downstream]);
    affected(dir + '/lib.rs', downstream);
    affected('python/src/sample/__init__.py', ['wheel', 'reader']);
    affected(pyproject, ['wheel', 'reader']);
    pythonTasks(ws, section, binding, dir);
    assert(!existsSync(join(ws.root, 'target')));
    console.log('Verified Python graph at', dir);
  }
}

// Exercise the installed guide and Nx's scheduler without a Python toolchain.
function pythonTasks(ws, section, binding, dir) {
  const { write, read, graph, tasks, check } = ws;
  const examples = section
    .split('## Schedule Python wheel tasks')[1]
    .split('```json\n');
  const config = read('nx.json');
  const python = config.plugins[0].options.members[dir + '/Cargo.toml'].python;
  python.tasks = JSON.parse(examples[1].split('\n```')[0]);
  const producer = JSON.parse(examples[2].split('\n```')[0]);
  producer.dependsOn[0].projects = [binding];
  const wheel = { name: 'wheel', targets: { 'build-wheel': producer } };
  const reader = {
    name: 'reader',
    targets: {
      'check-wheel': {
        command: 'python verify.py python/dist',
        dependsOn: [{ projects: [binding], target: 'python-prepare' }],
        inputs: [
          'default',
          { dependentTasksOutputFiles: '**/*.whl', transitive: true },
        ],
        cache: false,
      },
    },
  };
  write('python/project.json', wheel);
  write('reader/project.json', reader);
  write('nx.json', config);
  const { nodes } = graph();
  const build = nodes.wheel.data.targets['build-wheel'];
  assert.equal(build.options.command, producer.options.command);
  assert.equal(build.options.cwd, 'python');
  assert.deepEqual(build.outputs, producer.outputs);
  assert.deepEqual(
    nodes.reader.data.targets['check-wheel'].inputs,
    reader.targets['check-wheel'].inputs
  );
  const order = tasks('reader', 'check-wheel');
  assert.deepEqual(order, {
    'reader:check-wheel': [binding + ':python-prepare'],
    [binding + ':python-prepare']: [binding + ':python-build'],
    [binding + ':python-build']: ['wheel:build-wheel'],
    'wheel:build-wheel': [binding + ':cargo-check'],
    [binding + ':cargo-check']: [],
  });
  assert.deepEqual(tasks(binding, 'python-test')[binding + ':python-test'], [
    binding + ':cargo-test',
  ]);

  if (dir === 'bindings/py') {
    // Substitute markers for native tools. Request the producer both directly
    // and through the reader. Exclusive writes fail if Nx runs either twice.
    write(dir + '/project.json', {
      name: binding,
      targets: { 'cargo-check': { command: 'node prerequisite.cjs' } },
    });
    write(
      'prerequisite.cjs',
      'require("node:fs").writeFileSync("ready", "ok", { flag: "wx" });'
    );
    write(
      'python/produce.cjs',
      `
      const fs = require('node:fs');
      fs.mkdirSync('dist', { recursive: true });
      fs.writeFileSync('dist/sample.whl', fs.readFileSync('../ready'), { flag: 'wx' });
    `
    );
    write(
      'consume.cjs',
      `
      const fs = require('node:fs');
      fs.writeFileSync('received', fs.readFileSync('python/dist/sample.whl'), { flag: 'wx' });
    `
    );
    producer.options.command = 'node produce.cjs';
    reader.targets['check-wheel'].command = 'node consume.cjs';
    write('python/project.json', wheel);
    write('reader/project.json', reader);
    check(
      ['run-many', '-p', 'wheel', 'reader', '-t', 'build-wheel', 'check-wheel'],
      0
    );
    assert.equal(readFileSync(join(ws.root, 'received'), 'utf8'), 'ok');

    // Let Nx resolve the entire task cycle before it can launch any tool.
    producer.options.command = 'node guard.cjs';
    write(
      'python/guard.cjs',
      'require("node:fs").writeFileSync("started", "unexpected");'
    );
    producer.dependsOn = reader.targets['check-wheel'].dependsOn;
    write('python/project.json', wheel);
    assert.match(
      check(['run', binding + ':python-prepare'], 1),
      /circular dependency|cycle detected/i
    );
    assert(!existsSync(join(ws.root, 'python/started')));
    unlinkSync(join(ws.root, dir, 'project.json'));
  }
  write('python/project.json', { name: 'wheel' });
  write('reader/project.json', { name: 'reader' });
  python.tasks = false;
  write('nx.json', config);
  const manual = graph();
  assert(!manual.nodes[binding].data.targets['python-prepare']);
  assert(manual.nodes[binding].data.metadata.nxRust.python);
  console.log('Verified Python wheel task order at', dir);
}

// Exercise the packed guide against real Cargo resolution. A local stand-in
// supplies only the napi package identity so discovery needs no registry.
function nodeApiDiscovery(isolated, plugin, lockfile) {
  const { root, write, read, cargo, graph, check } = isolated('node-api');
  const guide = bindingGuide(root, plugin);
  const section = guide.split('## Identify a Node-API binding')[1];
  const registration = JSON.parse(
    section.split('```json\n')[1].split('\n```')[0]
  );
  const members = registration.plugins[0].options.members;
  const nested = 'packages/example/bindings/napi';
  const owner = 'packages/example';
  const binding = members[nested + '/Cargo.toml'];
  const distribution = {
    name: '@sample/example',
    nx: { name: 'example-js' },
    exports: { '.': './loader.js' },
  };
  const loader = 'throw new Error("Discovery executed the loader");';
  write(owner + '/package.json', distribution);
  write(owner + '/project.json', { name: 'example-js' });
  write(owner + '/loader.js', loader);
  write(owner + '/rust/project.json', { name: 'semantic' });
  write(nested + '/project.json', { name: 'example-node' });
  write(
    nested + '/build.rs',
    'compile_error!("Discovery compiled the binding");'
  );
  write(nested + '/src/lib.rs', '');
  for (const [dir, name] of [
    ['support/napi', 'napi'],
    ['shared', 'shared'],
  ]) {
    write(dir + '/Cargo.toml', manifest(name));
    write(dir + '/src/lib.rs', '');
  }
  write(owner + '/rust/src/lib.rs', '');
  for (const path of [nested, 'bindings/node']) {
    if (path !== nested) {
      mkdirSync(join(root, 'bindings'));
      renameSync(join(root, nested), join(root, path));
      delete members[nested + '/Cargo.toml'];
      members[path + '/Cargo.toml'] = binding;
    }
    const name = path === nested ? 'original' : 'branded-core';
    write(owner + '/rust/Cargo.toml', manifest(name));
    write(
      'Cargo.toml',
      `[workspace]
resolver = "3"
members = ["${path}", "packages/example/rust", "support/napi", "shared"]
[workspace.dependencies]
my-engine = { package = "${name}", path = "packages/example/rust" }
api = { package = "napi", path = "support/napi" }
shared = { path = "shared" }
`
    );
    const source =
      manifest('private-addon') +
      `publish = false
[lib]
name = "adapter"
crate-type = ["cdylib"]
[dependencies]
my-engine.workspace = true
api.workspace = true
shared.workspace = true
`;
    write(path + '/Cargo.toml', source);
    cargo('generate-lockfile', '--offline');
    const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8');
    if (path === nested) {
      const ambiguous = structuredClone(registration);
      delete ambiguous.plugins[0].options.members[path + '/Cargo.toml'].nodeApi
        .semanticManifest;
      write('nx.json', ambiguous);
      const error = check(['show', 'projects', '--verbose'], 1);
      assert.match(error, /nodeApi\.semanticManifest/);
      assert.match(error, /packages\/example\/rust\/Cargo.toml/);
      assert.match(error, /shared\/Cargo.toml/);
    }
    write('nx.json', registration);
    const { nodes } = graph();
    const project = nodes['example-node'].data;
    assert.equal(project.root, path);
    assert.equal(project.metadata.cargo.packageName, 'private-addon');
    assert.deepEqual(project.metadata.nxRust.nodeApi, {
      target: 'adapter',
      semantic: {
        manifest: owner + '/rust/Cargo.toml',
        packageName: name,
        dependencyName: 'my_engine',
        alias: 'my-engine',
        project: 'semantic',
      },
      distribution: {
        packageJson: owner + '/package.json',
        packageName: distribution.name,
        project: 'example-js',
      },
    });
    assert.equal(nodes['example-js'].data.root, owner);
    assert.deepEqual(read(owner + '/package.json'), distribution);
    assert.equal(readFileSync(join(root, owner, 'loader.js'), 'utf8'), loader);
    assert.equal(readFileSync(join(root, path, 'Cargo.toml'), 'utf8'), source);
    assert.equal(readFileSync(join(root, 'Cargo.lock'), 'utf8'), lock);
    assert(!existsSync(join(root, 'target')));
    const ws = isolated(path === nested ? 'node-nested' : 'node-split');
    for (const dir of [
      'packages',
      'support',
      'shared',
      'Cargo.toml',
      'Cargo.lock',
      ...(path === nested ? [] : ['bindings']),
    ]) {
      cpSync(join(root, dir), join(ws.root, dir), { recursive: true });
    }
    if (path === nested) cpSync(lockfile, join(ws.root, 'yarn.lock'));
    verifyNodeTasks(ws, registration, path, section);
  }
  console.log(
    'Verified packed Node-API discovery across relocation and rebranding'
  );
}

// Local crates stand in for the two runtime packages. Discovery reads Cargo
// identities only, so neither the registry nor a WASM compiler is needed.
function wasmDiscovery(isolated, lockfile) {
  const { root, write, read, cargo, graph, check } = isolated('browser');
  const guide = bindingGuide(root, '@anarchitects/nx-rust');
  const registration = JSON.parse(
    guide
      .split('## Identify a browser WASM binding')[1]
      .split('```json\n')[1]
      .split('\n```')[0]
  );
  const members = registration.plugins[0].options.members;
  const owner = 'packages/example';
  const nested = owner + '/bindings/wasm';
  const browser = members[nested + '/Cargo.toml'];
  const packageJson = owner + '/package.json';
  const distribution = { name: '@sample/example', nx: { name: 'example-js' } };
  write(packageJson, distribution);
  write(owner + '/project.json', { name: 'example-js' });
  write(owner + '/rust/project.json', { name: 'semantic' });
  for (const [dir, name] of [
    [owner + '/rust', 'branded-core'],
    ['shared', 'shared'],
    ['support/web', 'wasm-bindgen'],
    ['support/node', 'napi'],
  ]) {
    write(dir + '/Cargo.toml', manifest(name));
    write(dir + '/src/lib.rs', '');
  }
  const adapter = (name, runtime) =>
    manifest(name) +
    `publish = false
[lib]
crate-type = ["cdylib"]
[dependencies]
my-engine.workspace = true
${runtime}.workspace = true
`;
  write('addon/Cargo.toml', adapter('addon', 'native'));
  write('addon/src/lib.rs', '');
  members['addon/Cargo.toml'] = { nodeApi: { packageJson } };
  const source =
    adapter('browser-adapter', 'web') + 'shared.workspace = true\n';
  write(nested + '/Cargo.toml', source);
  write(nested + '/src/lib.rs', '');
  write(nested + '/build.rs', 'compile_error!("Discovery compiled WASM");');
  for (const path of [nested, 'bridges/web']) {
    if (path !== nested) {
      mkdirSync(join(root, 'bridges'));
      renameSync(join(root, nested), join(root, path));
      delete members[nested + '/Cargo.toml'];
      members[path + '/Cargo.toml'] = browser;
    }
    write(
      'Cargo.toml',
      `[workspace]
resolver = "3"
members = ["${path}", "packages/example/rust", "shared", "support/*", "addon"]
[workspace.dependencies]
my-engine = { package = "branded-core", path = "packages/example/rust" }
web = { package = "wasm-bindgen", path = "support/web" }
native = { package = "napi", path = "support/node" }
shared = { path = "shared" }
`
    );
    cargo('generate-lockfile', '--offline');
    const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8');
    if (path === nested) {
      const ambiguous = structuredClone(registration);
      delete ambiguous.plugins[0].options.members[path + '/Cargo.toml'].wasm
        .semanticManifest;
      write('nx.json', ambiguous);
      assert.match(
        check(['show', 'projects', '--verbose'], 1),
        /wasm\.semanticManifest.*shared\/Cargo.toml/
      );
    }
    write('nx.json', registration);
    const { nodes } = graph();
    const project = nodes['example-browser'].data;
    assert.equal(project.root, path);
    assert.equal(project.metadata.cargo.packageName, 'browser-adapter');
    assert.deepEqual(project.metadata.nxRust.wasm, {
      target: 'browser_adapter',
      tool: 'wasm-bindgen',
      rustTarget: 'wasm32-unknown-unknown',
      outputPath: 'dist/example/browser',
      semantic: {
        manifest: owner + '/rust/Cargo.toml',
        packageName: 'branded-core',
        dependencyName: 'my_engine',
        alias: 'my-engine',
        project: 'semantic',
      },
      distribution: {
        packageJson,
        packageName: distribution.name,
        project: 'example-js',
      },
    });
    const native = nodes['rust-addon'].data.metadata.nxRust;
    assert.deepEqual(
      native.nodeApi.distribution,
      project.metadata.nxRust.wasm.distribution
    );
    assert.equal(native.wasm, undefined);
    assert.equal(project.metadata.nxRust.nodeApi, undefined);
    assert.deepEqual(read(packageJson), distribution);
    assert.deepEqual(read('nx.json'), registration);
    assert.equal(readFileSync(join(root, path, 'Cargo.toml'), 'utf8'), source);
    assert.equal(readFileSync(join(root, 'Cargo.lock'), 'utf8'), lock);
    for (const dir of ['target', 'dist', path + '/target', path + '/dist'])
      assert(!existsSync(join(root, dir)));
    const fixture = isolated(path === nested ? 'web-nested' : 'web-split');
    cpSync(lockfile, join(fixture.root, 'yarn.lock'));
    for (const entry of [
      'Cargo.toml',
      'Cargo.lock',
      'addon',
      'packages',
      'shared',
      'support',
      ...(path === nested ? [] : ['bridges']),
    ])
      cpSync(join(root, entry), join(fixture.root, entry), { recursive: true });
    verifyWasmTasks(fixture, structuredClone(registration), path, guide);
  }
  console.log(
    'Verified packed WASM discovery and relocation alongside Node-API'
  );
}

function competingProviders(ws, registration, core) {
  const other = './other.cjs';
  ws.write(
    other,
    `exports.name = 'another-provider';
    exports.createNodes = ['**/Cargo.toml', files => files.map(file =>
      [file, { projects: { [require('node:path').dirname(file)]: {name:'other-owner'} } }]
    )];`
  );
  const competing = { plugin: other, include: [core + '/Cargo.toml'] };
  for (const plugins of [
    [registration, competing],
    [competing, registration],
  ]) {
    ws.write('nx.json', { plugins });
    const error = ws.check(['show', 'projects', '--verbose'], 1);
    for (const pattern of [
      /nx-rust/,
      /other.cjs/,
      /rust-modeling-core/,
      /filter/,
    ])
      assert.match(error, pattern);
  }
  const separate = { plugin: other, include: ['tools/probe/Cargo.toml'] };
  for (const plugins of [
    [registration, separate],
    [separate, registration],
  ]) {
    ws.write('nx.json', { plugins });
    const graph = ws.graph();
    assert.equal(graph.nodes['other-owner'].data.root, 'tools/probe');
    assert.deepEqual(targets(graph, 'rust-modeling-metamodel'), [
      'rust-modeling-core',
    ]);
  }
}

// The consumer owns all capability, packaging, version and channel decisions.
// Use different dependency kinds on individual adapters to exercise the union.
function distributions(ws, plugin) {
  const { root, write, read, cargo, graph, affected } = ws;
  const core = 'modeling-core';
  const meta = 'modeling-metamodel';
  const capabilities = [core, meta];
  const crate = (id) => id + '-rust';
  const bindings = (id) => [id + '-napi', id + '-wasm'];
  const paths = {};
  const mapping = {};
  for (const id of capabilities) {
    const dir = 'packages/' + id;
    paths[crate(id)] = dir + '/rust';
    paths[id + '-napi'] = dir + '/bindings/napi';
    paths[id + '-wasm'] = dir + '/bindings/wasm';
    const distribution = {
      name: '@anarchitects/' + id,
      version: '0.1.0',
      private: true,
    };
    write(dir + '/package.json', distribution);
    const dependencies = [...bindings(id), ...(id === meta ? [core] : [])];
    mapping[id] = { channel: 'npm', ...distribution, bindings: bindings(id) };
    write(dir + '/project.json', {
      name: id,
      tags: ['scope:foundation'],
      implicitDependencies: dependencies,
      metadata: { distribution: mapping[id] },
      targets: {
        verify: {
          command: 'node --version',
          cache: false,
          inputs: ['default'],
        },
      },
    });
  }
  write('python/core/project.json', {
    name: 'py-core',
    implicitDependencies: [crate(core)],
    metadata: { distribution: { channel: 'pypi', version: '0.2.0' } },
  });
  write('apps/studio/web/project.json', {
    name: 'studio',
    targets: {
      smoke: {
        command: 'node apps/studio/web/check.mts',
        cache: false,
        dependsOn: [{ projects: [meta], target: 'binding-install-check' }],
      },
    },
  });
  write('packages/sibling/project.json', { name: 'sibling' });
  write(
    'apps/studio/web/check.mts',
    `import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pkg from '../../../packages/modeling-metamodel/package.json' with { type: 'json' };
const log: string[] = readFileSync('runs.log','utf8').trim().split('\\n');
assert.equal(pkg.name, '@anarchitects/modeling-metamodel');
assert.equal(pkg.version, '0.1.0');
assert.equal(log.at(-1), 'install');
assert.deepEqual(log.filter(name => name.endsWith('-candidate')).sort(), ['modeling-core-candidate','modeling-metamodel-candidate']);`
  );
  write('packages/sibling/index.js', '');
  for (const path of Object.values(paths)) write(path + '/src/lib.rs', '');
  write(paths[crate(core)] + '/src/lib.rs', 'pub fn value() -> u32 { 42 }\n');
  write(
    paths[crate(meta)] + '/src/lib.rs',
    '#[test]\nfn alias_resolves() { assert_eq!(semantic::value(), 42); }\n'
  );
  const history = (id) => id + '@0.0.1\n';
  for (const id of capabilities)
    write(paths[crate(id)] + '/CHANGELOG.md', history(id));

  // Resolve two registry versions entirely from a synthetic directory source.
  // Both share a name with an unrelated Nx project.
  write(
    '.cargo/config.toml',
    `[source.crates-io]
replace-with = "fixture"
[source.fixture]
directory = "vendor"
`
  );
  const versions = ['1.0.0', '2.0.0'];
  for (const version of versions) {
    const dir = 'vendor/sibling-' + version;
    write(dir + '/Cargo.toml', manifest('sibling', version));
    write(dir + '/src/lib.rs', '');
    write(dir + '/.cargo-checksum.json', { files: {}, package: null });
  }

  function configure(prefix) {
    const members = {};
    write(
      'Cargo.toml',
      `[workspace]
resolver = "3"
members = ${JSON.stringify(Object.values(paths))}
default-members = ${JSON.stringify(capabilities.map((id) => paths[crate(id)]))}
`
    );
    const kinds = [
      'dependencies',
      'build-dependencies',
      'dev-dependencies',
      "target.'cfg(windows)'.dependencies",
    ];
    function declare(project, packageName, dependency, kind = 'dependencies') {
      const file = paths[project] + '/Cargo.toml';
      members[file] = { projectName: project };
      let text = manifest(packageName);
      if (dependency) {
        const path = relative(paths[project], paths[crate(dependency)]);
        text += `[${kind}]
semantic = { package = "${prefix}${dependency}", path = "${path}", version = "=0.0.1" }
`;
      }
      if (project === crate(core)) {
        text += `[dependencies]
old = { package = "sibling", version = "=1.0.0" }
new = { package = "sibling", version = "=2.0.0" }
`;
      }
      write(file, text);
    }
    for (const id of capabilities) {
      declare(crate(id), prefix + id, id === meta ? core : undefined);
      for (const binding of bindings(id))
        declare(binding, binding, id, kinds.shift());
    }
    write('nx.json', {
      plugins: [{ plugin, exclude: ['vendor/**'], options: { members } }],
    });
    cargo('generate-lockfile', '--offline');
  }

  function verify(prefix) {
    configure(prefix);
    const lock = join(root, 'Cargo.lock');
    const before = readFileSync(lock);
    const result = graph();
    const edges = {};
    for (const id of capabilities) {
      const npm = result.nodes[id].data;
      assert.deepEqual(npm.metadata.distribution, mapping[id]);
      assert.deepEqual([...npm.tags].sort(), [
        'npm:private',
        'scope:foundation',
      ]);
      assert.equal(npm.targets.verify.cache, false);
      assert.deepEqual(npm.targets.verify.inputs, ['default']);
      assert.equal(read(npm.root + '/package.json').version, '0.1.0');
      const rust = result.nodes[crate(id)].data;
      assert.equal(rust.root, paths[crate(id)]);
      assert.equal(rust.metadata.cargo.packageName, prefix + id);
      assert.equal(rust.metadata.cargo.packageVersion, '0.0.1');
      assert.deepEqual(
        rust.metadata.cargo.externalDependencies,
        id === core ? versions.map((v) => 'sibling@' + v) : []
      );
      assert.equal(
        readFileSync(join(root, rust.root, 'CHANGELOG.md'), 'utf8'),
        history(id)
      );
      edges[id] = [...bindings(id), ...(id === meta ? [core] : [])].sort();
      edges[crate(id)] = id === meta ? [crate(core)] : [];
      for (const binding of bindings(id)) {
        assert.equal(result.nodes[binding].data.root, paths[binding]);
        edges[binding] = [crate(id)];
      }
    }
    assert.deepEqual(result.nodes['py-core'].data.metadata.distribution, {
      channel: 'pypi',
      version: '0.2.0',
    });
    const expected = {
      ...edges,
      'py-core': [crate(core)],
      studio: [meta],
      sibling: [],
    };
    assert.deepEqual(localGraph(result), expected);
    assert.deepEqual(localGraph(graph()), expected);
    assert.deepEqual(readFileSync(lock), before);
    return expected;
  }

  verify('');
  const branded = verify('anarchitects-');
  const checkAssembly = prepareNestedTasks(ws, paths, capabilities);
  function compare(phase) {
    const result = graph();
    assert.deepEqual(localGraph(result), branded);
    for (const [name, path] of Object.entries(paths)) {
      const data = result.nodes[name].data;
      assert.equal(data.root, path);
      assert.equal(Boolean(data.metadata?.nxRust), phase === 'inferred');
    }
    for (const id of capabilities) {
      assert.deepEqual(
        result.nodes[id].data.metadata.distribution,
        mapping[id]
      );
      assert.equal(
        readFileSync(join(root, paths[crate(id)], 'CHANGELOG.md'), 'utf8'),
        history(id)
      );
    }
    affected(
      paths[crate(core)] + '/src/lib.rs',
      Object.keys(branded).filter((name) => name !== 'sibling')
    );
    affected(paths[core + '-napi'] + '/src/lib.rs', [
      core + '-napi',
      core,
      meta,
      'studio',
    ]);
    affected('packages/sibling/index.js', ['sibling']);
    checkAssembly();
    const rust = capabilities.map(crate);
    assert.deepEqual(ws.tasks(rust.join(','), 'cargo-build', 'cargo-test'), {
      [rust[0] + ':cargo-build']: [],
      [rust[0] + ':cargo-test']: [],
      [rust[1] + ':cargo-build']: [rust[0] + ':cargo-build'],
      [rust[1] + ':cargo-test']: [rust[0] + ':cargo-build'],
    });
    const output = ws.check(
      [
        'run-many',
        '-p',
        ...rust,
        '-t',
        'cargo-build',
        'cargo-test',
        '--skipNxCache',
        '--output-style=static',
      ],
      0
    );
    assert.match(output, /alias_resolves .*ok/);
    console.log(
      'Verified',
      phase,
      'assembly, app and Cargo at',
      paths[crate(core)]
    );
  }

  // The consumer explicitly owns the distribution edges and assembly tasks.
  // Only the six Cargo declarations change when toggling inference.
  function explicitProjects() {
    for (const id of capabilities) {
      const name = crate(id);
      const native = (action) => ({
        command: `cargo ${action} --frozen -p anarchitects-${id} --target-dir tmp/${id}/${action}`,
        cache: false,
        dependsOn: ['^cargo-build'],
      });
      write(paths[name] + '/project.json', {
        name,
        implicitDependencies: id === meta ? [crate(core)] : [],
        targets: {
          'cargo-build': native('build'),
          'cargo-test': native('test'),
        },
      });
      for (const binding of bindings(id)) {
        const file = paths[binding] + '/project.json';
        const owner = binding.endsWith('-napi')
          ? read(file)
          : { name: binding };
        write(file, { ...owner, implicitDependencies: [name] });
      }
    }
    write('nx.json', {});
  }

  const registration = read('nx.json');
  const owners = capabilities.map((id) => {
    const file = paths[id + '-napi'] + '/project.json';
    return [file, read(file)];
  });
  explicitProjects();
  compare('explicit');
  for (const path of Object.values(paths))
    unlinkSync(join(root, path, 'project.json'));
  for (const [file, project] of owners) write(file, project);
  write('nx.json', registration);
  compare('inferred');

  const moved = 'native/foundation/shared/core';
  mkdirSync(join(root, dirname(moved)), { recursive: true });
  renameSync(join(root, paths[crate(core)]), join(root, moved));
  paths[crate(core)] = moved;
  assert.deepEqual(verify('anarchitects-'), branded);
  compare('inferred');
  explicitProjects();
  compare('rollback');
}
