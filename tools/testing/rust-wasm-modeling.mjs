import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

// Modeling #252 pins the source and both published tarballs. Never build
// against the moving development versions or execute a checkout's scripts.
const source = 'adb3749d2f6a024869f641574bf1b4a4a1a89535';
const archives = {
  'modeling-core':
    '964510af7ad479f5f81be01a0b7a7995da7796f3b431e06982abea22681dbdbf',
  'modeling-metamodel':
    'f2561b0730e47c1a0a7fb312f97e2682bb7bae68405e998cdad37caa73f15cb0',
};
const names = Object.keys(archives);
const hash = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const owner = (name) => 'packages/' + name;
const adapter = (name) => owner(name) + '/bindings/wasm';
const project = (name) => name + '-wasm';
const output = (name) => 'dist/comparison/' + name;
const fixture = (file) => join(import.meta.dirname, 'rust-wasm-modeling', file);

function prepare({ root, read, write }) {
  const { MODELING_REPO, MODELING_ARCHIVES } = process.env;
  assert(
    MODELING_REPO && MODELING_ARCHIVES,
    'Set MODELING_REPO and MODELING_ARCHIVES as described in CONTRIBUTING.md.'
  );
  const published = root + '-published';
  mkdirSync(published);
  for (const [name, sha] of Object.entries(archives)) {
    const file = join(published, name + '.tgz');
    copyFileSync(resolve(MODELING_ARCHIVES, name + '.tgz'), file);
    assert.equal(hash(file), sha, name);
  }
  const bytes = execFileSync(
    'git',
    [
      '-C',
      resolve(MODELING_REPO),
      'archive',
      source,
      'LICENSE',
      'NOTICE',
      'Cargo.toml',
      'Cargo.lock',
      'rust-toolchain.toml',
      '.cargo/config.toml',
      'bindings/portable',
      'bindings/wasm',
      'bindings/cargo-workspace.mjs',
      'nx.json',
      ...names.flatMap((name) =>
        [
          'package.json',
          'rust/Cargo.toml',
          'rust/src',
          'bindings/napi',
          'bindings/wasm',
        ].map((file) => owner(name) + '/' + file)
      ),
    ],
    { maxBuffer: 32 * 1024 * 1024 }
  );
  execFileSync('tar', ['-xf', '-'], { cwd: root, input: bytes });
  const { productManifests, semanticRustSources } = read('nx.json').namedInputs;
  const reference = { namedInputs: { productManifests, semanticRustSources } };
  const members = {};
  for (const name of names) {
    const dir = owner(name);
    write(dir + '/project.json', { name });
    write(dir + '/rust/project.json', { name: name + '-rust' });
    members[dir + '/bindings/napi/Cargo.toml'] = { enabled: false };
    members[adapter(name) + '/Cargo.toml'] = {
      wasm: {
        packageJson: dir + '/package.json',
        semanticManifest: dir + '/rust/Cargo.toml',
        outputPath: output(name),
        tasks: { build: 'compare-web' },
        execution: { profile: 'release' },
      },
    };
  }
  return { reference, members, published };
}

function build(ws, plugin, reference, members) {
  const { write, graph, check, read } = ws;
  const config = {
    ...reference,
    plugins: [
      { plugin, options: { workspaceManifests: ['Cargo.toml'], members } },
    ],
  };
  const core = members[adapter(names[0]) + '/Cargo.toml'].wasm;
  write('nx.json', config);
  const { nodes } = graph();
  for (const name of names) {
    const member = nodes[project(name)].data;
    const semantic = member.metadata.nxRust.wasm.semantic;
    assert.equal(semantic.packageName, 'anarchitects-' + name);
    assert.equal(semantic.alias, name);
    assert.equal(semantic.dependencyName, name.replaceAll('-', '_'));
    assert.equal(
      nodes[name + '-rust'].data.metadata.cargo.packageVersion,
      '0.0.2'
    );
    assert.equal(member.metadata.cargo.packageVersion, '0.0.0');
    assert.equal(member.targets['compare-web'].executor, plugin + ':cargo');
    assert.match(
      member.targets['wasm-build'].options.command,
      /bindings\/wasm\/build\.mjs/
    );
  }
  core.rustTarget = 'wasm32-wasip1';
  write('nx.json', config);
  assert.match(
    check(['show', 'project', project(names[0])], 1),
    /wasm.rustTarget must be wasm32-unknown-unknown/
  );
  delete core.rustTarget;
  write('nx.json', config);
  function run(target) {
    check(
      [
        'run-many',
        '-p',
        ...names.map(project),
        '-t',
        target,
        '--parallel=1',
        '--output-style=static',
      ],
      0
    );
    for (const name of names)
      assert(
        read('trace.json').some(
          (t) =>
            t.name === project(name) + ':' + target &&
            t.args.status === 'success'
        )
      );
  }
  run('wasm-prepare');
  return () => {
    write('nx.json', reference);
    const restored = graph().nodes;
    for (const name of names) {
      const tasks = restored[project(name)].data.targets;
      assert(!tasks['compare-web']);
      assert.deepEqual(
        tasks['wasm-build'].options,
        nodes[project(name)].data.targets['wasm-build'].options
      );
    }
    run('wasm-build');
  };
}

// The owner supplies the public interface, declarations and adjacent assets.
// Only replace the two private backend files in the disposable package.
function assemble(root, published, explicit) {
  const packs = root + (explicit ? '-explicit' : '-candidate');
  mkdirSync(packs);
  for (const name of names) {
    const stage = join(packs, name);
    mkdirSync(stage);
    execFileSync('tar', [
      '-xf',
      join(published, name + '.tgz'),
      '--strip-components=1',
      '-C',
      stage,
    ]);
    const dir = join(stage, 'wasm');
    const base = explicit ? 'backend' : project(name).replaceAll('-', '_');
    const from = explicit
      ? join(root, 'dist/wasm-bindings', name)
      : join(root, output(name));
    const glue = readFileSync(
      join(from, base + (explicit ? '.mjs' : '.js')),
      'utf8'
    );
    // Keep the module's actual import namespace. Only the asset URL changes.
    const binary = base + '_bg.wasm';
    assert(glue.includes(binary));
    writeFileSync(
      join(dir, 'backend.mjs'),
      glue.replaceAll(binary, 'backend_bg.wasm')
    );
    copyFileSync(join(from, binary), join(dir, 'backend_bg.wasm'));
    if (explicit) {
      for (const file of readdirSync(dir))
        if (!file.startsWith('backend'))
          assert.equal(hash(join(from, file)), hash(join(dir, file)), file);
    }
    const [info] = JSON.parse(
      execFileSync(
        'npm',
        [
          'pack',
          '--json',
          '--offline',
          '--ignore-scripts',
          '--pack-destination',
          packs,
        ],
        { cwd: stage, encoding: 'utf8' }
      )
    );
    assert.equal(info.name, '@anarchitects/' + name);
    assert.equal(info.version, '0.1.1');
    copyFileSync(join(packs, info.filename), join(packs, name + '.tgz'));
  }
  return packs;
}

export function verifyModelingBrowser(ws, plugin) {
  const { root } = ws;
  const { reference, members, published } = prepare(ws);
  const lock = hash(join(root, 'Cargo.lock'));
  const rollback = build(ws, plugin, reference, members);
  const candidate = assemble(root, published, false);
  const app = root + '-app';
  mkdirSync(app);
  for (const file of ['index.html', 'main.js', 'vite.config.mjs'])
    copyFileSync(fixture(file), join(app, file));
  const bin = root + '-bin';
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
  const npm = realpathSync(
    execFileSync('/usr/bin/which', ['npm'], { encoding: 'utf8' }).trim()
  );
  const vite = join(root, 'node_modules/vite/bin/vite.js');
  const consume = (mode, dir) =>
    execFileSync(
      process.execPath,
      [fixture('consumer.mjs'), mode, dir, npm, vite],
      {
        cwd: app,
        env: { PATH: bin, HOME: process.env.HOME },
        stdio: 'inherit',
      }
    );
  consume('baseline', published);
  consume('candidate', candidate);
  rollback();
  consume('explicit', assemble(root, published, true));
  consume('restore', published);
  assert.equal(hash(join(root, 'Cargo.lock')), lock);
  console.log('Verified Modeling browser comparison and rollback', source);
}
