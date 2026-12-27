// The distribution owns its entry points. Only the staged payloads cross
// from the two private Cargo projects into this package.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const owner = 'packages/example';
const stage = 'dist/package';
const installed = 'app/node_modules/@sample/example';
const pack = 'dist/packs';
const read = (file) => readFileSync(file);
const files = [
  'package.json',
  'index.d.ts',
  'loader.js',
  'native.cjs',
  'browser/example_web.js',
  'browser/example_web.d.ts',
  'browser/example_web_bg.wasm',
  'browser/example_web_bg.wasm.d.ts',
  'native/example.node',
];
assert.equal(JSON.parse(read(owner + '/package.json')).name, '@sample/example');
for (const dir of [stage, pack, installed])
  rmSync(dir, { recursive: true, force: true });
mkdirSync(pack, { recursive: true });
mkdirSync(stage);
for (const file of files.slice(0, 4))
  cpSync(join(owner, file), join(stage, file));
for (const dir of ['native', 'browser'])
  cpSync(join('dist/staged', dir), join(stage, dir), { recursive: true });

const npm = (...args) =>
  execFileSync(
    'npm',
    [...args, '--ignore-scripts', '--offline', '--no-audit', '--no-fund'],
    {
      encoding: 'utf8',
    }
  );
const [info] = JSON.parse(
  npm('pack', './' + stage, '--json', '--pack-destination', pack)
);
const archive = join(pack, info.filename);
const contents = execFileSync('tar', ['-tf', archive], { encoding: 'utf8' })
  .trim()
  .split('\n');
assert.deepEqual(
  contents.sort(),
  files.map((name) => 'package/' + name).sort()
);
npm(
  'install',
  '--prefix',
  'app',
  '--no-save',
  '--package-lock=false',
  resolve(archive)
);
for (const file of files)
  assert.deepEqual(read(join(installed, file)), read(join(stage, file)), file);
