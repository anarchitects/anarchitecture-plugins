import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const base = 'rust-modeling-core';
const model = 'rust-modeling-metamodel';
const probe = 'node-binding-reference';
const dev = 'cargo-build';
const release = 'cargo-build-release';
const test = 'cargo-test';
const command = 'sh tools/cargo/native.sh build modeling-metamodel dev';

function configure({ write, root }, core, meta) {
  const inputs = [
    'cargoSources',
    '^cargoSources',
    { runtime: 'sh tools/cargo/native.sh fingerprint' },
  ];
  const outputs = ['{projectRoot}/dist/native/dev'];
  const config = {
    namedInputs: {
      cargoSources: [
        '{projectRoot}/**/*',
        '!{projectRoot}/dist/**/*',
        '{workspaceRoot}/Cargo.toml',
        '{workspaceRoot}/Cargo.lock',
        '{workspaceRoot}/rust-toolchain.toml',
        '{workspaceRoot}/.cargo/config.toml',
        '{workspaceRoot}/tools/cargo/**/*',
        '{workspaceRoot}/nx.json',
      ],
    },
    targetDefaults: {
      'cargo-build': {
        cache: true,
        inputs,
        outputs,
        dependsOn: ['^cargo-build'],
      },
      [release]: {
        cache: true,
        inputs,
        outputs: ['{projectRoot}/dist/native/release'],
        dependsOn: ['^cargo-build-release'],
      },
    },
  };
  write('nx.json', config);
  const manifest = meta + '/Cargo.toml';
  write(
    manifest,
    readFileSync(join(root, manifest), 'utf8') +
      '\n[features]\ndefault = ["renamed"]\n'
  );
  write('.gitignore', 'node_modules/\n.nx/\ntmp/\ndist/\n');
  for (const id of ['modeling-core', 'modeling-metamodel']) {
    const dir = 'crates/' + id;
    const isMeta = dir === meta;
    write(dir + '/project.json', {
      name: isMeta ? model : base,
      tags: [isMeta ? 'type:metamodel' : 'type:core'],
      implicitDependencies: isMeta ? [base] : [],
      targets: {
        [dev]: { command: 'sh tools/cargo/native.sh build ' + id + ' dev' },
        [release]: {
          command: 'sh tools/cargo/native.sh build ' + id + ' release',
        },
        [test]: {
          command: 'sh tools/cargo/native.sh test ' + id + ' test',
          dependsOn: ['^cargo-build'],
          cache: true,
          inputs,
          outputs: [],
        },
        ...(isMeta
          ? {
              'cargo-check': {
                executor: 'nx:run-commands',
                options: {
                  command: 'node --version',
                  cwd: '.',
                  forwardAllArgs: false,
                },
                inputs: ['{projectRoot}/Cargo.toml'],
                outputs: [],
                cache: false,
                dependsOn: ['cargo-build'],
              },
            }
          : {}),
      },
    });
    write(dir + '/CHANGELOG.md', id + ' 0.0.0\n');
    write('packages/' + id + '/package.json', {
      name: '@anarchitects/' + id,
      version: '0.1.0',
      type: 'module',
      private: true,
    });
    write('packages/' + id + '/project.json', { name: id });
  }
  write(
    'packages/modeling-core/index.ts',
    'export const prefix: string = "modeling";'
  );
  write(
    'packages/modeling-metamodel/index.ts',
    'import { prefix } from "../modeling-core/index.ts"; export const expected: string = prefix + "-metamodel";'
  );
  write('tsconfig.json', {
    compilerOptions: {
      types: [],
      module: 'nodenext',
      target: 'es2022',
      allowImportingTsExtensions: true,
      noEmit: true,
    },
    include: ['packages/**/*.ts'],
  });
  write(
    meta + '/examples/binding_probe.rs',
    'fn main() { println!("{}", env!("CARGO_PKG_NAME")); }\n'
  );
  write(
    'tools/cargo/native.sh',
    `set -eu
if [ "$1" = fingerprint ]; then
  pwd -P
  rustc -vV
  cargo -vV
  cc --version
  ld -version_details
  xcrun --sdk macosx --show-sdk-version
  exit 0
fi
work="tmp/$2/$3"
mkdir -p "$work"
action=$1
package=$2
profile=$3
native() {
  env -i HOME="$HOME" PATH="$PATH" RUSTUP_AUTO_INSTALL=0 CARGO_HOME="$PWD/$work/home" \\
    cargo "$action" --frozen -p "$package" --profile "$profile" --target-dir "$work" "$@"
}
if [ "$1" = test ]; then
  native
  exit 0
fi
dir=debug
if [ "$3" = release ]; then dir=release; fi
out="crates/$2/dist/native/$3"
mkdir -p "$out"
if [ "$2" = modeling-metamodel ]; then
  native --lib --example binding_probe
  cp "$work/$dir/examples/binding_probe" "$out/"
else
  native --lib
fi
cp "$work/$dir/lib$(echo "$2" | tr - _).rlib" "$out/"
`
  );
  write('fixtures/reference/project.json', {
    name: probe,
    implicitDependencies: [model],
    targets: {
      'binding-check': {
        command:
          'node node_modules/typescript/bin/tsc -p tsconfig.json && node fixtures/reference/check.mts',
        cache: false,
        dependsOn: [{ projects: [model], target: dev }],
      },
    },
  });
  write(
    'fixtures/reference/check.mts',
    `import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { expected } from '../../packages/modeling-metamodel/index.ts';
import pkg from '../../packages/modeling-metamodel/package.json' with { type: 'json' };
const actual: string = execFileSync('./${meta}/dist/native/dev/binding_probe', {encoding:'utf8'}).trim();
assert.equal(actual, expected);
assert.equal(pkg.name, '@anarchitects/' + actual);
appendFileSync('checks.log', actual + '\\n');`
  );
  return { inputs, outputs };
}

export function verifyRollback(ws, plugin, core, meta) {
  const { root, write, read, graph, affected, tasks, check, localGraph } = ws;
  const { inputs, outputs } = configure(ws, core, meta);
  const paths = {
    [base]: core,
    [model]: meta,
    [probe]: 'fixtures/reference',
    'modeling-core': 'packages/modeling-core',
    'modeling-metamodel': 'packages/modeling-metamodel',
  };
  const expectedTasks = {
    [base + ':' + dev]: [],
    [base + ':' + release]: [],
    [base + ':' + test]: [],
    [model + ':' + dev]: [base + ':' + dev],
    [model + ':' + release]: [base + ':' + release],
    [model + ':' + test]: [base + ':' + dev],
    [probe + ':binding-check']: [model + ':' + dev],
  };
  const files = ['dev', 'release'].flatMap((profile) => [
    core + '/dist/native/' + profile + '/libmodeling_core.rlib',
    meta + '/dist/native/' + profile + '/libmodeling_metamodel.rlib',
    meta + '/dist/native/' + profile + '/binding_probe',
  ]);
  const bytes = (file) => readFileSync(join(root, file));
  const digest = (file) =>
    createHash('sha256').update(bytes(file)).digest('hex');
  const snapshot = () =>
    Object.fromEntries(
      [
        'Cargo.toml',
        'Cargo.lock',
        'nx.json',
        'package.json',
        'tsconfig.json',
        ...['crates', 'tools', 'packages', 'fixtures'].flatMap((dir) =>
          readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
            .filter((f) => f.isFile() && !f.parentPath.includes('/dist/'))
            .map((f) => join(f.parentPath, f.name).slice(root.length + 1))
        ),
      ].map((file) => [file, digest(file)])
    );
  function clean() {
    for (const dir of [core + '/dist', meta + '/dist', 'tmp'])
      rmSync(join(root, dir), { recursive: true, force: true });
  }
  let checks = 0;
  function run(phase, restore = false) {
    const output = check(
      [
        'run-many',
        '-t',
        dev,
        release,
        test,
        'binding-check',
        '--parallel=6',
        '--output-style=static',
        ...(phase === 'rollback' ? ['--skipNxCache'] : []),
      ],
      0
    );
    assert.match(output, /local_dependency .*ok/);
    const trace = read('trace.json').filter((e) => e.ph === 'X');
    assert.deepEqual(
      trace.map((e) => e.name).sort(),
      Object.keys(expectedTasks).sort()
    );
    for (const { name, args } of trace) {
      const cached =
        name.includes(':cargo-build') ||
        (phase === 'explicit' && name.endsWith(':cargo-test'));
      if (restore && cached) assert.match(args.status, /^local-cache/, name);
      else assert.equal(args.status, 'success', name);
    }
    assert.equal(
      bytes('checks.log').toString(),
      'modeling-metamodel\n'.repeat(++checks)
    );
    const hashes = files.map(digest);
    assert.notEqual(hashes[2], hashes[5]);
    console.log(
      'Verified split',
      phase,
      restore ? 'clean replay' : 'fresh',
      hashes.join(' ')
    );
    return hashes;
  }
  function verify(phase) {
    clean();
    const before = snapshot();
    const g = graph();
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(g.nodes).map(([name, node]) => [name, node.data.root])
      ),
      paths
    );
    assert.deepEqual(localGraph(g), {
      [base]: [],
      [model]: [base],
      [probe]: ['modeling-metamodel', model],
      'modeling-core': [],
      'modeling-metamodel': ['modeling-core'],
    });
    affected(core + '/src/lib.rs', [base, model, probe]);
    affected(meta + '/examples/binding_probe.rs', [model, probe]);
    affected('packages/modeling-core/index.ts', [
      'modeling-core',
      'modeling-metamodel',
      probe,
    ]);
    affected('README.md', []);
    assert.deepEqual(
      tasks(
        [base, model, probe].join(','),
        dev,
        release,
        test,
        'binding-check'
      ),
      expectedTasks
    );
    const data = g.nodes[model].data;
    assert.deepEqual(data.tags, ['type:metamodel']);
    const build = data.targets[dev];
    assert.equal(build.executor, 'nx:run-commands');
    assert.equal(build.options.command, command);
    assert.equal(build.options.commands, undefined);
    assert.equal(build.cache, true);
    assert.deepEqual(build.inputs, inputs);
    assert.deepEqual(build.outputs, outputs);
    for (const name of [base, model]) {
      const project = g.nodes[name].data;
      assert.equal(
        project.targets[test].executor,
        phase === 'inferred' ? plugin + ':cargo' : 'nx:run-commands'
      );
      assert.equal(Boolean(project.metadata?.nxRust), phase === 'inferred');
    }
    const hashes = run(phase);
    if (phase !== 'rollback') {
      clean();
      assert.deepEqual(run(phase, true), hashes);
      assert(!existsSync(join(root, 'tmp')));
    }
    assert.deepEqual(snapshot(), before);
    return g.nodes;
  }

  const original = snapshot();
  const explicit = verify('explicit');
  const configs = [
    'nx.json',
    core + '/project.json',
    meta + '/project.json',
  ].map((file) => [file, read(file)]);
  write('nx.json', { ...configs[0][1], plugins: [plugin] });
  assert.deepEqual(graph().nodes[model].data.implicitDependencies, [base]);
  for (const [file, project] of configs.slice(1)) {
    const targets = { ...project.targets };
    delete targets[test];
    write(file, { ...project, implicitDependencies: [], targets });
  }
  const inferred = verify('inferred');
  for (const name of Object.keys(paths)) {
    for (const [target, definition] of Object.entries(
      explicit[name].data.targets
    )) {
      if (target !== test)
        assert.deepEqual(
          inferred[name].data.targets[target],
          definition,
          name + ':' + target
        );
    }
  }
  for (const [file, config] of configs) write(file, config);
  assert.deepEqual(snapshot(), original);
  assert.deepEqual(verify('rollback'), explicit);
}
