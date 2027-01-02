const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, appendFileSync } = require('node:fs');
const { join } = require('node:path');
const { checkCI, sourceOnly, rustCheck } = require('./checks.cjs');
const {
  repo,
  registry,
  selection,
  checkManifest,
  checkVersion,
  hash,
  integrity,
  npmModule,
  git,
  run,
} = require('./policy.cjs');

function archive(file, item, manifest) {
  const bytes = readFileSync(file);
  assert(
    hash(bytes) === item.sha256 && integrity(bytes) === item.integrity,
    'Changed archive'
  );
  const files = new Set();
  const chunks = [];
  npmModule('tar').list({
    file,
    sync: true,
    strict: true,
    onReadEntry(e) {
      assert(
        e.type === 'File' &&
          e.path.startsWith('package/') &&
          !e.path.includes('\\') &&
          !e.path
            .split('/')
            .some((s) =>
              ['', '.', '..', '.npmrc', 'node_modules'].includes(s)
            ) &&
          !files.has(e.path),
        'Unexpected archive entry'
      );
      files.add(e.path);
      if (e.path === 'package/package.json')
        e.on('data', (chunk) => chunks.push(chunk));
    },
  });
  assert(files.has('package/README.md'), 'Missing README');
  assert.deepEqual(
    JSON.parse(Buffer.concat(chunks).toString()),
    manifest,
    'Packed manifest mismatch'
  );
}

// Only exact workspace pins to another release in this record can move.
function manifestBumps(original, manifest, item, items) {
  const wanted = { ...original, version: item.version };
  const bumps = [];
  for (const dep of items) {
    if (original.dependencies?.[dep.name] !== dep.previous) continue;
    wanted.dependencies = { ...wanted.dependencies, [dep.name]: dep.version };
    bumps.push({ host: item, dep });
  }
  assert.deepEqual(manifest, wanted, 'Unexpected manifest edit');
  return bumps;
}

// Project the two Yarn workspace edits from the trusted base. Never run Yarn
// or load a candidate-supplied lockfile in the protected job.
function releaseLockfile(base, bumps) {
  if (!bumps.length) return;
  // The git() helper trims trailing whitespace. Keep every byte here.
  const source = execFileSync('git', ['show', base + ':yarn.lock'], {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
  const entries = source.split('\n\n').map((entry) => entry.split('\n'));
  const workspace = (pkg) => pkg.name + '@workspace:' + pkg.root;
  function entry(pkg) {
    const resolution = '  resolution: "' + workspace(pkg) + '"';
    const matches = entries.filter((lines) => lines.includes(resolution));
    assert.equal(matches.length, 1, 'Expected one Yarn workspace resolution');
    assert.equal(
      matches[0].filter((line) => line.startsWith('  resolution:')).length,
      1
    );
    return matches[0];
  }
  const updated = new Set();
  for (const { host, dep } of bumps) {
    if (!updated.has(dep.name)) {
      const target = entry(dep);
      const descriptor = (v) => `"${dep.name}@npm:${v}, ${workspace(dep)}":`;
      assert.equal(
        target[0],
        descriptor(dep.previous),
        'Unexpected Yarn descriptor'
      );
      target[0] = descriptor(dep.version);
      updated.add(dep.name);
    }
    const lines = entry(host);
    const key = `    "${dep.name}":`;
    const pin = (v) => `${key} "npm:${v}"`;
    const start = lines.indexOf('  dependencies:');
    const index = lines.indexOf(pin(dep.previous));
    assert(
      start >= 0 &&
        index > start &&
        lines
          .slice(start + 1, index)
          .every((line) => line.startsWith('    ')) &&
        lines.filter((line) => line.startsWith(key)).length === 1,
      'Unexpected Yarn dependency pin'
    );
    lines[index] = pin(dep.version);
  }
  return entries.map((lines) => lines.join('\n')).join('\n\n');
}

function stageBlob(path, bytes) {
  const blob = run('git', ['hash-object', '-w', '--stdin'], { input: bytes });
  git('update-index', '--cacheinfo', '100644', blob, path);
}

// Read untrusted data without checking out, loading or executing its contents.
function inspect(dir, expected) {
  const bytes = readFileSync(join(dir, 'record.json'));
  const digest = hash(bytes);
  if (expected.digest) assert.equal(digest, expected.digest, 'Changed record');
  const record = JSON.parse(bytes);
  const { base, runId, items, intent, selected, tree, mode } = record;
  assert(
    record.format === 1 &&
      record.repo === repo &&
      record.registry === registry &&
      record.channel === 'latest'
  );
  assert(
    /^[a-f0-9]{40}$/.test(base) &&
      /^[a-f0-9]{40}$/.test(tree) &&
      /^[1-9]\d*$/.test(runId)
  );
  assert.equal(base, expected.base, 'Stale approval');
  assert.equal(runId, expected.runId);
  assert.deepEqual(intent, expected.intent);
  if (record.ci) {
    const { runId: id } = record.ci;
    assert.match(id, /^[1-9]\d*$/);
    if (!expected.digest) {
      const result = JSON.parse(
        run('gh', ['api', 'repos/' + repo + '/actions/runs/' + id])
      );
      assert.deepEqual(record.ci, checkCI(base, result), 'Changed CI evidence');
    }
  }
  const { first } = selection(intent, selected);
  assert(
    Array.isArray(selected) &&
      selected.every((p) => /^[a-z0-9][a-z0-9-]*$/.test(p)),
    'Invalid project selection'
  );
  if (intent.projects) assert.deepEqual(selected, intent.projects.split(','));
  assert.equal(mode, first ? 'manual-hold' : 'oidc');
  assert(
    items.length && new Set(items.map((p) => p.project)).size === items.length
  );
  if (first)
    assert.deepEqual(
      items.map((p) => p.project),
      selected
    );
  assert(process.env.GIT_INDEX_FILE, 'A separate release index is required');
  git('read-tree', base);
  assert.equal(new Set(items.map((p) => p.name)).size, items.length);
  const bumps = [];
  const dependencies = new Map();
  for (const p of items) {
    checkVersion(p, first);
    assert(
      /^packages\/[a-z0-9-]+$/.test(p.root) &&
        typeof p.notes === 'string' &&
        p.notes.trim().length,
      'Invalid release data'
    );
    assert.equal(
      p.archive,
      p.name.slice(1).replace('/', '-') + '-' + p.version + '.tgz'
    );
    const path = p.root + '/package.json';
    const original = JSON.parse(git('show', base + ':' + path));
    checkManifest(original, { ...p, version: p.previous });
    dependencies.set(p.project, Object.keys(original.dependencies ?? {}));
    const manifestBytes = readFileSync(join(dir, p.project + '.json'));
    const manifest = JSON.parse(manifestBytes);
    bumps.push(...manifestBumps(original, manifest, p, items));
    checkManifest(manifest, p);
    const checks = [
      'build',
      'lint',
      'typecheck',
      'test',
      'test-release-workflows',
      'pack',
    ];
    if (original.nx.targets?.['test-package']) checks.push('test-package');
    assert.deepEqual(p.checks, checks);
    if (p.sourceChecks !== undefined) {
      assert(
        record.ci && p.sourceChecks === 'ci' && sourceOnly(original, manifest),
        'Invalid CI reuse'
      );
    }
    if (['nx-rust', 'nx-typeorm'].includes(p.project))
      assert(checks.includes('test-package'));
    if (p.project === 'nx-rust' && !first) {
      assert.equal(
        p.consumer,
        rustCheck(p, base, manifest),
        'Missing required Rust coverage'
      );
    }
    archive(join(dir, p.archive), p, manifest);
    stageBlob(path, manifestBytes);
  }
  if (bumps.length) stageBlob('yarn.lock', releaseLockfile(base, bumps));
  // An extra Nx release must depend on a selected release. Do not accept
  // arbitrary additions to the approval summary from a preparation hook.
  const allowed = new Set(selected);
  for (const project of allowed) {
    const dependency = items.find((p) => p.project === project);
    if (!dependency) continue;
    for (const [dependent, deps] of dependencies) {
      if (deps.includes(dependency.name)) allowed.add(dependent);
    }
  }
  assert(
    items.every((p) => allowed.has(p.project)),
    'Unexpected project outside release scope'
  );
  assert.equal(git('write-tree'), tree, 'Unexpected release tree');
  return { record, digest };
}

function report({ record, digest }) {
  const lines = [
    '## Release record ' + digest,
    '',
    'Source ' + record.base,
    '',
    'Proposed tree ' + record.tree,
    '',
    'Requested projects ' + record.selected.join(', '),
    '',
    record.mode + ' · ' + record.registry + ' · ' + record.channel,
    '',
  ];
  if (record.ci)
    lines.push(
      'Workflow checks passed in https://github.com/' +
        repo +
        '/actions/runs/' +
        record.ci.runId +
        '/attempts/' +
        record.ci.attempt,
      ''
    );
  for (const p of record.items)
    lines.push(
      '- ' +
        p.tag +
        ' → ' +
        p.name +
        ' · SHA-256 ' +
        p.sha256 +
        ' · ' +
        p.integrity +
        ' · ' +
        p.checks.join(', ') +
        (p.sourceChecks ? ' · lint, typecheck and test from Main CI' : '') +
        (p.consumer ? ' · Rust consumer ' + p.consumer : '')
    );
  if (record.mode === 'manual-hold')
    lines.push(
      '',
      '**Hold npm.** Initial candidates cannot proceed to release or upload through this workflow.'
    );
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    'digest=' + digest + '\nmode=' + record.mode + '\n'
  );
}

module.exports = { archive, inspect, report, manifestBumps, releaseLockfile };
