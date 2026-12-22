// Run Community's development packer first. Its Darwin-only candidate lacks
// the published conditional entry. Apply that exact contract to fresh outputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';

const filename = 'anarchitects-governance-core-0.4.5.tgz';
const output = 'dist/portable';
const stage = join(output, 'stage');
const reference = join(output, 'reference');
for (const [dir, src] of [
  [stage, 'dist/governance-core-candidate'],
  [reference, '.release/governance-809'],
]) {
  mkdirSync(dir, { recursive: true });
  execFileSync('tar', [
    '-xf',
    join(src, filename),
    '--strip-components=1',
    '-C',
    dir,
  ]);
}
const manifest = (dir) => JSON.parse(readFileSync(join(dir, 'package.json')));
// Vite's declaration transform changes type-only imports. Emit the public
// declarations beside a private copy of src so declaration maps also match.
// Keep Core's relative path to tsconfig.base.json and leave Vite's output alone.
const inputs = ['src', 'tsconfig.lib.json'];
for (const file of inputs)
  cpSync(join('packages/governance/core', file), join(stage, file), {
    recursive: true,
  });
execFileSync(process.execPath, [
  'node_modules/typescript/bin/tsc',
  '--project',
  join(stage, 'tsconfig.lib.json'),
  '--emitDeclarationOnly',
  '--tsBuildInfoFile',
  join(output, 'declarations.tsbuildinfo'),
]);
for (const file of inputs) rmSync(join(stage, file), { recursive: true });
for (const key of ['name', 'version', 'types'])
  assert.equal(manifest(stage)[key], manifest(reference)[key]);
for (const file of ['package.json', 'README.md'])
  copyFileSync(join(reference, file), join(stage, file));
copyFileSync(
  'tools/governance-cargo/portable-entry.mjs',
  join(stage, 'host/portable-entry.mjs')
);
const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
    .sort();
const expected = files(reference);
assert.deepEqual(files(stage), expected);
for (const file of expected) {
  // The installed binary is checked against the new producer in install.mjs.
  if (file === 'bindings/napi/dist/native/governance-core.node') continue;
  assert.deepEqual(
    readFileSync(join(stage, file)),
    readFileSync(join(reference, file)),
    file
  );
}
const [archive] = JSON.parse(
  execFileSync(
    'npm',
    [
      'pack',
      '--offline',
      '--json',
      '--ignore-scripts',
      '--pack-destination',
      '..',
    ],
    { cwd: stage }
  )
);
assert.equal(archive.filename, filename);
assert.deepEqual(archive.files.map((f) => f.path).sort(), expected);
