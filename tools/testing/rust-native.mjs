import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function verifyNative(ws, plugin, home) {
  const { root, write, read, graph, check } = ws;
  const registry = join(
    process.env.CARGO_HOME || join(homedir(), '.cargo'),
    'registry'
  );
  // Use only the already provisioned index and archives. Unpack into a
  // disposable home without inheriting user credentials or Cargo config.
  mkdirSync(join(home, 'registry'), { recursive: true });
  for (const dir of ['cache', 'index']) {
    symlinkSync(join(registry, dir), join(home, 'registry', dir), 'dir');
  }
  const members = {};
  const guide = readFileSync(
    join(root, 'node_modules', plugin, 'README.md'),
    'utf8'
  );
  const example = guide
    .split('## Build and stage a Node-API addon')[1]
    .split('```json\n')[1]
    .split('\n```')[0];
  const paths = ['packages/first/native', 'crates/second'];
  const options = { workspaceManifests: ['Cargo.toml'], members };
  // Provision once with cargo fetch --locked --manifest-path tools/testing/rust-native/Cargo.toml.
  // Never bring a local Cargo target directory into the disposable workspace.
  cpSync(join(import.meta.dirname, 'rust-native'), root, {
    recursive: true,
    filter: (source) => !source.endsWith('/target'),
  });
  const declarations = 'export declare function value(): number;\n';
  for (const [i, path] of paths.entries()) {
    const name = i ? 'second' : 'first';
    const owner = 'packages/' + name;
    write(owner + '/package.json', {
      name: '@sample/' + name,
      exports: { '.': './index.js' },
    });
    write(owner + '/project.json', { name: '@sample/' + name });
    write(
      owner + '/index.js',
      'throw new Error("Do not load the owner during a build")'
    );
    write(owner + '/types/index.d.ts', declarations);
    write(owner + '/types/unselected.d.ts', 'export {};');
    members[path + '/Cargo.toml'] = {
      projectName: name,
      nodeApi: {
        packageJson: owner + '/package.json',
        native: {
          ...JSON.parse(example.replaceAll('example', name)),
          profile: i ? 'release' : 'dev',
        },
      },
    };
  }
  write('wasm/project.json', {
    name: 'wasm',
    targets: {
      'node-prepare': {
        command: 'node sibling.cjs',
        outputs: ['{workspaceRoot}/dist/wasm'],
      },
    },
  });
  write(
    'sibling.cjs',
    "const fs=require('node:fs'); fs.mkdirSync('dist/wasm',{recursive:true}); fs.writeFileSync('dist/wasm/file','sibling')"
  );
  write('nx.json', { plugins: [{ plugin, options }] });
  const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8');
  const { nodes } = graph();
  for (const name of ['first', 'second']) {
    const task = nodes[name].data.targets['node-build'];
    assert.equal(task.cache, false);
    assert.deepEqual(task.outputs, ['{workspaceRoot}/dist/' + name]);
    assert(!existsSync(join(root, 'dist', name)));
  }
  check(
    [
      'run-many',
      '-p',
      'first',
      'second',
      'wasm',
      '-t',
      'node-prepare',
      '--parallel=3',
      '--output-style=static',
    ],
    0
  );
  const builds = read('trace.json').filter(
    (event) => event.ph === 'X' && event.name.endsWith(':node-build')
  );
  assert.deepEqual(builds.map((event) => event.name).sort(), [
    'first:node-build',
    'second:node-build',
  ]);
  const [a, b] = builds;
  assert(
    a.tid !== b.tid && a.ts < b.ts + b.dur && b.ts < a.ts + a.dur,
    'Expected the two uncached native builds to overlap'
  );
  const load = (name) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `const api=require('./dist/${name}/${name}.node'); console.log(JSON.stringify([api.value(), api.buildDir()]));`,
        ],
        { cwd: root, encoding: 'utf8' }
      )
    );
  const dirs = paths.map((path, i) => {
    const name = i ? 'second' : 'first';
    const [value, dir] = load(name);
    assert.equal(value, 40 + i);
    assert(
      dir.includes('/aarch64-apple-darwin/' + (i ? 'release' : 'debug') + '/')
    );
    assert(!existsSync(dir));
    assert.deepEqual(
      readdirSync(join(root, 'dist', name)).sort(),
      [name + '.node', 'index.d.ts'].sort()
    );
    assert.equal(
      readFileSync(join(root, 'dist', name, 'index.d.ts'), 'utf8'),
      declarations
    );
    assert(!existsSync(join(root, path, 'target')));
    assert.equal(
      read('packages/' + name + '/package.json').exports['.'],
      './index.js'
    );
    return dir.split('/aarch64-apple-darwin/')[0];
  });
  assert.notEqual(dirs[0], dirs[1]);
  assert.match(
    check(['run', 'first:node-test', '--output-style=static'], 0),
    /check_binding/
  );
  write('engine/src/lib.rs', 'pub fn value() -> u32 { 50 }');
  check(['run', 'first:node-build', '--output-style=static'], 0);
  assert.equal(load('first')[0], 50);
  write(
    paths[0] + '/src/lib.rs',
    'compile_error!("intentional native failure");'
  );
  assert.match(
    check(['run', 'first:node-build', '--output-style=static'], 1),
    /intentional native failure/
  );
  assert(!existsSync(join(root, 'dist/first')));
  assert.equal(load('second')[0], 41);
  assert.equal(readFileSync(join(root, 'dist/wasm/file'), 'utf8'), 'sibling');
  assert.equal(readFileSync(join(root, 'Cargo.lock'), 'utf8'), lock);
  assert(!existsSync(join(root, 'target')));
  console.log(
    'Verified real NAPI-RS generation, parallel dev/release addons, tests, replacement and failure isolation'
  );
}
