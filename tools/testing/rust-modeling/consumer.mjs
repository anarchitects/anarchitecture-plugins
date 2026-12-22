// The same application source must compile and execute before, during and
// after cutover. Install outside the Nx host so it cannot resolve host peers.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';

const names = [
  '@anarchitects/modeling-core',
  '@anarchitects/modeling-metamodel',
];
// Modeling conformance v1 registry pins (95d83d26).
const pins = [
  'sha512-ChypeCB1glqWm03r2MtQ904++vkKTg4QuND+Ffh0YECREqiC3XbO4CiysB1Lkx4ZMXMnfYvQZNiZZ+/0tA6Y4w==',
  'sha512-5v5f3pCnE/0nzA7oZKeSO1ClclxSAguuv2VOhDHcvsU3dPpmMF1bBF3HszIg52uqBiFw2LO6F0p0DvtjbP+VWg==',
];
const mode = process.argv[2];
assert.equal(import.meta.dirname, process.cwd());
assert(['old', 'native', 'negative', 'rollback'].includes(mode));
const cwd = process.cwd() + '-app';
const bin = join(cwd, 'bin');
if (mode === 'old') {
  mkdirSync(cwd);
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
}
const npm = execFileSync('which', ['npm'], { encoding: 'utf8' }).trim();
const options = {
  cwd,
  encoding: 'utf8',
  env: { ...process.env, PATH: bin, NODE_PATH: '' },
};
const run = (...args) => execFileSync(process.execPath, args, options);
const install = (cmd, ...args) =>
  run(
    npm,
    cmd,
    '--ignore-scripts',
    '--offline',
    '--no-fund',
    '--no-audit',
    ...args
  );
const write = (file, data) => writeFileSync(join(cwd, file), data);
const read = (file) => readFileSync(join(cwd, file), 'utf8');

if (mode === 'negative') {
  negativeCases();
  process.exit(0);
}
if (mode === 'rollback') {
  unlinkSync(join(cwd, 'native.mts'));
  for (const file of ['package.json', 'package-lock.json', 'app.mts'])
    write(file, read(file + '.saved'));
} else {
  const dependencies = mode === 'old' ? { tslib: '2.9.1' } : {};
  for (const pkg of names) {
    const name = pkg.split('/')[1];
    dependencies[pkg] =
      mode === 'old'
        ? `https://registry.npmjs.org/${pkg}/-/${name}-0.0.4.tgz`
        : 'file:' +
          relative(
            cwd,
            join(
              process.cwd(),
              'dist/packs',
              name,
              'anarchitects-' + name + '-0.1.1.tgz'
            )
          );
  }
  write('package.json', JSON.stringify({ private: true, dependencies }));
  // A rebuilt candidate may have new bytes at the same name and version.
  for (const path of ['node_modules', 'package-lock.json'])
    rmSync(join(cwd, path), { recursive: true, force: true });
  install('install', '--package-lock-only', '--lockfile-version=3');
}
if (mode === 'old') {
  write(
    'app.mts',
    `
import {createModelId} from '@anarchitects/modeling-core';
import {packReference} from '@anarchitects/modeling-metamodel';
const id: string = createModelId('001');
const ref = packReference({
  id:'catalog',version:'1',contractVersion:'1',displayName:'Catalog',implementation:'complete',
  dimensions:[],requires:[],conflicts:[],types:[],constraints:[],extensions:[]
});
const packId: string = ref.id;
console.log(JSON.stringify([id,packId,ref.version,ref.contractVersion]));
`
  );
  for (const file of ['package.json', 'package-lock.json', 'app.mts'])
    write(file + '.saved', read(file));
}
const native = mode === 'native';
const lock = JSON.parse(read('package-lock.json')).packages;
if (!native)
  names.forEach((pkg, i) =>
    assert.equal(lock['node_modules/' + pkg].integrity, pins[i])
  );
install('ci');
const ts = ['app.mts'];
if (native) {
  write(
    'native.mts',
    `
import {createModelId} from '@anarchitects/modeling-core/native';
import {packReference} from '@anarchitects/modeling-metamodel/native';
const api: [typeof import('@anarchitects/modeling-core').createModelId,typeof import('@anarchitects/modeling-metamodel').packReference] = [createModelId,packReference];`
  );
  ts.push('native.mts');
}
run(
  join(process.cwd(), 'node_modules/typescript/bin/tsc'),
  '--ignoreConfig',
  '--strict',
  '--noEmit',
  '--module',
  'nodenext',
  '--target',
  'es2022',
  ...ts
);
assert.deepEqual(JSON.parse(run('app.mts')), ['001', 'catalog', '1', '1']);
const result = {};
for (const pkg of names) {
  const name = pkg.split('/')[1];
  const base = 'node_modules/' + pkg + '/';
  const manifest = JSON.parse(read(base + 'package.json'));
  assert.equal(manifest.version, native ? '0.1.1' : '0.0.4');
  if (pkg === names[1])
    assert.equal(manifest.dependencies[names[0]], manifest.version);
  assert.equal(run('-p', `require('${pkg}/package.json').name`).trim(), pkg);
  if (!native) {
    assert(!manifest.exports['./native']);
    continue;
  }
  result[name] = JSON.parse(
    run(
      '--input-type=module',
      '-e',
      `
    import assert from 'node:assert/strict';
    import * as root from '${pkg}';
    import * as addon from '${pkg}/native';
    import {browser} from '${pkg}/wasm';
    assert.equal(root,addon);
    assert.equal(browser,'${name}');
    const alias = ${!!manifest.exports['./alias']};
    if (alias) assert.equal(await import('${pkg}/alias'), root);
    console.log(JSON.stringify({
      revision: root.revision(), loader: root.loader,
      edited: typeof root.bindingEdit === 'function', alias
    }));
  `
    )
  );
  const binary = base + name + '.darwin-arm64.node';
  assert.deepEqual(
    readFileSync(join(cwd, binary)),
    readFileSync('dist/staged/' + name + '/' + name + '.darwin-arm64.node')
  );
  assert.equal(
    read(base + 'index.d.ts'),
    readFileSync('dist/staged/' + name + '/index.d.ts', 'utf8')
  );
}
writeFileSync('consumer.json', JSON.stringify(result));
function negativeCases() {
  for (const pkg of names) {
    const file =
      'node_modules/' + pkg + '/' + pkg.split('/')[1] + '.darwin-arm64.node';
    const bytes = readFileSync(join(cwd, file));
    function rejects(message, prelude = '') {
      for (const path of [pkg, pkg + '/native']) {
        const proc = spawnSync(
          process.execPath,
          ['--input-type=module', '-e', prelude + `await import('${path}');`],
          options
        );
        assert.notEqual(proc.status, 0);
        assert.match(proc.stderr, message);
      }
    }
    rejects(
      /unsupported host/,
      "Object.defineProperty(process,'arch',{value:'unsupported'});"
    );
    write(file, 'invalid binary');
    rejects(/ERR_DLOPEN_FAILED/);
    unlinkSync(join(cwd, file));
    rejects(/MODULE_NOT_FOUND/);
    write(file, bytes);
  }
}
