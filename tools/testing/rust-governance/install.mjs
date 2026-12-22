import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const linux = process.argv.includes('--linux');
const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
const name = '@anarchitects/governance-core';
const addon = 'bindings/napi/dist/native/governance-core.node';
const core = 'packages/governance/core/';
const previous = '.release/governance-809/inputs/published-0.4.4.tgz';
const current = 'dist/portable/anarchitects-governance-core-0.4.5.tgz';
const app = mkdtempSync(join(tmpdir(), 'installed-core-'));
const path = (file) => join(app, file);
const read = (file) => readFileSync(path(file));
const write = (file, data) => writeFileSync(path(file), data);
const bin = path('bin');
const trace = path('native.jsonl');
const options = {
  cwd: app,
  encoding: 'utf8',
  env: {
    ...process.env,
    PATH: bin,
    NODE_PATH: '',
    GOVERNANCE_NATIVE_TRACE: trace,
  },
};
const run = (...args) => execFileSync(process.execPath, args, options);
const install = (cmd, ...args) =>
  run(
    npm,
    cmd,
    '--ignore-scripts',
    '--offline',
    '--no-audit',
    '--no-fund',
    ...args
  );
function select(file) {
  write(
    'package.json',
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { [name]: 'file:' + file },
    })
  );
  install('install', '--package-lock-only');
  install('ci');
}
function probe(mode, ...flags) {
  rmSync(trace, { force: true });
  console.log(
    run(...flags, '--require', './trace.cjs', 'probe.mjs', mode).trim()
  );
  assert.equal(existsSync(trace), mode === 'native');
  if (mode === 'native')
    assert.match(read('native.jsonl').toString(), /governance-core.node/);
}
function checkTypes() {
  const groups = Object.values(JSON.parse(read('conformance/v1/exports.json')));
  const imports = (key) => groups.flatMap((group) => group[key]).join(', ');
  write(
    'check.mts',
    `import { ${imports('values')} } from '${name}';
     import type { ${imports('types')} } from '${name}';
     const workspace: GovernanceWorkspace = buildGovernanceWorkspace({});`
  );
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        module: 'NodeNext',
        target: 'ES2022',
        types: [],
      },
      files: ['check.mts'],
    })
  );
  run(
    join(process.cwd(), 'node_modules/typescript/bin/tsc'),
    '-p',
    'tsconfig.json'
  );
}
function exercise() {
  assert.equal(process.version, 'v24.24.0');
  assert(Number(process.versions.napi) >= 10);
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
  select('previous.tgz');
  probe('previous');
  const manifest = read('package.json');
  const lock = read('package-lock.json');
  select('current.tgz');
  const installed = 'node_modules/' + name + '/';
  const binary = installed + addon;
  const bytes = read(binary);
  if (linux) {
    assert.equal(process.platform, 'linux');
    assert.equal(process.arch, 'x64');
    probe('javascript');
    unlinkSync(path(binary));
    probe('javascript');
  } else {
    checkTypes();
    assert.deepEqual(bytes, readFileSync(core + addon));
    assert.deepEqual(
      JSON.parse(read(installed + 'package.json')),
      JSON.parse(readFileSync('dist/portable/reference/package.json'))
    );
    probe('native');
    probe('javascript', '--no-addons');
    // Force entry into the portable loader while Node disallows dlopen.
    probe('javascript', '--no-addons', '--conditions=node-addons');
    write(binary, 'not a loadable binary');
    probe('javascript');
    unlinkSync(path(binary));
    const failed = spawnSync(
      process.execPath,
      ['probe.mjs', 'native'],
      options
    );
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /MODULE_NOT_FOUND/);
    assert.match(failed.stderr, /governance-core\.node/);
  }
  write('package.json', manifest);
  write('package-lock.json', lock);
  install('ci');
  assert(!existsSync(path(binary)));
  probe('previous');
}
try {
  if (linux) {
    for (const file of [
      'current.tgz',
      'previous.tgz',
      'probe.mjs',
      'trace.cjs',
      'conformance',
    ])
      cpSync(file, path(file), { recursive: true });
  } else {
    copyFileSync(previous, path('previous.tgz'));
    copyFileSync(current, path('current.tgz'));
    copyFileSync('probe.mjs', path('probe.mjs'));
    copyFileSync('install.mjs', path('install.mjs'));
    copyFileSync(
      'tools/governance-cargo/trace-candidate.cjs',
      path('trace.cjs')
    );
    cpSync(core + 'tests/conformance', path('conformance'), {
      recursive: true,
    });
    // Only the test inputs enter the disposable Linux process. No checkout,
    // host credentials, registry access or compiler is needed.
    const input = execFileSync('tar', ['-cf', '-', '-C', app, '.'], {
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    });
    console.log(
      execFileSync(
        'docker',
        [
          'run',
          '--rm',
          '--pull=never',
          '--network=none',
          '--platform=linux/amd64',
          '--read-only',
          '--tmpfs',
          '/tmp:rw',
          '-w',
          '/tmp',
          '-e',
          'HOME=/tmp',
          '-i',
          'node:24.24.0-bookworm-slim',
          'sh',
          '-c',
          'tar -xf - && node install.mjs --linux',
        ],
        { input, encoding: 'utf8' }
      ).trim()
    );
  }
  exercise();
} finally {
  rmSync(app, { recursive: true, force: true });
}
