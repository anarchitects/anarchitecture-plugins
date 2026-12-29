import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function verifyStagedBuilds(
  { root, write, cargo, check, graph, tasks, affected },
  plugin
) {
  const member = 'crates/engine';
  const dev = member + '/dist/native/dev';
  const release = member + '/dist/native/release';
  const probe = process.platform === 'win32' ? 'probe.exe' : 'probe';
  const library =
    process.platform === 'win32'
      ? 'engine.dll'
      : process.platform === 'darwin'
      ? 'libengine.dylib'
      : 'libengine.so';
  const stageBuilds = {
    dev: {
      outputPath: dev,
      features: ['extra'],
      artifacts: [
        { name: 'engine', kind: 'rlib' },
        { name: 'probe', kind: 'example' },
      ],
    },
    release: {
      outputPath: release,
      noDefaultFeatures: true,
      artifacts: [
        { name: 'engine', kind: 'cdylib' },
        { name: 'probe', kind: 'bin' },
      ],
    },
  };
  write('.gitignore', 'node_modules/\n.nx/\ntarget/\ndist/\n');
  write('nx.json', {
    plugins: [
      {
        plugin,
        options: { members: { [member + '/Cargo.toml']: { stageBuilds } } },
      },
    ],
  });
  write(
    'Cargo.toml',
    '[workspace]\nmembers = ["crates/engine"]\nresolver = "3"\n'
  );
  write(
    member + '/Cargo.toml',
    `[package]
name = "engine"
version = "0.1.0"
edition = "2024"
[lib]
crate-type = ["rlib", "cdylib"]
[features]
extra = []
default = ["extra"]
`
  );
  write(
    member + '/src/lib.rs',
    'pub fn enabled() -> bool { cfg!(feature="extra") }'
  );
  // Both are executables called probe. Only the selected Cargo target may win.
  for (const [dir, label] of [
    ['examples', 'example'],
    ['src/bin', 'binary'],
  ])
    write(
      member + '/' + dir + '/probe.rs',
      `fn main(){println!("${label} {}",engine::enabled());}`
    );
  write('consumer/project.json', {
    name: 'consumer',
    implicitDependencies: ['rust-engine'],
    targets: {
      consume: {
        command: 'node consumer/check.cjs',
        cache: false,
        dependsOn: ['^cargo-build', '^cargo-build-release'],
      },
    },
  });
  write(
    'consumer/check.cjs',
    `const assert = require('node:assert/strict');
const run = file => require('node:child_process').execFileSync('./'+file,{encoding:'utf8'}).trim();
assert.equal(run('${dev}/${probe}'),'example true');
assert.equal(run('${release}/${probe}'),'binary false');
require('node:fs').writeFileSync('consumed','ok');`
  );
  cargo('generate-lockfile', '--offline');
  const targets = graph().nodes['rust-engine'].data.targets;
  assert.equal(targets['cargo-build'].cache, false);
  assert.deepEqual(targets['cargo-build-release'].outputs, [
    '{workspaceRoot}/' + release,
  ]);
  assert(!existsSync(join(root, member, 'dist')));
  assert.deepEqual(tasks('consumer', 'consume')['consumer:consume'], [
    'rust-engine:cargo-build',
    'rust-engine:cargo-build-release',
  ]);
  affected(member + '/src/lib.rs', ['rust-engine', 'consumer']);
  const run = [
    'run',
    'consumer:consume',
    '--parallel=2',
    '--output-style=static',
  ];
  check(run, 0);
  assert(existsSync(join(root, 'consumed')));
  for (const [directory, file] of [
    [dev, 'libengine.rlib'],
    [release, library],
  ]) {
    assert.deepEqual(
      readdirSync(join(root, directory)).sort(),
      [probe, file].sort()
    );
    assert(statSync(join(root, directory, file)).size > 0);
  }
  write('consumed', 'pending');
  write(member + '/examples/probe.rs', 'compile_error!("failure control");');
  assert.match(check(run, 1), /failure control/);
  assert.equal(readFileSync(join(root, 'consumed'), 'utf8'), 'pending');
  assert(!existsSync(join(root, dev)));
  assert.equal(
    execFileSync(join(root, release, probe), { encoding: 'utf8' }).trim(),
    'binary false'
  );
  write(member + '/project.json', {
    name: 'rust-engine',
    targets: { 'cargo-build': { command: 'node --version' } },
  });
  check(['run', 'rust-engine:cargo-build'], 0);
  assert(!existsSync(join(root, dev)));
  console.log(
    'Verified fresh staged artifacts, parallel profiles, consumer, failure and explicit rollback'
  );
}
