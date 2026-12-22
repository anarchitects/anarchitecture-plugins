import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const core = 'modeling-core';
const meta = 'modeling-metamodel';
const names = [core, meta];
const needs = (project, target) => ({ projects: [project], target });
const addon = (name) => name + '.darwin-arm64.node';
const owner = (name) => 'packages/' + name;
const semantic = (name) => owner(name) + '/rust';
const deps = (name) => (name === core ? [core] : names);
const read = (file) => readFileSync(file, 'utf8');
const cargoFixture = join(import.meta.dirname, 'rust-native');

function sources(ws, binding) {
  const { write, root, cargo } = ws;
  for (const file of ['owner.mjs', 'consumer.mjs'])
    copyFileSync(
      join(import.meta.dirname, 'rust-modeling', file),
      join(root, file)
    );
  write('.gitignore', 'node_modules/\n.nx/\ndist/\n');
  const members = names.flatMap((name) => [semantic(name), binding(name)]);
  write(
    'Cargo.toml',
    `[workspace]
resolver = "3"
members = ${JSON.stringify(members)}
[workspace.dependencies]
${names
  .map(
    (name) =>
      `${name} = { package = "anarchitects-${name}", path = "${semantic(
        name
      )}" }`
  )
  .join('\n')}
${read(join(cargoFixture, 'Cargo.toml'))
  .split('\n')
  .filter((line) => line.startsWith('napi'))
  .join('\n')}`
  );
  for (const name of names) {
    const first = name === core;
    write(
      semantic(name) + '/Cargo.toml',
      `[package]
name = "anarchitects-${name}"
version = "0.0.2"
edition = "2024"
${
  first
    ? ''
    : '[dependencies]\nanarchitects-modeling-core = { version = "=0.0.2", path = "../../modeling-core/rust" }'
}`
    );
    write(
      semantic(name) + '/src/lib.rs',
      first
        ? 'pub fn revision() -> u32 { 1 }'
        : 'pub fn revision() -> u32 { anarchitects_modeling_core::revision() }'
    );
    write(
      binding(name) + '/Cargo.toml',
      `[package]
name = "${name}-node"
version = "0.0.0"
edition = "2024"
publish = false
[lib]
crate-type = ["cdylib"]
[dependencies]
${deps(name)
  .map((dep) => dep + '.workspace = true')
  .join('\n')}
napi.workspace = true
napi-derive.workspace = true
[build-dependencies]
napi-build.workspace = true`
    );
    write(binding(name) + '/build.rs', 'fn main() { napi_build::setup(); }');
    write(
      binding(name) + '/src/lib.rs',
      `use napi_derive::napi;
#[napi]
pub fn revision() -> u32 { ${name.replaceAll('-', '_')}::revision() }
${
  first
    ? `#[napi]
pub fn create_model_id(value: String) -> String { value }`
    : `#[napi(object)]
pub struct PackReference { pub id: String, pub version: String, pub contract_version: String }
#[napi]
pub fn pack_reference(pack: PackReference) -> PackReference { pack }`
}`
    );
    const pkg = owner(name);
    const entry = { types: './index.d.ts', import: './index.js' };
    write(pkg + '/package.json', {
      name: '@anarchitects/' + name,
      version: '0.1.1',
      private: true,
      type: 'module',
      exports: {
        '.': entry,
        './native': entry,
        './wasm': './wasm.mjs',
        './package.json': './package.json',
      },
      ...(!first && {
        dependencies: { '@anarchitects/modeling-core': '0.1.1' },
      }),
    });
    write(
      pkg + '/bindings/wasm/entry.mjs',
      `export const browser = '${name}';`
    );
    write(
      pkg + '/types/index.d.ts',
      first
        ? 'export declare function createModelId(value:string): string;'
        : 'interface Reference { id:string; version:string; contractVersion:string }\nexport declare function packReference<T extends Reference>(pack:T): Reference;'
    );
    write(
      pkg + '/src/index.ts',
      `import {createRequire} from 'node:module';
if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('unsupported host');
const addon = createRequire(import.meta.url)('./${addon(name)}');
export const {${
        first ? 'createModelId' : 'packReference'
      },revision,bindingEdit} = addon;
export const loader = 1;`
    );
    write(pkg + '/tsconfig.json', {
      compilerOptions: {
        target: 'es2022',
        module: 'nodenext',
        types: ['node'],
        skipLibCheck: true,
      },
      include: ['src/index.ts'],
    });
  }
  // Change only the local workspace packages in the already provisioned lock.
  const lock = read(join(cargoFixture, 'Cargo.lock'));
  write('Cargo.lock', lock);
  cargo('metadata', '--offline', '--format-version', '1');
  const external = (text) =>
    text
      .split('[[package]]')
      .filter((block) => block.includes('source ='))
      .map((s) => s.trim());
  assert.deepEqual(external(read(join(root, 'Cargo.lock'))), external(lock));
}

function configure(ws, plugin, binding) {
  const { write } = ws;
  const members = {};
  for (const name of names) {
    const pkg = owner(name);
    const node = name + '-node';
    const wasm = name + '-wasm';
    const manifest = semantic(name) + '/Cargo.toml';
    const dependencies = deps(name).map((dep) => dep + '-rust');
    const stage = 'dist/staged/' + name;
    const out = (path) => '{workspaceRoot}/dist/' + path + '/' + name;
    members[manifest] = { projectName: name + '-rust' };
    members[binding(name) + '/Cargo.toml'] = {
      projectName: node,
      nodeApi: {
        packageJson: pkg + '/package.json',
        semanticManifest: manifest,
        native: {
          target: 'aarch64-apple-darwin',
          outputPath: 'dist/native/' + name,
          addon: addon(name),
          declarations: [pkg + '/types/index.d.ts'],
          localStage: { outputPath: stage },
        },
      },
    };
    write(semantic(name) + '/project.json', {
      name: name + '-rust',
      ...(!plugin &&
        name === meta && { implicitDependencies: [core + '-rust'] }),
    });
    write(binding(name) + '/project.json', {
      name: node,
      ...(!plugin && {
        implicitDependencies: dependencies,
        targets: {
          'node-build': {
            command: 'node owner.mjs explicit ' + name,
            cache: false,
            outputs: [out('staged'), out('cargo')],
          },
        },
      }),
    });
    write(pkg + '/bindings/wasm/project.json', {
      name: wasm,
      implicitDependencies: dependencies,
      targets: {
        'wasm-build': {
          command: 'node owner.mjs browser ' + name,
          cache: true,
          inputs: [
            '{projectRoot}/**/*',
            '^default',
            '{workspaceRoot}/owner.mjs',
          ],
          outputs: [out('browser')],
        },
      },
    });
    write(pkg + '/project.json', {
      name,
      implicitDependencies: [
        wasm,
        ...(plugin ? [] : [node]),
        ...(name === meta ? [core] : []),
      ],
      targets: {
        compile: {
          executor: '@nx/js:tsc',
          cache: false,
          outputs: [out('js')],
          options: {
            main: pkg + '/src/index.ts',
            rootDir: pkg + '/src',
            tsConfig: pkg + '/tsconfig.json',
            outputPath: 'dist/js/' + name,
            generatePackageJson: false,
          },
        },
        assemble: {
          command: 'node owner.mjs assemble ' + name,
          cache: false,
          dependsOn: [
            'compile',
            needs(wasm, 'wasm-build'),
            needs(node, plugin ? 'node-stage' : 'node-build'),
          ],
          outputs: [out('npm'), out('packs')],
        },
      },
    });
  }
  write('app/project.json', {
    name: 'app',
    implicitDependencies: names,
    targets: {
      smoke: {
        command: 'node consumer.mjs native',
        cache: false,
        dependsOn: names.map((name) => needs(name, 'assemble')),
      },
    },
  });
  write(
    'nx.json',
    plugin
      ? {
          plugins: [
            {
              plugin,
              options: { workspaceManifests: ['Cargo.toml'], members },
            },
          ],
        }
      : {}
  );
}

export function verifyModeling(ws, plugin, layout) {
  const { root, graph, write, affected, check, localGraph } = ws;
  const binding = (name) =>
    layout === 'nested'
      ? owner(name) + '/bindings/napi'
      : 'crates/' + name + '-node';
  const text = (file) => read(join(root, file));
  const digest = (file) =>
    createHash('sha256')
      .update(readFileSync(join(root, file)))
      .digest('hex');
  const app = (mode) =>
    execFileSync(process.execPath, ['consumer.mjs', mode], { cwd: root });
  function run(...args) {
    check([...args, '--parallel=4', '--output-style=static'], 0);
    const trace = ws.read('trace.json').filter((event) => event.ph === 'X');
    return (id) => {
      const task = trace.find((t) => t.name === id);
      assert(task, 'Missing task ' + id);
      return task;
    };
  }
  const smoke = (...args) => run('run', 'app:smoke', ...args);
  const select = (projects = names) =>
    run(
      'run-many',
      '-p',
      ...projects.map((name) => name + '-node'),
      '-t',
      'node-build'
    );
  const result = () => ws.read('consumer.json');
  sources(ws, binding);
  const lock = text('Cargo.lock');
  configure(ws, null, binding);
  const explicit = graph();
  const baseline = localGraph(explicit);
  const file = semantic(core) + '/src/lib.rs';
  const path = binding(meta) + '/src/lib.rs';
  const loader = owner(meta) + '/src/index.ts';
  const pkg = owner(meta) + '/package.json';
  const originals = [file, path, loader, pkg].map((source) => [
    source,
    text(source),
  ]);
  affected(file, Object.keys(baseline));
  app('old');
  smoke();
  const initial = result();
  assert.deepEqual(initial, {
    [core]: { revision: 1, loader: 1, edited: false, alias: false },
    [meta]: { revision: 1, loader: 1, edited: false, alias: false },
  });
  console.log(layout, 'verified explicit native baseline');
  configure(ws, plugin, binding);
  const actual = graph();
  assert.deepEqual(localGraph(actual), baseline);
  for (const name of names) {
    const node = actual.nodes[name + '-node'].data;
    assert.equal(node.root, binding(name));
    assert.equal(node.metadata.cargo.packageName, name + '-node');
    const api = node.metadata.nxRust.nodeApi;
    assert.deepEqual(api.semantic, {
      manifest: semantic(name) + '/Cargo.toml',
      project: name + '-rust',
      packageName: 'anarchitects-' + name,
      dependencyName: name.replaceAll('-', '_'),
      alias: name,
    });
    assert.equal(api.distribution.packageName, '@anarchitects/' + name);
    assert.equal(api.distribution.project, name);
    assert.equal(node.targets['node-build'].executor, plugin + ':cargo');
    assert.deepEqual(node.targets['node-build'].outputs, [
      '{workspaceRoot}/dist/native/' + name,
    ]);
  }
  const builds = select();
  const [a, b] = names.map((name) => builds(name + '-node:node-build'));
  assert(a.tid !== b.tid && a.ts < b.ts + b.dur && b.ts < a.ts + a.dur);
  // Select in one invocation, then consume the verified snapshot in another.
  const trace = smoke();
  app('negative');
  assert.deepEqual(result(), initial);
  for (const name of names) {
    const assemble = trace(name + ':assemble');
    for (const id of [
      name + '-node:node-stage',
      name + '-wasm:wasm-build',
      name + ':compile',
    ]) {
      const task = trace(id);
      assert(task.ts + task.dur <= assemble.ts, id);
    }
    assert(assemble.ts + assemble.dur <= trace('app:smoke').ts);
  }
  write(file, 'pub fn revision() -> u32 { 2 }');
  affected(file, Object.keys(baseline));
  const changed = select();
  for (const name of names) {
    const rust = changed(name + '-rust:cargo-build');
    assert(rust.ts + rust.dur <= changed(name + '-node:node-build').ts);
  }
  smoke();
  for (const name of names) assert.equal(result()[name].revision, 2);
  write(path, text(path) + '\n#[napi]\npub fn binding_edit() {}');
  affected(path, [meta + '-node', meta, 'app']);
  select([meta]);
  const edited = smoke();
  assert.equal(result()[meta].edited, true);
  const hit = (trace, id) =>
    assert.match(trace(id).args.status, /^local-cache/);
  hit(edited, core + '-node:node-stage-copy');
  for (const name of names) hit(edited, name + '-wasm:wasm-build');
  rmSync(join(root, 'dist/staged'), { recursive: true });
  const restored = smoke();
  for (const name of names) {
    hit(restored, name + '-node:node-stage-copy');
    const hash = digest('dist/native/' + name + '/' + addon(name));
    assert.equal(digest('dist/staged/' + name + '/' + addon(name)), hash);
    console.log(layout, name, addon(name), hash);
  }
  const pack = 'dist/packs/' + meta + '/anarchitects-' + meta + '-0.1.1.tgz';
  const before = digest(pack);
  write(loader, text(loader).replace('loader = 1', 'loader = 2'));
  affected(loader, [meta, 'app']);
  smoke();
  assert.equal(result()[meta].loader, 2);
  const after = digest(pack);
  assert.notEqual(after, before);
  const manifest = ws.read(pkg);
  manifest.exports['./alias'] = manifest.exports['.'];
  write(pkg, manifest);
  affected(pkg, [meta, 'app']);
  select([meta]);
  smoke();
  assert.equal(result()[meta].alias, true);
  assert.notEqual(digest(pack), after);
  for (const [source, content] of originals) write(source, content);
  configure(ws, null, binding);
  const restoredGraph = graph();
  assert.deepEqual(localGraph(restoredGraph), baseline);
  for (const name of names) {
    const binding = name + '-node';
    assert.deepEqual(
      restoredGraph.nodes[binding].data.targets,
      explicit.nodes[binding].data.targets
    );
  }
  smoke('--skipNxCache');
  assert.deepEqual(result(), initial);
  app('rollback');
  assert.equal(text('Cargo.lock'), lock);
  console.log(
    layout,
    'verified native-only cutover, restoration, edits and rollback'
  );
}
