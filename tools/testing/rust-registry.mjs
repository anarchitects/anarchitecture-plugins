import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

// Never mutate the provisioned registry. Only the disposable archive copies
// and this fixture's extracted sources participate in the damage controls.
export function verifyRegistry(
  { root, write, read, cargo, check },
  plugin,
  env
) {
  const path = (file) => join(root, file);
  const bytes = (file) => readFileSync(path(file));
  cpSync(join(import.meta.dirname, 'rust-native'), root, {
    recursive: true,
    filter: (f) => !f.endsWith('/target'),
  });
  const provisioned = join(env.CARGO_HOME, 'registry');
  env.CARGO_HOME = root + '-home';
  const registry = join(env.CARGO_HOME, 'registry');
  mkdirSync(registry, { recursive: true });
  symlinkSync(join(provisioned, 'index'), join(registry, 'index'), 'dir');
  const lock = bytes('Cargo.lock').toString();
  const archives = [
    ...lock.matchAll(
      /name = "([^"]+)"\nversion = "([^"]+)"\nsource = "registry/g
    ),
  ].map(([, name, v]) => name + '-' + v + '.crate');
  const samples = [];
  for (const index of readdirSync(join(provisioned, 'cache'))) {
    const dir = join(registry, 'cache', index);
    mkdirSync(dir, { recursive: true });
    for (const file of archives) {
      const src = join(provisioned, 'cache', index, file);
      if (!existsSync(src)) continue;
      copyFileSync(src, join(dir, file));
      if (file.startsWith('unicode-ident-')) samples.push({ index, file });
    }
  }
  const adapter = 'packages/first/native';
  const lib = 'engine/dist/release/libengine.rlib';
  const addon = 'dist/native/first.node';
  const source = 'engine/src/lib.rs';
  const script = adapter + '/build.rs';
  const setup = 'fn main() { napi_build::setup(); }';
  write(script, setup);
  write(
    adapter + '/src/lib.rs',
    '#[napi_derive::napi] pub fn value() -> u32 { engine::value() }'
  );
  write(
    'engine/Cargo.toml',
    bytes('engine/Cargo.toml') + '\n[dependencies]\nunicode-ident = "1"\n'
  );
  write(
    source,
    "pub fn value() -> u32 { 40 + unicode_ident::is_xid_start('a') as u32 }"
  );
  // Resolve the added edge to an existing locked crate before running Nx.
  cargo(
    'metadata',
    '--offline',
    '--format-version',
    '1',
    '--filter-platform',
    'aarch64-apple-darwin'
  );
  const { index, file } =
    samples.find(({ index, file }) =>
      existsSync(join(registry, 'src', index, file.slice(0, -6), 'src/lib.rs'))
    ) ?? {};
  assert(
    index && file,
    'Missing the provisioned unicode-ident fixture dependency'
  );
  const archive = join(registry, 'cache', index, file);
  const original = readFileSync(archive);
  const extracted = join(
    registry,
    'src',
    index,
    file.slice(0, -6),
    'src/lib.rs'
  );
  assert(existsSync(extracted));
  writeFileSync(extracted, 'compile_error!("shared source used");');
  const library = {
    localCache: { reviewedRegistry: 'inspect' },
    outputPath: 'engine/dist/release',
    artifacts: [{ kind: 'rlib', name: 'engine' }],
  };
  const native = {
    localCache: { reviewedRegistry: 'inspect' },
    profile: 'release',
    outputPath: 'dist/native',
    addon: 'first.node',
    declarations: ['packages/first/index.d.ts'],
    noDefaultFeatures: true,
  };
  const members = {
    'engine/Cargo.toml': {
      projectName: 'engine',
      stageBuilds: { release: library },
    },
    [adapter + '/Cargo.toml']: {
      projectName: 'adapter',
      nodeApi: { packageJson: 'packages/first/package.json', native },
    },
  };
  write(
    'packages/first/index.d.ts',
    'export declare function value(): number;'
  );
  write('packages/first/package.json', { name: '@sample/first' });
  write(
    'consume.cjs',
    `require('node:assert/strict').equal(require('./${addon}').value(),41);`
  );
  write('packages/first/project.json', {
    name: '@sample/first',
    targets: {
      consume: {
        command: 'node consume.cjs',
        cache: false,
        dependsOn: ['^node-prepare'],
      },
    },
  });
  const configure = () =>
    write('nx.json', {
      plugins: [
        { plugin, options: { workspaceManifests: ['Cargo.toml'], members } },
      ],
    });
  configure();
  const builds = ['engine:cargo-build-release', 'adapter:node-build'];
  const command = ['run', '@sample/first:consume', '--output-style=static'];
  for (const [i, plan] of [library, native].entries()) {
    const output = check(
      ['run', builds[i] + '-check', '--output-style=static'],
      1
    );
    const digest = /reviewedRegistry: ([a-f0-9]{64})/.exec(output);
    assert(digest, output);
    if (i) assert.match(output, /napi-derive@.*local build.rs/);
    plan.localCache.reviewedRegistry = digest[1];
    configure();
  }
  function run(hit) {
    check(command, 0);
    const trace = read('trace.json').filter((e) => e.ph === 'X');
    const status = (id) => trace.find((e) => e.name === id)?.args.status;
    for (const id of builds) {
      assert.match(status(id + '-compile'), hit ? /^local-cache/ : /^success$/);
      assert.equal(status(id + '-check'), 'success');
      assert.equal(status(id), 'success');
    }
    assert.equal(status('@sample/first:consume'), 'success');
    return [lib, addon, 'dist/native/index.d.ts'].map((f) =>
      createHash('sha256').update(bytes(f)).digest('hex')
    );
  }
  const cold = run(false);
  for (const dir of ['engine/dist', 'dist'])
    rmSync(path(dir), { recursive: true });
  assert.deepEqual(run(true), cold);
  write('dist/native-compiled/first.node', 'corrupt');
  assert.match(
    check(
      [
        'run-many',
        '-p',
        'adapter',
        '-t',
        'node-build',
        '--excludeTaskDependencies',
        '--output-style=static',
      ],
      1
    ),
    /nodeApi.native digest mismatch/
  );
  assert(!existsSync(path(addon)));
  assert.deepEqual(run(true), cold);
  assert.match(
    execFileSync('otool', ['-D', path(addon)], { encoding: 'utf8' }),
    /@rpath\/first.node/
  );
  write(script, setup + '\n// changed');
  assert.match(check(command, 1), /reviewedRegistry:/);
  assert(!existsSync(path(addon)));
  write(script, setup);
  writeFileSync(archive, 'damaged');
  assert.match(check(command, 1), /unicode-ident|checksum|archive/);
  assert(
    !read('trace.json').some((e) => e.ph === 'X' && e.name.endsWith('-compile'))
  );
  assert(!existsSync(path(lib)));
  writeFileSync(archive, original);
  assert.deepEqual(run(true), cold);
  write(source, bytes(source) + '\n// local input');
  run(false);
  console.log(
    'Verified isolated registry compilation, clean restore, native consumer and changed inputs'
  );
}
