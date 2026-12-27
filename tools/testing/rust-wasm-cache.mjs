import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const web = 'example-browser:wasm-build';
const generate = web + '-generate';
const assemble = 'example-js:assemble';
const native = 'example-node:node-stage-copy';
const owner = 'packages/example';
const output = 'dist/staged/browser';
const installed = 'app/node_modules/@sample/example';

export function verifyCache({ root, read, write, check }, env, binding) {
  const path = (file) => join(root, file);
  const text = (file) => readFileSync(path(file), 'utf8');
  const digest = (file) =>
    createHash('sha256')
      .update(readFileSync(path(file)))
      .digest('hex');
  // Observe real compiler invocations without changing Cargo's arguments.
  const cargo = execFileSync('/usr/bin/which', ['cargo'], {
    env,
    encoding: 'utf8',
  }).trim();
  write(
    'observe/cargo',
    `#!/bin/sh
if [ "$1" = build ]; then
  printf '%s\t%s\n' "$CARGO_TARGET_DIR" "$*" >> "${path('scratch.log')}"
fi
exec "${cargo}" "$@"
`
  );
  chmodSync(path('observe/cargo'), 0o755);
  env.PATH = path('observe') + ':' + env.PATH;
  const config = read('nx.json');
  const options =
    config.plugins[0].options.members[binding + '/Cargo.toml'].wasm;
  const manifest = binding + '/Cargo.toml';
  write(
    manifest,
    text(manifest).replace('browser = []', 'browser = []\nextra = []')
  );
  const pkg = read(owner + '/project.json');
  const app = read('app/project.json');
  for (const task of [pkg.targets.assemble, app.targets.build]) {
    task.cache = true;
    task.inputs.push(
      '{workspaceRoot}/yarn.lock',
      { runtime: 'node -v' },
      { runtime: 'npm -v' }
    );
  }
  const unrelated = read('unrelated/project.json');
  unrelated.targets.asset = {
    command:
      "node -e \"require('node:fs').copyFileSync('unrelated/source','unrelated/result')\"",
    cache: true,
    inputs: ['{projectRoot}/source'],
    outputs: ['{projectRoot}/result'],
  };
  write('unrelated/source', 'independent');
  write('unrelated/project.json', unrelated);
  app.targets.build.dependsOn.push({
    projects: ['unrelated'],
    target: 'asset',
  });
  app.targets['browser-test'].command += ' --restored';
  write(owner + '/project.json', pkg);
  write('app/project.json', app);
  const run = (...args) => {
    check([...args, '--output-style=static'], 0);
    const trace = read('trace.json').filter((t) => t.ph === 'X');
    console.log(
      args.join(' '),
      trace.map((t) => t.name + '=' + t.args.status).join(' ')
    );
    return (id, hit = false) => {
      const tasks = trace.filter((t) => t.name === id);
      assert.equal(tasks.length, 1, id);
      assert.match(
        tasks[0].args.status,
        hit ? /^local-cache/ : /^success$/,
        id
      );
      return tasks[0];
    };
  };
  const directories = [
    'dist/staged/native',
    output,
    'dist/package',
    'dist/packs',
    installed,
    'dist/app',
  ];
  const snapshot = (dirs) =>
    Object.fromEntries(
      dirs.flatMap((dir) =>
        readdirSync(path(dir), { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => {
            const file = join(entry.parentPath, entry.name).slice(
              root.length + 1
            );
            return [file, digest(file)];
          })
      )
    );
  const clean = (dirs) => {
    for (const dir of dirs) {
      rmSync(path(dir), { recursive: true, force: true });
      assert(!existsSync(path(dir)));
    }
  };
  const parallel = run(
    'run-many',
    '-p',
    'example-node',
    'example-browser',
    '-t',
    'node-build',
    'wasm-build',
    '--parallel=2',
    '--skipNxCache'
  );
  const addon = parallel('example-node:node-build');
  const browser = parallel(web);
  assert(
    Math.max(addon.ts, browser.ts) <
      Math.min(addon.ts + addon.dur, browser.ts + browser.dur)
  );
  const scratch = text('scratch.log')
    .trim()
    .split('\n')
    .map((line) => line.split('\t'));
  assert(
    scratch.some(([, args]) => args.includes('--target wasm32-unknown-unknown'))
  );
  assert(
    scratch.some(([, args]) => args.includes('--target aarch64-apple-darwin'))
  );
  assert.equal(new Set(scratch.map(([dir]) => dir)).size, scratch.length);
  for (const [dir] of scratch) assert(dir && !existsSync(dir));
  const original = digest('dist/native/example.node');
  run('run', 'app:build', '--skipNxCache')(web);
  const baseline = snapshot(directories);
  clean(directories);
  options.execution.localCache = true;
  write('nx.json', config);
  const fill = run('run', 'app:build');
  for (const id of [generate, web, assemble, native, 'app:build']) fill(id);
  assert.deepEqual(snapshot(directories), baseline);
  const all = [...directories, output + '-generated', output + '-inputs'];
  const filled = snapshot(all);
  clean([...all, 'unrelated/result']);
  const restore = run('run', 'app:browser-test');
  for (const id of [generate, assemble, native, 'app:build']) restore(id, true);
  for (const id of [web + '-check', web, 'app:browser-test']) restore(id);
  restore('unrelated:asset', true);
  assert.equal(text('unrelated/result'), 'independent');
  assert.deepEqual(snapshot(all), filled);
  assert.equal(
    read('browser.json').hashes.baseline,
    digest(output + '/example_web_bg.wasm')
  );
  console.log(
    'Verified clean restore',
    Object.keys(filled).length,
    read('browser.json')
  );
  // Simulate damage after Nx restores the producer. Run only the public
  // verifier so the prerequisite cannot replace the corrupted test file.
  for (const name of [
    'example_web.js',
    'example_web.d.ts',
    'example_web_bg.wasm',
  ]) {
    const file = output + '-generated/' + name;
    const bytes = readFileSync(path(file));
    write(file, 'corrupt');
    assert.match(
      check(
        [
          'run-many',
          '-p',
          'example-browser',
          '-t',
          'wasm-build',
          '--excludeTaskDependencies',
          '--output-style=static',
        ],
        1
      ),
      /WASM digest mismatch/
    );
    assert(!existsSync(path(output)));
    writeFileSync(path(file), bytes);
  }
  // Consumer and distribution edits leave both private producers reusable.
  for (const [file, change] of [
    [owner + '/loader.js', '\nexport const revision = 2;\n'],
    [owner + '/index.d.ts', '\nexport declare const revision: number;\n'],
    ['app/main.js', "\ndocument.title = 'edited';\n"],
    ['app/index.html', '\n<footer>edited</footer>'],
  ]) {
    write(file, text(file) + change);
    const task = run('run', 'app:build');
    task(generate, true);
    task(native, true);
    task('unrelated:asset', true);
    task(assemble, file.startsWith('app/'));
    task('app:build');
  }
  const input = output + '-inputs/key.txt';
  const baseKey = text(input);
  const source = binding + '/src/lib.rs';
  const originalSource = text(source);
  write(
    source,
    originalSource + '\n#[wasm_bindgen]\npub fn revision() -> u32 { 2 }\n'
  );
  const changed = run('run', 'app:build');
  changed(generate);
  changed(assemble);
  changed('app:build');
  changed(native, true);
  changed('unrelated:asset', true);
  for (const file of [
    'example_web_bg.wasm',
    'example_web.js',
    'example_web.d.ts',
  ]) {
    assert.notEqual(digest(output + '/' + file), baseline[output + '/' + file]);
    assert.equal(
      digest(installed + '/browser/' + file),
      digest(output + '/' + file)
    );
  }
  write(source, originalSource);

  // Exercise each independent input at the uncached boundary. No need to
  // recompile the full dependency tree for every digest comparison.
  function different(label) {
    run('run', web + '-check')(web + '-check');
    assert.notEqual(text(input), baseKey, label);
  }
  for (const file of [
    owner + '/rust/src/lib.rs',
    manifest,
    'Cargo.toml',
    'Cargo.lock',
  ]) {
    const old = text(file);
    write(
      file,
      old + (file.endsWith('.rs') ? '\n// semantic edit' : '\n# edit')
    );
    different(file);
    write(file, old);
  }
  write('.cargo/config.toml', '[net]\noffline = true\n');
  different('Cargo config');
  clean(['.cargo/config.toml']);
  options.execution.features.push('extra');
  write('nx.json', config);
  different('features');
  options.execution.features.pop();
  options.execution.profile = 'release';
  write('nx.json', config);
  different('profile');
  delete options.execution.profile;
  write('nx.json', config);
  const target = env.MACOSX_DEPLOYMENT_TARGET;
  env.MACOSX_DEPLOYMENT_TARGET = target === '14.0' ? '15.0' : '14.0';
  different('deployment target');
  if (target === undefined) delete env.MACOSX_DEPLOYMENT_TARGET;
  else env.MACOSX_DEPLOYMENT_TARGET = target;
  const compiler = execFileSync('/usr/bin/which', ['rustc'], {
    env,
    encoding: 'utf8',
  }).trim();
  write(
    'observe/rustc',
    `#!/bin/sh
"${compiler}" "$@" || exit $?
if [ "$1" = "-vV" ]; then echo "revision: test"; fi
`
  );
  chmodSync(path('observe/rustc'), 0o755);
  different('rustc version');
  clean(['observe/rustc']);
  const tool = env.WASM_BINDGEN;
  write('observe/generator', '#!/bin/sh\necho wasm-bindgen 0.0.0\n');
  chmodSync(path('observe/generator'), 0o755);
  env.WASM_BINDGEN = path('observe/generator');
  const fail = (pattern) =>
    assert.match(check(['run', web, '--output-style=static'], 1), pattern);
  fail(/Expected wasm-bindgen/);
  if (tool === undefined) delete env.WASM_BINDGEN;
  else env.WASM_BINDGEN = tool;
  env.RUSTFLAGS = '-C opt-level=1';
  fail(/Uncontrolled compiler setting/);
  delete env.RUSTFLAGS;
  run('run', web)(generate, true);
  assert.equal(text(input), baseKey);
  write(source, originalSource + '\ncompile_error!("failure isolation");\n');
  fail(/failure isolation/);
  for (const dir of [
    output,
    output + '-generated',
    'dist/staged/.nx-rust-browser-generated',
  ])
    assert(!existsSync(path(dir)), dir);
  for (const line of text('scratch.log').trim().split('\n'))
    assert(!existsSync(line.split('\t')[0]));
  assert.equal(digest('dist/native/example.node'), original);
  assert.equal(text('unrelated/result'), 'independent');
  console.log(
    'Verified WASM input changes, parallel isolation and failure cleanup'
  );
}
