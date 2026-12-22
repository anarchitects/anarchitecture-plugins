// Executed inside the disposable workspace. The package owner controls
// explicit Cargo builds, browser assets, export maps and npm assembly.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [, , action, name] = process.argv;
assert.equal(import.meta.dirname, process.cwd());
assert(['modeling-core', 'modeling-metamodel'].includes(name));
const owner = 'packages/' + name;
const stage = 'dist/staged/' + name;
const browser = 'dist/browser/' + name;
const addon = name + '.darwin-arm64.node';

function reset(path) {
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
}

switch (action) {
  case 'explicit': {
    const target = 'dist/cargo/' + name;
    execFileSync('cargo', [
      'build',
      '--frozen',
      '-p',
      name + '-node',
      '--target',
      'aarch64-apple-darwin',
      '--target-dir',
      target,
    ]);
    reset(stage);
    copyFileSync(
      join(
        target,
        'aarch64-apple-darwin/debug/lib' +
          name.replaceAll('-', '_') +
          '_node.dylib'
      ),
      join(stage, addon)
    );
    copyFileSync(join(owner, 'types/index.d.ts'), join(stage, 'index.d.ts'));
    break;
  }
  case 'browser': {
    // A separately owned browser entry, never a fallback for Node.
    reset(browser);
    copyFileSync(owner + '/bindings/wasm/entry.mjs', join(browser, 'wasm.mjs'));
    break;
  }
  case 'assemble': {
    const dir = 'dist/npm/' + name;
    reset(dir);
    for (const [from, file] of [
      [stage, addon],
      [stage, 'index.d.ts'],
      [browser, 'wasm.mjs'],
      ['dist/js/' + name, 'index.js'],
      [owner, 'package.json'],
    ]) {
      copyFileSync(join(from, file), join(dir, file));
    }
    const packs = 'dist/packs/' + name;
    reset(packs);
    execFileSync(
      'npm',
      [
        'pack',
        '--offline',
        '--ignore-scripts',
        '--silent',
        '--pack-destination',
        join(process.cwd(), packs),
      ],
      { cwd: dir }
    );
    break;
  }
  default:
    throw new Error('Unknown fixture target');
}
