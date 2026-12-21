const assert = require('node:assert/strict');
const { isDeepStrictEqual: same } = require('node:util');
const { git, repo, run } = require('./policy.cjs');

const api = (path) =>
  JSON.parse(run('gh', ['api', 'repos/' + repo + '/' + path]));

// The Actions head SHA is the PR head, not the synthetic merge checked out
// by Main CI. Match both parents and the tested tree, even after a squash.
function checkCI(base, result, read = api) {
  const parent = git('rev-parse', base + '^');
  const tree = git('rev-parse', base + '^{tree}');
  const prefix = 'Main CI ' + parent + '..';
  const merge = result.display_title.slice(prefix.length);
  assert(
    result.display_title.startsWith(prefix) && /^[a-f0-9]{40}$/.test(merge)
  );
  assert(
    result.path === '.github/workflows/main.yml' &&
      result.event === 'pull_request' &&
      result.head_repository?.full_name === repo &&
      result.status === 'completed' &&
      result.conclusion === 'success'
  );
  const tested = read('git/commits/' + merge);
  assert.equal(tested.tree.sha, tree);
  assert.deepEqual(
    tested.parents.map((p) => p.sha),
    [parent, result.head_sha]
  );
  assert(Number.isSafeInteger(result.id) && result.id > 0);
  assert(Number.isSafeInteger(result.run_attempt) && result.run_attempt > 0);
  const jobs = read(
    'actions/runs/' + result.id + '/attempts/' + result.run_attempt + '/jobs'
  ).jobs;
  const checks = jobs.find((job) => job.name === 'checks');
  assert(
    checks?.conclusion === 'success' && checks.head_sha === result.head_sha
  );
  for (const name of [
    'Check formatting and release workflow handoff',
    'Run affected tasks',
  ])
    assert(
      checks.steps.some(
        (step) => step.name === name && step.conclusion === 'success'
      )
    );
  return {
    runId: String(result.id),
    attempt: result.run_attempt,
    job: checks.id,
    merge,
    tree,
  };
}

function sourceCI(base, read = api) {
  try {
    const prefix = 'Main CI ' + git('rev-parse', base + '^') + '..';
    const { workflow_runs } = read(
      'actions/workflows/main.yml/runs?event=pull_request&per_page=30'
    );
    for (const result of workflow_runs) {
      if (
        !result.display_title.startsWith(prefix) ||
        result.conclusion !== 'success'
      )
        continue;
      try {
        return checkCI(base, result, read);
      } catch {
        // Another PR may have had the same base.
      }
    }
  } catch {
    // API unavailable or missing history. Execute uncovered tasks locally.
  }
  return undefined;
}

function sourceOnly(original, manifest) {
  return same({ ...original, version: manifest.version }, manifest);
}

// The installed peers and the full runtime suite have different invalidation
// boundaries. Missing history and unclassified implementation changes run both.
function rustCheck(item, base, manifest, read = git) {
  if (item.previous === '0.0.0') return 'full';
  const tag = 'refs/tags/' + item.project + '@' + item.previous;
  const previous = JSON.parse(
    read('show', tag + ':packages/rust/package.json')
  );
  const changed = read(
    'diff',
    '--name-only',
    '--no-renames',
    tag,
    base,
    '--',
    'packages/rust',
    'tsconfig.base.json',
    'tsconfig.json',
    'nx.json',
    'package.json',
    '.github/workflows/release.yml',
    'yarn.lock',
    '.yarnrc.yml',
    'tools/testing/rust-*.mjs',
    'tools/testing/package-archive.mjs'
  )
    .split('\n')
    .filter(Boolean);
  let smokeHarnessChanged = false;
  for (const file of changed) {
    if (
      file === 'tools/testing/rust-package.mjs' ||
      file === 'tools/testing/package-archive.mjs'
    ) {
      smokeHarnessChanged = true;
      continue;
    }
    const contents = (rev) => read('show', rev + ':' + file);
    if (file === 'nx.json' || file === 'package.json') {
      const inputs = (rev) => {
        const config = JSON.parse(contents(rev));
        if (file === 'nx.json') delete config.release;
        else delete config.nx;
        return config;
      };
      if (same(inputs(tag), inputs(base))) continue;
    }
    if (file === '.github/workflows/release.yml') {
      const pins = (rev) =>
        contents(rev)
          .split('  inspect:')[0]
          .match(/(?:node-version:|rustup toolchain install) .+/g);
      if (pins(base)?.length === 2 && same(pins(tag), pins(base))) continue;
    }
    if (
      file === 'packages/rust/package.json' ||
      file === 'packages/rust/README.md' ||
      file.endsWith('.spec.ts')
    )
      continue;
    if (file === 'yarn.lock') {
      // Ignore only the workspace entry whose contract we compare below.
      const resolutions = (rev) =>
        read('show', rev + ':yarn.lock')
          .split('\n\n')
          .filter(
            (block) =>
              !block.startsWith(
                '"@anarchitects/nx-rust@workspace:packages/rust":'
              )
          )
          .join('\n\n');
      if (resolutions(tag) === resolutions(base)) continue;
    }
    return 'full';
  }
  const { peerDependencies, devDependencies, ...rest } = previous;
  const { peerDependencies: peers, devDependencies: dev, ...next } = manifest;
  if (
    !sourceOnly(rest, next) ||
    devDependencies?.nx !== dev?.nx ||
    devDependencies?.['@nx/devkit'] !== dev?.['@nx/devkit']
  )
    return 'full';
  return smokeHarnessChanged || !same(peerDependencies, peers)
    ? 'peers'
    : 'smoke';
}

module.exports = { sourceCI, checkCI, sourceOnly, rustCheck };
