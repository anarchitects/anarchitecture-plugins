import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

const workspace = "native team's work";
const member = workspace + '/packages/deep/engine';
const source = member + '/src/lib.rs';
const triple = 'aarch64-apple-darwin';

function fixture(write, plugin) {
  write(
    workspace + '/Cargo.toml',
    `[workspace]
resolver = "3"
members = ["wrong", "support", "packages/deep/engine"]
default-members = ["wrong"]
`
  );
  for (const [dir, name] of [
    ['wrong', 'semantic'],
    ['support', 'native-support'],
    ['packages/deep/engine', 'native-engine'],
  ]) {
    write(
      workspace + '/' + dir + '/Cargo.toml',
      `[package]
name = "${name}"
version = "1.2.3"
edition = "2024"
` +
        (name === 'native-engine'
          ? `
[dependencies]
alias = { package = "native-support", path = "../../../support" }
[features]
default = ["unwanted"]
unwanted = []
first = []
second = []
`
          : '')
    );
  }
  write(
    workspace + '/wrong/src/lib.rs',
    'compile_error!("wrong member");\npub fn badly_formatted(){}\n'
  );
  write(workspace + '/support/src/lib.rs', 'pub fn value() -> u32 { 42 }\n');
  write(
    source,
    `#[cfg(any(feature = "unwanted", not(all(feature = "first", feature = "second"))))]
compile_error!("wrong feature selection");

#[test]
fn selected_engine() {
    assert_eq!(value(), 42);
}

pub fn value() -> u32 {
    alias::value()
}
`
  );
  const options = {
    features: ['first', 'second'],
    noDefaultFeatures: true,
    target: triple,
  };
  write('nx.json', {
    plugins: [
      {
        plugin,
        include: [workspace + '/**/Cargo.toml'],
        options: {
          isolateDiscovery: true,
          workspaceManifests: [workspace + '/Cargo.toml'],
          members: {
            [member + '/Cargo.toml']: { projectName: 'semantic' },
            [workspace + '/support/Cargo.toml']: {
              targetNames: {
                build: 'support-dev',
                buildRelease: 'support-release',
              },
            },
          },
        },
      },
    ],
    targetDefaults: Object.fromEntries(
      [
        'cargo-build',
        'cargo-build-release',
        'cargo-check',
        'cargo-test',
        'cargo-lint',
      ].map((target) => [target, { options }])
    ),
  });
}

// Log only top-level task arguments, then hand the invocation to the real tool.
function probes(root, write) {
  write(
    'probe/cargo',
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const env = process.env;
if (['build','check','test','clippy','fmt'].includes(args[0])) {
  fs.appendFileSync(env.TASK_LOG, JSON.stringify({
    args, cwd: process.cwd(), scratch: env.CARGO_TARGET_DIR,
    wrapper: env.RUSTC_WRAPPER, marker: env.CALLER_MARKER
  }) + '\\n');
  if (env.FAIL_BUILD && args[0] === 'build') process.exit(37);
  if (env.MISSING_CLIPPY && args[0] === 'clippy') {
    console.error('error: no such command: clippy');
    process.exit(101);
  }
  if (env.INTERRUPT) process.kill(process.pid, 'SIGTERM');
}
env.PATH = env.REAL_PATH;
const result = require('node:child_process').spawnSync('cargo',args,{stdio:'inherit'});
process.exit(result.status ?? 1);
`
  );
  write(
    'probe/compiler wrapper',
    `#!/bin/sh
echo "$CALLER_MARKER" >> "$WRAPPER_LOG"
exec "$@"
`
  );
  for (const file of ['cargo', 'compiler wrapper'])
    chmodSync(join(root, 'probe', file), 0o755);
}

export function verifyExecution({ root, write }, bin, env, plugin) {
  fixture(write, plugin);
  probes(root, write);
  const alias = root + '-execution-link';
  symlinkSync(root, alias, 'dir');
  const cwd = realpathSync(join(root, workspace));
  const manifest = join(cwd, 'packages/deep/engine/Cargo.toml');
  const log = join(root, 'calls.log');
  const wrapper = join(root, 'probe/compiler wrapper');
  const wrapperLog = join(root, 'wrapper.log');
  const marker = 'keep "quoted values" intact';
  const shared = join(root, 'shared-output');
  const taskEnv = {
    ...env,
    VERCEL: '1',
    REAL_PATH: env.PATH,
    PATH: join(root, 'probe') + ':' + env.PATH,
    TASK_LOG: log,
    WRAPPER_LOG: wrapperLog,
    RUSTC_WRAPPER: wrapper,
    CALLER_MARKER: marker,
    CARGO_TARGET_DIR: shared,
    CARGO_BUILD_TARGET_DIR: shared,
    CARGO_BUILD_BUILD_DIR: shared,
  };
  function direct(args, status = 0) {
    const run = spawnSync('cargo', args, {
      cwd,
      env: { ...env, CARGO_TARGET_DIR: join(root, 'direct') },
      encoding: 'utf8',
    });
    assert.equal(run.status, status, run.stdout + run.stderr);
    return run.stdout + run.stderr;
  }
  direct(['generate-lockfile', '--offline']);
  const lock = readFileSync(join(cwd, 'Cargo.lock'));
  function task(target, status = 0, extra = {}, overrides = []) {
    writeFileSync(log, '');
    const run = spawnSync(
      process.execPath,
      [
        bin,
        'run',
        'semantic:cargo-' + target,
        '--output-style=static',
        ...overrides,
      ],
      {
        cwd: join(alias, member),
        env: { ...taskEnv, ...extra },
        encoding: 'utf8',
      }
    );
    const output = run.stdout + run.stderr;
    assert.equal(run.status, status, [target, ...overrides, output].join(' '));
    const calls = readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    for (const call of calls) {
      assert.equal(call.cwd, cwd);
      assert.equal(call.wrapper, wrapper);
      assert.equal(call.marker, marker);
      assert.notEqual(call.scratch, shared);
      assert(!existsSync(call.scratch));
    }
    assert(!existsSync(shared) && !existsSync(join(cwd, 'target')));
    return { calls, output };
  }

  for (const [target, command, evidence] of [
    ['build', ['build', '--profile', 'dev'], /Finished .*dev/],
    ['build-release', ['build', '--profile', 'release'], /Finished .*release/],
    ['test', ['test', '--profile', 'test'], /selected_engine .*ok/],
    ['check', ['check'], /Checking native-engine/],
    ['lint', ['clippy'], /Checking native-engine/],
    ['format', ['fmt', '--check']],
  ]) {
    const format = target === 'format';
    const args = [
      ...command,
      '--manifest-path',
      manifest,
      '--package',
      format ? 'native-engine' : 'native-engine@1.2.3',
    ];
    if (!format)
      args.push(
        '--frozen',
        '--target',
        triple,
        '--no-default-features',
        '--features=first',
        '--features=second'
      );
    const native = direct(args);
    const { calls, output } = task(target);
    assert.deepEqual(calls.at(-1)?.args, args, output);
    if (evidence) {
      assert.match(native, evidence);
      assert.match(output, evidence);
    } else {
      assert.doesNotMatch(native + output, /Diff in/);
    }
  }
  assert(readFileSync(wrapperLog, 'utf8').includes(marker));
  // Discovery must succeed, then the actual Cargo task must receive the bad flag.
  const invalid = task('check', 1, {
    CARGO_ENCODED_RUSTFLAGS: '--cfg\x1fproof\x1f--invalid-proof-flag',
  });
  assert.equal(invalid.calls[0]?.args[0], 'check', invalid.output);
  assert.match(invalid.output, /invalid-proof-flag/);
  const original = readFileSync(join(root, source), 'utf8');
  const changed = original + 'pub fn unformatted(){}\n';
  write(source, changed);
  assert.match(direct(['fmt', '--check', '-p', 'native-engine'], 1), /Diff in/);
  assert.match(task('format', 1).output, /Diff in/);
  assert.equal(readFileSync(join(root, source), 'utf8'), changed);
  write(source, original + 'compile_error!("engine failure");\n');
  assert.match(
    direct(
      [
        'check',
        '--frozen',
        '-p',
        'native-engine',
        '--no-default-features',
        '--features=first,second',
      ],
      101
    ),
    /engine failure/
  );
  assert.match(task('check', 1).output, /engine failure/);
  write(source, original);
  const failed = task('test', 1, { FAIL_BUILD: '1' });
  assert.match(failed.output, /exit 37/);
  assert.deepEqual(
    failed.calls.map((c) => c.args[0]),
    ['build']
  );
  assert.match(task('check', 1, { INTERRUPT: '1' }).output, /SIGTERM/);
  assert.match(
    task('lint', 1, { MISSING_CLIPPY: '1' }).output,
    /no such command: clippy/
  );
  const override = task('check', 0, {}, ['--', '--features=second,first']);
  assert.deepEqual(override.calls[0].args.slice(-2), [
    '--features=second',
    '--features=first',
  ]);
  for (const flag of [
    '--profile=release',
    '--package=semantic',
    '--target-dir=out',
    '--workspace',
  ]) {
    const rejected = task('check', 1, {}, ['--', flag]);
    assert.match(rejected.output, /schema/);
    assert.equal(rejected.calls.length, 0);
  }
  assert.deepEqual(readFileSync(join(cwd, 'Cargo.lock')), lock);
  console.log(
    'Verified direct Cargo parity, argument boundaries, wrappers, failures, interruption and skipped prerequisites'
  );
}
