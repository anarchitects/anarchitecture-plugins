import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { verifyCache } from './rust-wasm-cache.mjs';

const owner = 'packages/example';
const engine = owner + '/rust';
const native = owner + '/bindings/napi';
const dist = 'example-js';
const web = 'example-browser';
const node = 'example-node';
const text = (path) => readFileSync(path, 'utf8');
const fixture = (file) => join(import.meta.dirname, file);
const needs = (project, target) => ({ projects: [project], target });

function sources(ws, binding) {
  const { root, write } = ws;
  const copy = (from, to) =>
    cpSync(fixture(from), join(root, to), {
      recursive: true,
      filter: (file) => !file.endsWith('/target'),
    });
  copy('rust-wasm/rust', engine);
  copy('rust-wasm/bindings/wasm', binding);
  copy('rust-native/packages/first/native', native);
  copy('rust-wasm-browser/assemble.mjs', 'assemble.mjs');
  copy('rust-wasm-browser/serve.mjs', 'serve.mjs');
  write('.gitignore', 'node_modules/\n.nx/\ndist/\n');
  write(
    native + '/src/lib.rs',
    '#[napi_derive::napi]\npub fn answer(input: u32) -> u32 { engine::answer(input) }\n'
  );
  write(
    binding + '/Cargo.toml',
    text(join(root, binding, 'Cargo.toml')).replace(
      'engine = { path = "../../rust" }',
      'engine.workspace = true'
    )
  );
  bindingWorkspace(ws, [native, binding]);
}

function bindingWorkspace({ root, write, cargo }, bindings) {
  write(
    'Cargo.toml',
    `[workspace]
resolver = "3"
members = ${JSON.stringify([engine, ...bindings])}
[workspace.dependencies]
engine = { path = "${engine}" }
${text(fixture('rust-native/Cargo.toml'))
  .split('\n')
  .filter((s) => s.startsWith('napi'))
  .join('\n')}
`
  );
  // Reuse both locked registries. Only the local workspace members change.
  const packages = (lock) =>
    lock
      .split('[[package]]')
      .filter((s) => s.includes('source ='))
      .map((s) => s.trim());
  const external = [
    ...new Set(
      ['rust-native', 'rust-wasm'].flatMap((dir) =>
        packages(text(fixture(dir + '/Cargo.lock')))
      )
    ),
  ].sort();
  write(
    'Cargo.lock',
    'version = 4\n' + external.map((s) => '[[package]]\n' + s + '\n').join('')
  );
  cargo('metadata', '--offline', '--format-version', '1');
  assert.deepEqual(packages(text(join(root, 'Cargo.lock'))).sort(), external);
}

export function verifySharedBinding(ws, plugin) {
  const { root, write, read, graph, localGraph, check } = ws;
  const binding = owner + '/bindings/shared';
  const member = JSON.parse(
    text(join(root, 'node_modules', plugin, 'README.md'))
      .split('## Share one binding member')[1]
      .split('```json\n')[1]
      .split('\n```')[0]
  );
  write(member.nodeApi.packageJson, { name: '@sample/example' });
  write(owner + '/project.json', { name: dist });
  write(engine + '/Cargo.toml', text(fixture('rust-wasm/rust/Cargo.toml')));
  write(engine + '/src/lib.rs', text(fixture('rust-wasm/rust/src/lib.rs')));
  write(
    binding + '/Cargo.toml',
    text(fixture('rust-wasm/bindings/wasm/Cargo.toml')).replace(
      'wasm-bindgen =',
      `[target.'cfg(not(target_arch = "wasm32"))'.dependencies]
napi.workspace = true
napi-derive.workspace = true
[build-dependencies]
napi-build.workspace = true
[target.'cfg(target_arch = "wasm32")'.dependencies]
wasm-bindgen =`
    )
  );
  write(
    binding + '/build.rs',
    `fn main() {
    if std::env::var("CARGO_CFG_TARGET_ARCH").unwrap() != "wasm32" {
        napi_build::setup();
    }
}`
  );
  write(
    binding + '/src/lib.rs',
    `#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[cfg_attr(not(target_arch = "wasm32"), napi_derive::napi)]
pub fn answer(input: u32) -> u32 { engine::answer(input) }`
  );
  bindingWorkspace(ws, [binding]);
  const config = {
    plugins: [
      {
        plugin,
        options: {
          members: {
            [engine + '/Cargo.toml']: { projectName: 'semantic' },
            [binding + '/Cargo.toml']: member,
          },
        },
      },
    ],
  };
  write('nx.json', config);
  const project = member.projectName;
  const g = graph();
  const edges = localGraph(g);
  assert.deepEqual(edges[dist], [project]);
  assert.deepEqual(edges[project], ['semantic']);
  const lock = text(join(root, 'Cargo.lock'));
  write('dist/example/package.json', { type: 'module' });
  const addon = join(root, 'dist/example/native/example.node');
  const binary = join(root, 'dist/example/browser/example_web_bg.wasm');
  const run = (...tasks) =>
    check(
      [
        'run-many',
        '-p',
        project,
        '-t',
        ...tasks,
        '--parallel=2',
        '--output-style=static',
      ],
      0
    );
  run('node-build');
  assert(!existsSync(binary));
  const first = statSync(addon).mtimeMs;
  run('wasm-build');
  assert.equal(statSync(addon).mtimeMs, first);
  assert(existsSync(binary));
  const localStage = process.platform === 'darwin' && process.arch === 'arm64';
  if (localStage) {
    member.nodeApi.native.localStage = { outputPath: 'dist/example/restored' };
    write('nx.json', config);
  }
  run('node-build', 'wasm-build');
  const trace = read('trace.json');
  const [a, b] = ['node-build', 'wasm-build'].map((task) => {
    const event = trace.find(
      (e) => e.ph === 'X' && e.name === project + ':' + task
    );
    assert.equal(event.args.status, 'success');
    return event;
  });
  assert(
    a.tid !== b.tid && a.ts < b.ts + b.dur && b.ts < a.ts + a.dur,
    'Expected concurrent binding builds'
  );
  if (localStage) {
    const restored = join(root, 'dist/example/restored/example.node');
    const web = statSync(binary).mtimeMs;
    run('node-stage');
    rmSync(restored);
    run('node-stage');
    const copy = read('trace.json').find(
      (e) => e.ph === 'X' && e.name === project + ':node-stage-copy'
    );
    assert.equal(copy.args.status, 'local-cache');
    assert.deepEqual(readFileSync(restored), readFileSync(addon));
    assert.equal(statSync(binary).mtimeMs, web);
    console.log(
      'Verified local native restore leaves the WASM output untouched'
    );
  }
  execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import {createRequire} from 'node:module';
    import {readFileSync} from 'node:fs';
    import assert from 'node:assert/strict';
    import {initSync, answer} from './browser/example_web.js';
    initSync({module: readFileSync('./browser/example_web_bg.wasm')});
    const native = createRequire(import.meta.url)('./native/example.node');
    assert.equal(native.answer(41),42);
    assert.equal(answer(41),42);
  `,
    ],
    { cwd: join(root, 'dist/example') }
  );
  assert.equal(text(join(root, 'Cargo.lock')), lock);
  console.log(
    'Verified independent and parallel Node-API and WASM builds from one cdylib'
  );
}

function configure({ root, write }, plugin, binding) {
  const packageJson = owner + '/package.json';
  const members = {
    [engine + '/Cargo.toml']: { projectName: 'semantic' },
    [native + '/Cargo.toml']: {
      projectName: node,
      nodeApi: {
        packageJson,
        native: {
          features: ['selected'],
          noDefaultFeatures: true,
          outputPath: 'dist/native',
          addon: 'example.node',
          localStage: { outputPath: 'dist/staged/native' },
        },
      },
    },
    [binding + '/Cargo.toml']: {
      projectName: web,
      wasm: {
        packageJson,
        outputPath: 'dist/staged/browser',
        execution: { features: ['browser'], noDefaultFeatures: true },
      },
    },
  };
  write('nx.json', {
    plugins: [
      { plugin, options: { workspaceManifests: ['Cargo.toml'], members } },
      { plugin: '@nx/js/typescript', include: [owner + '/tsconfig.json'] },
      { plugin: '@nx/vite/plugin', include: ['app/vite.config.mjs'] },
    ],
  });
  write(packageJson, {
    name: '@sample/example',
    version: '1.0.0',
    type: 'module',
    exports: {
      '.': {
        types: './index.d.ts',
        browser: './loader.js',
        node: './native.cjs',
      },
    },
  });
  // Keep the installed guide executable without evaluating arbitrary Markdown.
  const guide = text(join(root, 'node_modules', plugin, 'README.md'))
    .split('### Load the binding in a browser')[1]
    .split('\n### ')[0];
  const loader = `import init, { answer } from './browser/example_web.js';

export async function initialize() {
  await init();
}
export { answer };`;
  const app = `const api = await import('@sample/example');
try {
  await api.initialize();
} catch {
  await api.initialize();
}
document.body.textContent = String(api.answer(41));`;
  assert.deepEqual(
    Array.from(guide.matchAll(/```js\n([\s\S]*?)\n```/g), (match) => match[1]),
    [loader, app],
    'Packed browser examples'
  );
  write(owner + '/loader.js', loader);
  write(
    owner + '/native.cjs',
    `const binding = require('./native/example.node');
exports.initialize = async () => {};
exports.answer = binding.answer;`
  );
  write(
    owner + '/index.d.ts',
    'export function initialize(): Promise<void>;\nexport function answer(value: number): number;\n'
  );
  write(owner + '/tsconfig.json', {
    compilerOptions: { types: [], skipLibCheck: false },
    files: ['index.d.ts'],
  });
  const assets = { dependentTasksOutputFiles: '**/*' };
  write(owner + '/project.json', {
    name: dist,
    targets: {
      assemble: {
        command: 'node assemble.mjs',
        cache: false,
        dependsOn: [
          'typecheck',
          needs(web, 'wasm-prepare'),
          needs(node, 'node-stage'),
        ],
        inputs: [
          'default',
          '{workspaceRoot}/assemble.mjs',
          { ...assets, transitive: true },
        ],
        outputs: [
          '{workspaceRoot}/dist/package',
          '{workspaceRoot}/dist/packs',
          '{workspaceRoot}/app/node_modules/@sample/example',
        ],
      },
    },
  });
  write('app/project.json', {
    name: 'app',
    implicitDependencies: [dist],
    targets: {
      build: {
        dependsOn: [needs(dist, 'assemble')],
        cache: false,
        inputs: ['default', assets],
      },
      'browser-test': {
        command: 'node serve.mjs',
        cache: false,
        dependsOn: ['build'],
        inputs: ['default', assets, '{workspaceRoot}/serve.mjs'],
      },
    },
  });
  write(
    'app/index.html',
    '<!doctype html><meta charset="utf-8"><body><script type="module" src="./main.js"></script>'
  );
  write(
    'app/main.js',
    `document.body.textContent = 'failed';
try {
  ${app}
} finally {
  await fetch('./result/' + document.body.textContent, {method:'POST'});
}`
  );
  write(
    'app/vite.config.mjs',
    `export default {base:'./',build:{
    target:'esnext',assetsInlineLimit:0,outDir:'../dist/app',emptyOutDir:true
  }};`
  );
  write('unrelated/project.json', {
    name: 'unrelated',
    targets: {
      'browser-test': { command: 'node unexpected.mjs' },
      'node-build': { command: 'node unexpected.mjs' },
    },
  });
  write('unexpected.mjs', 'throw Error("unexpected capability rebuild");');
}

export function verifyBrowser(ws, plugin, layout, cacheEnv) {
  const { root, graph, check, read, affected, write } = ws;
  const binding =
    layout === 'nested' ? owner + '/bindings/wasm' : 'bridges/web';
  sources(ws, binding);
  configure(ws, plugin, binding);
  if (cacheEnv) return verifyCache(ws, cacheEnv, binding);
  const local = graph();
  assert.match(
    local.nodes.app.data.targets.build.options.command,
    /vite build/
  );
  assert.deepEqual(ws.localGraph(local)[dist], [web, node]);
  assert.deepEqual(ws.localGraph(local).app, [dist]);
  const digest = (file) =>
    createHash('sha256')
      .update(readFileSync(join(root, file)))
      .digest('hex');
  const lock = digest('Cargo.lock');
  const hashes = {};
  const snapshot = 'dist/native/example.node';
  const nativeStamp = () => [
    digest(snapshot),
    statSync(join(root, snapshot)).mtimeMs,
  ];
  const downstream = [web, dist, 'app'];
  function run(args) {
    check([...args, '--output-style=static', '--skipNxCache'], 0);
    const trace = read('trace.json').filter((t) => t.ph === 'X');
    return (id) => {
      const tasks = trace.filter((t) => t.name === id);
      assert.equal(
        tasks.length,
        1,
        id + ' in ' + trace.map((t) => t.name).join(', ')
      );
      const [task] = tasks;
      assert.equal(task.args.status, 'success', id);
      return task;
    };
  }
  function build(name, file) {
    const last = name === 'semantic';
    const target = last ? 'browser-test' : 'build';
    const invoke = (project, task) =>
      file
        ? ['affected', '--files=' + file, '-t', task]
        : ['run', project + ':' + task];
    if (file)
      affected(file, last ? ['semantic', node, ...downstream] : downstream);
    // Let Nx select the producer, including the no-op for a web-only edit.
    const nativeTask = invoke(node, 'node-build');
    if (name === 'web') check(nativeTask, 0);
    else run(nativeTask)(node + ':node-build');
    const task = run(invoke('app', target));
    const sequence = [
      'semantic:cargo-build',
      web + ':wasm-build',
      web + ':wasm-prepare',
      dist + ':assemble',
      'app:build',
    ];
    if (last) sequence.push('app:browser-test');
    for (const [index, id] of sequence.entries()) {
      if (index === 0) continue;
      const previous = task(sequence[index - 1]);
      assert(previous.ts + previous.dur <= task(id).ts, 'Order before ' + id);
    }
    const sibling = task(node + ':node-stage');
    assert(sibling.ts + sibling.dur <= task(dist + ':assemble').ts);
    assert(!read('trace.json').some((t) => t.name === node + ':node-build'));
    hashes[name] = digest('dist/staged/browser/example_web_bg.wasm');
    assert.equal(digest('dist/package/native/example.node'), digest(snapshot));
    const nativeValue = execFileSync(
      process.execPath,
      ['-p', "String(require('@sample/example').answer(39))"],
      { cwd: join(root, 'app'), encoding: 'utf8' }
    );
    assert.equal(nativeValue.trim(), last ? '41' : '40');
    if (!last)
      cpSync(
        join(root, 'dist/app'),
        join(root, 'dist', name === 'web' ? 'web-edit' : 'baseline'),
        { recursive: true }
      );
    console.log(layout, name, sequence.join(' -> '), hashes[name]);
  }
  build('baseline');
  const before = nativeStamp();
  const edit = (file, from, to) => {
    const previous = text(join(root, file));
    assert(previous.includes(from));
    write(file, previous.replace(from, to));
    return file;
  };
  build(
    'web',
    edit(
      binding + '/src/lib.rs',
      'engine::answer(input)',
      'engine::answer(input) + 1'
    )
  );
  assert.deepEqual(nativeStamp(), before);
  build('semantic', edit(engine + '/src/lib.rs', 'input + 1', 'input + 2'));
  assert.notEqual(nativeStamp()[0], before[0]);
  assert.equal(new Set(Object.values(hashes)).size, 3);
  assert.deepEqual(read('browser.json').hashes, hashes);
  assert.equal(digest('Cargo.lock'), lock);
  console.log('Verified Safari', layout, read('browser.json'));
}
