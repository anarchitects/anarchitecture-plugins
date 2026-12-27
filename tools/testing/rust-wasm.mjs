import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmdirSync,
} from 'node:fs';
import { join } from 'node:path';

export function verifyWasm({ root, write, graph, check }, plugin, env) {
  const owner = 'packages/example';
  const binding = owner + '/bindings/wasm';
  const source = binding + '/src/lib.rs';
  const text = (path) => readFileSync(join(root, path), 'utf8');
  const wasm = JSON.parse(
    text('node_modules/' + plugin + '/README.md')
      .split('## Build and stage a browser WASM binding')[1]
      .split('```json\n')[1]
      .split('\n```')[0]
  );
  cpSync(join(import.meta.dirname, 'rust-wasm'), join(root, owner), {
    recursive: true,
    filter: (path) => !path.endsWith('/target'),
  });
  const original = text(source);
  const lock = text(owner + '/Cargo.lock');
  write(
    owner + '/.cargo/config.toml',
    '[env]\nEXAMPLE_CARGO_CONFIG = "nested"\n'
  );
  const member = { projectName: 'example-browser', wasm };
  const options = {
    workspaceManifests: [owner + '/Cargo.toml'],
    members: { [binding + '/Cargo.toml']: member },
  };
  const configure = () => write('nx.json', { plugins: [{ plugin, options }] });
  configure();
  write(wasm.packageJson, {
    name: '@sample/example',
    nx: { name: 'example-js' },
  });
  write(owner + '/project.json', {
    name: 'example-js',
    targets: {
      assemble: {
        command: 'node tools/assemble.mjs',
        cache: false,
        dependsOn: [{ projects: ['example-browser'], target: 'wasm-prepare' }],
        outputs: ['{workspaceRoot}/dist/assembled'],
      },
    },
  });
  write(
    'tools/assemble.mjs',
    `import { mkdirSync } from 'node:fs';
mkdirSync('dist/assembled');`
  );
  write('dist/example/package.json', { type: 'module' });
  write('dist/example/native/sibling.node', 'preserve');
  const targets = graph().nodes['example-browser'].data.targets;
  assert.equal(targets['wasm-build'].cache, false);
  assert.deepEqual(targets['wasm-build'].outputs, [
    '{workspaceRoot}/' + wasm.outputPath,
  ]);
  const assemble = ['run', 'example-js:assemble', '--output-style=static'];
  const test = ['run', 'example-browser:wasm-test', '--output-style=static'];
  const stage = join(root, wasm.outputPath);
  const marker = join(root, 'dist/assembled');
  function success() {
    check(assemble, 0);
    assert.deepEqual(readdirSync(stage).sort(), [
      'example_web.d.ts',
      'example_web.js',
      'example_web_bg.wasm',
      'example_web_bg.wasm.d.ts',
    ]);
    for (const suffix of ['.d.ts', '_bg.wasm.d.ts'])
      assert.match(text(wasm.outputPath + '/example_web' + suffix), /answer\b/);
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import assert from 'node:assert/strict';
      import { readFileSync } from 'node:fs';
      import { initSync, answer } from './example_web.js';
      initSync({ module: readFileSync('example_web_bg.wasm') });
      assert.equal(answer(41),42);
    `,
      ],
      { cwd: stage, env }
    );
    rmdirSync(marker);
  }
  function blocked(reason) {
    assert.match(check(assemble, 1), reason);
    assert(!existsSync(stage));
    assert(!existsSync(marker));
    assert(!existsSync(join(root, 'dist/example/.nx-rust-browser')));
  }
  assert.match(check(test, 0), /runs_on_host .*ok/);
  success();
  const cli = env.WASM_BINDGEN;
  env.WASM_BINDGEN = join(root, 'missing-tool');
  blocked(/expected wasm-bindgen 0\.2\.130/);
  env.WASM_BINDGEN = join(root, 'fake-tool');
  const fake = (version) => {
    write(
      'fake-tool',
      `#!/usr/bin/env node
if (process.argv[2] === '--version') console.log('wasm-bindgen ${version}');`
    );
    chmodSync(env.WASM_BINDGEN, 0o755);
  };
  fake('0.2.129');
  blocked(/Received wasm-bindgen 0\.2\.129/);
  wasm.execution.profile = 'dev';
  configure();
  fake('0.2.130');
  blocked(/Missing or empty wasm-bindgen output/);
  if (cli === undefined) delete env.WASM_BINDGEN;
  else env.WASM_BINDGEN = cli;
  write(source, 'compile_error!("intentional compile failure");');
  blocked(/intentional compile failure/);
  write(
    source,
    original + '\n#[test] fn fail() { panic!("intentional test failure"); }'
  );
  assert.match(check(test, 1), /intentional test failure/);
  write(source, original);
  success();
  wasm.rustTarget = 'wasm32-wasip1';
  configure();
  assert.match(check(['show', 'projects', '--verbose'], 1), /wasm.rustTarget/);
  delete wasm.rustTarget;
  delete wasm.execution;
  wasm.tasks = { producer: 'compile-web' };
  // Model an existing project script restoring its own known-good output.
  renameSync(stage, join(root, 'known-good'));
  env.WASM_BINDGEN = join(root, 'missing-tool');
  write(
    'tools/explicit.mjs',
    `import { renameSync } from 'node:fs';
renameSync('known-good', 'dist/example/browser');`
  );
  write(binding + '/project.json', {
    name: member.projectName,
    targets: {
      'compile-web': {
        command: 'node tools/explicit.mjs',
        cache: false,
        outputs: targets['wasm-build'].outputs,
      },
    },
  });
  configure();
  assert.deepEqual(
    graph().nodes[member.projectName].data.targets['wasm-build'].dependsOn,
    ['compile-web']
  );
  success();
  assert.equal(text('dist/example/native/sibling.node'), 'preserve');
  assert.equal(text(owner + '/Cargo.lock'), lock);
  assert(!existsSync(join(root, owner, 'target')));
  console.log(
    'Verified packed web generation, host tests, failure isolation and explicit producer rollback'
  );
}
