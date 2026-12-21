const assert = require('node:assert/strict');
const { join } = require('node:path');
const rust = require('./rust-proof.cjs');
const { appendFileSync } = require('node:fs');
const {
  git,
  run,
  repo,
  history,
  githubReleases,
  metadata,
} = require('./policy.cjs');
const { inspect, report } = require('./candidate.cjs');

const env = process.env;
const dir = env.RELEASE_DIR;
const gh = (...args) => run('gh', args);
const api = (path) => JSON.parse(gh('api', 'repos/' + repo + '/' + path));

function authorization(commit) {
  const match =
    /^Release-Record: ([a-f0-9]{64})\nRelease-Run: ([1-9]\d*)$/m.exec(
      git('show', '-s', '--format=%B', commit)
    );
  assert(match, 'Missing approved release record');
  return {
    digest: match[1],
    runId: match[2],
    base: git('rev-parse', commit + '^'),
  };
}

function assertRelease(release, item, digest, signature) {
  assert(
    release &&
      !release.draft &&
      !release.prerelease &&
      release.tag_name === item.tag &&
      release.author.login === 'anarchitects-bot[bot]',
    'Unexpected GitHub Release'
  );
  if (signature) rust.artifactId(release.body);
  for (const [name, sha] of [
    ['record.json', digest],
    [item.archive, item.sha256],
    ...(signature ? [[rust.asset, signature]] : []),
  ]) {
    assert(
      release.assets.some(
        (a) =>
          a.name === name &&
          a.state === 'uploaded' &&
          a.digest === 'sha256:' + sha
      ),
      'Missing or changed release asset'
    );
  }
}

function needsRelease(item, existing, resume, current, digest) {
  if (!resume) {
    assert(!existing, 'A release already exists for the requested tag');
    return true;
  }
  assert.equal(
    git('rev-parse', 'refs/tags/' + item.tag + '^{commit}'),
    current,
    'Wrong recovery commit'
  );
  if (!existing) return true;
  assertRelease(existing, item, digest);
  return false;
}

// Referencing an environment in YAML can create it without protection.
// Check the existing tag restriction before requesting publication privileges.
function checkPublisher(read = api) {
  const path = 'environments/npm-publish';
  const environment = read(path);
  const { branch_policies: rules, total_count: count } = read(
    path + '/deployment-branch-policies'
  );
  assert(
    environment.can_admins_bypass === false &&
      environment.deployment_branch_policy?.custom_branch_policies &&
      rules.length === count &&
      count > 0 &&
      rules.every((r) => r.type === 'tag'),
    'Configure the protected, tag-only npm-publish environment first'
  );
}

function checkApproval(original, approvals, jobs, base, digest) {
  assert(
    original.path === '.github/workflows/release.yml' &&
      original.event === 'workflow_dispatch' &&
      original.head_branch === 'main' &&
      original.head_sha === base &&
      original.run_attempt === 1,
    'Unexpected release run'
  );
  assert(
    jobs.some(
      (j) =>
        j.name === 'Approve release ' + digest &&
        j.head_sha === base &&
        ['in_progress', 'completed'].includes(j.status)
    ),
    'Changed approval scope'
  );
  const review = approvals.find((r) =>
    r.environments.some((e) => e.name === 'shared-bot-release')
  );
  assert(
    review?.state === 'approved' && review.user.id === 5003361,
    'Missing protected approval'
  );
}

function verifyApproval(runId, base, digest) {
  const path = 'actions/runs/' + runId;
  checkApproval(
    api(path),
    api(path + '/approvals'),
    api(path + '/attempts/1/jobs').jobs,
    base,
    digest
  );
}

async function main() {
  const resume = env.RESUME;
  const phase = process.argv[2];
  assert(['authorize', 'inspect', 'apply'].includes(phase));
  const apply = phase === 'apply';
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert(
    env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_RUN_ATTEMPT === '1'
  );
  const current = env.GITHUB_SHA;
  if (phase === 'authorize') {
    checkPublisher();
    verifyApproval(env.GITHUB_RUN_ID, current, env.DIGEST);
    return;
  }
  const expected = resume
    ? authorization(current)
    : { base: current, runId: env.GITHUB_RUN_ID };
  if (resume) assert.equal(resume, expected.runId);
  expected.intent = {
    first: env.FIRST,
    projects: env.PROJECTS,
    specifier: env.SPECIFIER,
  };
  if (apply) {
    assert.match(env.DIGEST, /^[a-f0-9]{64}$/);
    if (resume) assert.equal(expected.digest, env.DIGEST);
    expected.digest = env.DIGEST;
  }
  const candidate = inspect(dir, expected);
  const { record, digest } = candidate;
  const { items, mode, tree, runId } = record;
  if (resume) assert.equal(git('rev-parse', current + '^{tree}'), tree);
  if (resume && !apply) verifyApproval(runId, record.base, digest);
  const releases = githubReleases();
  const tags = git('tag', '--list').split('\n');
  const missing = [];
  for (const p of items) {
    const existing = releases.find((r) => r.tag_name === p.tag);
    if (!needsRelease(p, existing, resume, current, digest)) continue;
    history(
      p.project,
      p.previous,
      mode === 'manual-hold',
      resume ? tags.filter((t) => t !== p.tag) : tags,
      releases,
      await metadata(p.name)
    );
    missing.push(p);
  }
  if (!apply) {
    report(candidate);
    if (mode === 'oidc') checkPublisher();
    return;
  }
  assert(mode === 'oidc', 'Manual first release on hold');
  assert.equal(api('git/ref/heads/main').object.sha, current, 'Main advanced');
  const scope = JSON.parse(gh('api', 'installation/repositories'));
  assert(
    scope.total_count === 1 && scope.repositories[0].full_name === repo,
    'Unexpected App scope'
  );
  if (!resume) {
    const message =
      'chore: publish ' +
      items.map((p) => p.tag).join(', ') +
      '\n\nRelease-Record: ' +
      digest +
      '\nRelease-Run: ' +
      runId;
    const commit = git('commit-tree', tree, '-p', current, '-m', message);
    const refs = items.map((p) => {
      git('tag', '-a', p.tag, commit, '-m', p.tag);
      return 'refs/tags/' + p.tag;
    });
    git('push', '--atomic', 'origin', commit + ':refs/heads/main', ...refs);
  }
  const target = resume
    ? current
    : git('rev-parse', 'refs/tags/' + items[0].tag + '^{commit}');
  for (const p of missing) {
    const ref = 'refs/tags/' + p.tag;
    const remote = git(
      'ls-remote',
      'origin',
      'refs/heads/main',
      ref,
      ref + '^{}'
    ).split('\n');
    assert(
      remote.includes(target + '\trefs/heads/main') &&
        remote.includes(target + '\t' + ref + '^{}') &&
        remote.includes(git('rev-parse', ref) + '\t' + ref),
      'Moved source or tag'
    );
    const body =
      p.notes +
      '\n\n[Release record and checks](https://github.com/' +
      repo +
      '/actions/runs/' +
      runId +
      ') · SHA-256 ' +
      digest;
    gh(
      'release',
      'create',
      p.tag,
      '--verify-tag',
      '--title',
      p.tag,
      '--notes',
      body,
      join(dir, 'record.json'),
      join(dir, p.archive)
    );
    const created = api('releases/tags/' + p.tag);
    assertRelease(created, p, digest);
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      'Created ' + p.tag + ' at ' + target + ' for ' + digest + '\n'
    );
  }
}
module.exports = {
  authorization,
  assertRelease,
  needsRelease,
  checkPublisher,
  checkApproval,
  verifyApproval,
};
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
