#!/usr/bin/env node
// Nx 24's JS executor accepts a directory and may run dist-tag add. Only
// translate its exact publish invocation. Never repack or move a dist-tag.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { hash, registry } = require('./policy.cjs');

function archiveArgs(args, root, item, file) {
  if (args.length === 1 && args[0] === '--version') return args;
  const registryArg = '--@anarchitects:registry=' + registry;
  if (args[0] === 'view') {
    assert.deepEqual(args, [
      'view',
      item.name + '@' + item.version,
      'name',
      'version',
      'dist-tags[latest]',
      '--json',
      registryArg,
    ]);
    return args;
  }
  assert.deepEqual(args, [
    'publish',
    join(root, 'selected'),
    '--json',
    registryArg,
    '--tag=latest',
    '--access=public',
  ]);
  assert.equal(
    hash(readFileSync(file)),
    item.sha256,
    'Changed publication archive'
  );
  return [
    'publish',
    file,
    '--json',
    '--registry=' + registry,
    '--tag=latest',
    '--access=public',
    '--provenance',
    '--ignore-scripts',
    '--dry-run=false',
  ];
}

if (require.main === module) {
  const { REAL_NPM, APPROVED_ARCHIVE, APPROVED_ITEM, PUBLISH_ROOT } =
    process.env;
  const args = archiveArgs(
    process.argv.slice(2),
    PUBLISH_ROOT,
    JSON.parse(APPROVED_ITEM),
    APPROVED_ARCHIVE
  );
  const result = spawnSync(REAL_NPM, args, { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
}
module.exports = { archiveArgs };
