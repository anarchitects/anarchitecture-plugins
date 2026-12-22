import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';

export function provisionRegistry(home) {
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
}

export function verifyNative(ws, plugin, home, env) {
  const { root, write, read, graph, check } = ws;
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
          localStage: {
            outputPath: 'dist/staged/' + name,
            sharedInputs: ['shared.txt'],
          },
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
  write('shared.txt', 'first');
  write('.gitignore', 'node_modules/\n.nx/\ndist/\nignored.rs\n');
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
  const load = (name, prefix = '') =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          '-e',
          `const api=require('./dist/${prefix}${name}/${name}.node'); console.log(JSON.stringify([api.value(), api.buildDir()]));`,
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
      [name + '.node', 'index.d.ts', '.nx-rust.sha256'].sort()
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
  const staged = 'dist/staged';
  const names = ['first', 'second'];
  function hashes(name, prefix = 'dist') {
    return [name + '.node', 'index.d.ts'].map((file) =>
      createHash('sha256')
        .update(readFileSync(join(root, prefix, name, file)))
        .digest('hex')
    );
  }
  const baseline = names.map((name) => hashes(name));
  // Confirm the build inputs include ignored snapshots and exclude replay outputs.
  const report = JSON.parse(
    ws.nx('show', 'target', 'inputs', 'first:node-stage-copy', '--json')
  );
  for (const file of ['first.node', 'index.d.ts', '.nx-rust.sha256'])
    assert(report.files.includes('dist/first/' + file));
  assert(!report.files.some((file) => file.startsWith(staged + '/')));
  function replay(fresh, skipCache = false) {
    check(
      [
        'run-many',
        '-p',
        ...names,
        '-t',
        'node-stage',
        ...(skipCache ? ['--skipNxCache'] : []),
        '--parallel=2',
        '--output-style=static',
      ],
      0
    );
    const trace = read('trace.json').filter((event) => event.ph === 'X');
    assert.equal(trace.length, 6);
    for (const [i, name] of names.entries()) {
      const status = (target) =>
        trace.find((event) => event.name === name + ':' + target)?.args.status;
      assert.equal(status('node-stage-check'), 'success');
      assert.equal(status('node-stage'), 'success');
      const copy = status('node-stage-copy');
      if (fresh.includes(name)) assert.equal(copy, 'success');
      else assert.match(copy, /^local-cache(?:-kept-existing)?$/);
      assert.deepEqual(hashes(name, staged), baseline[i]);
      assert.deepEqual(load(name, 'staged/'), load(name));
      console.log('Verified', name, copy, baseline[i].join(' '));
    }
  }
  replay(names, true);
  replay(names);
  replay([]);
  for (const name of names) {
    for (const file of [name + '.node', 'index.d.ts']) {
      const path = join(root, staged, name, file);
      rmSync(path);
      assert(!existsSync(path));
    }
  }
  replay([]);
  rmSync(join(root, staged), { recursive: true });
  replay([]);
  function reject(file, mutate, reason) {
    const path = join(root, file);
    const original = readFileSync(path);
    writeFileSync(path, mutate(Buffer.from(original)));
    try {
      assert.match(failStage(), reason);
    } finally {
      writeFileSync(path, original);
    }
  }
  const change = (bytes) => Buffer.concat([bytes, Buffer.from('\n')]);
  const stale = /Changed native inputs/;
  function failStage() {
    const error = check(
      ['run', 'first:node-stage', '--output-style=static', '--verbose'],
      1
    );
    const trace = read('trace.json').filter((event) => event.ph === 'X');
    assert(
      !trace.some((event) => event.name === 'first:node-stage-copy'),
      'invalid snapshot reached cacheable copy'
    );
    assert(!existsSync(join(root, staged, 'first')));
    return error;
  }
  // Check a binding-only edit in isolation before touching shared files,
  // the global Nx configuration, compiler settings or the lockfile.
  write(paths[0] + '/ignored.rs', '// binding only');
  assert.match(failStage(), stale);
  check(['run', 'first:node-build', '--output-style=static'], 0);
  baseline[0] = hashes('first');
  replay(['first']);
  const deployment = env.MACOSX_DEPLOYMENT_TARGET;
  env.MACOSX_DEPLOYMENT_TARGET = deployment === '14.0' ? '14.1' : '14.0';
  assert.match(failStage(), stale);
  if (deployment) env.MACOSX_DEPLOYMENT_TARGET = deployment;
  else delete env.MACOSX_DEPLOYMENT_TARGET;
  env.RUSTFLAGS = '-C opt-level=1';
  assert.match(failStage(), /RUSTFLAGS/);
  delete env.RUSTFLAGS;
  reject('shared.txt', change, stale);
  reject(
    'nx.json',
    (bytes) => {
      const config = JSON.parse(bytes);
      config.plugins[0].options.members[
        paths[0] + '/Cargo.toml'
      ].nodeApi.native.profile = 'release';
      return JSON.stringify(config);
    },
    stale
  );
  reject('engine/src/lib.rs', change, stale);
  reject(paths[0] + '/build.rs', change, stale);
  reject('Cargo.lock', change, stale);
  reject(
    'packages/first/types/index.d.ts',
    change,
    /Changed native declaration/
  );
  reject(
    'dist/first/first.node',
    (bytes) => {
      bytes.writeUInt32LE(0x01000007, 4);
      return bytes;
    },
    /macOS ARM64/
  );
  reject('dist/first/first.node', change, stale);
  const registrySrc = join(home, 'registry/src');
  const macros = join(
    registrySrc,
    readdirSync(registrySrc)[0],
    'napi-derive-3.8.0/src/lib.rs'
  );
  reject(relative(root, macros), change, stale);
  console.log('Verified native snapshot invalidation and platform rejection');
  assert.match(
    check(['run', 'first:node-test', '--output-style=static'], 0),
    /check_binding/
  );
  write('engine/src/lib.rs', 'pub fn value() -> u32 { 50 }');
  check(['run', 'first:node-build', '--output-style=static'], 0);
  assert.equal(load('first')[0], 50);
  check(['run', 'first:node-stage', '--output-style=static'], 0);
  assert.equal(load('first', 'staged/')[0], 50);
  write(
    paths[0] + '/src/lib.rs',
    'compile_error!("intentional native failure");'
  );
  assert.match(
    check(['run', 'first:node-build', '--output-style=static'], 1),
    /intentional native failure/
  );
  assert(!existsSync(join(root, 'dist/first')));
  assert(!existsSync(join(root, staged, 'first')));
  assert.match(failStage(), /Missing or empty native input/);
  assert(!existsSync(join(root, staged, 'first')));
  assert.deepEqual(hashes('second', staged), baseline[1]);
  assert.equal(load('second')[0], 41);
  assert.equal(readFileSync(join(root, 'dist/wasm/file'), 'utf8'), 'sibling');
  assert.equal(readFileSync(join(root, 'Cargo.lock'), 'utf8'), lock);
  assert(!existsSync(join(root, 'target')));
  console.log(
    'Verified real NAPI-RS generation, parallel dev/release addons, tests, replacement and failure isolation'
  );
}
