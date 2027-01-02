const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const { sourceCI, sourceOnly, rustCheck } = require('./checks.cjs');
const { manifestBumps, releaseLockfile } = require('./candidate.cjs');
const { createProjectGraphAsync } = require('@nx/devkit');
const { releaseVersion, releaseChangelog } = require('nx/release');
const {
  git,
  json,
  run,
  repo,
  registry,
  selection,
  checkManifest,
  checkVersion,
  hash,
  integrity,
  metadata,
  history,
  githubReleases,
  commit,
} = require('./policy.cjs');

const {
  GITHUB_SHA: base,
  GITHUB_RUN_ID: runId,
  RELEASE_DIR: dir,
} = process.env;
const nx = (...args) =>
  execFileSync('yarn', ['nx', ...args], { stdio: 'inherit' });
const intent = {
  projects: process.env.PROJECTS,
  first: process.env.FIRST,
  specifier: process.env.SPECIFIER,
};

function checkCommits(projects, packages, initial) {
  const { types } = json('nx.json').release.conventionalCommits;
  function validate(message, files) {
    const touched = packages
      .filter((p) => files.some((f) => f.startsWith(p.root + '/')))
      .map((p) => p.project);
    commit(message, projects, initial, touched, types);
  }
  if (process.argv[2] === 'pr') {
    const pr = json(process.env.GITHUB_EVENT_PATH).pull_request;
    validate(
      pr.title,
      git('diff', '--name-only', pr.base.sha + '...' + pr.head.sha).split('\n')
    );
    return;
  }
  // Check repository work since the last release and each package's own
  // unreleased changes, even when another package released more recently.
  const commits = new Set();
  function collect(...args) {
    for (const sha of git('log', '--format=%H', '--no-merges', ...args).split(
      '\n'
    ))
      if (sha) commits.add(sha);
  }
  const last = git('describe', '--tags', '--abbrev=0', '--match', '*@*', base);
  collect(last + '..' + base);
  for (const p of packages) {
    collect(
      initial.includes(p.project)
        ? base
        : 'refs/tags/' + p.project + '@' + p.previous + '..' + base,
      '--',
      p.root
    );
  }
  for (const sha of commits) {
    validate(
      git('show', '-s', '--format=%B', sha),
      git(
        'diff-tree',
        '--root',
        '--no-commit-id',
        '--name-only',
        '-r',
        sha
      ).split('\n')
    );
  }
}

async function prepare() {
  assert.equal(git('rev-parse', 'HEAD'), base);
  const { nodes } = await createProjectGraphAsync();
  const packages = Object.values(nodes)
    .filter((n) => n.data.targets?.['nx-release-publish'])
    .map((n) => {
      const root = n.data.root;
      const pkg = json(root + '/package.json');
      assert.equal(pkg.nx?.name, n.name);
      return { project: n.name, root, name: pkg.name, previous: pkg.version };
    });
  assert(packages.length, 'No publishable projects');
  const initial = packages
    .filter((p) => p.previous === '0.0.0')
    .map((p) => p.project);
  checkCommits(Object.keys(nodes), packages, initial);
  if (process.argv[2] === 'pr') return;
  const { projects, first } = selection(
    intent,
    packages.map((p) => p.project)
  );
  // An empty selection means all existing packages. Never implicitly include a new name.
  const selected = intent.projects
    ? projects
    : projects.filter((p) => !initial.includes(p));
  assert(
    selected.length && selected.every((p) => initial.includes(p) === first),
    'Separate initial and existing package releases'
  );
  const tags = git('tag', '--list').split('\n');
  const releases = githubReleases();
  for (const p of packages.filter((p) => selected.includes(p.project))) {
    history(
      p.project,
      p.previous,
      first,
      tags,
      releases,
      await metadata(p.name)
    );
  }
  // Resolve affected tasks against the same source inputs as CI, before Nx
  // writes the release manifests. Never use CI output as the archive.
  let ci = first ? undefined : sourceCI(base);
  let affected = [];
  if (ci) {
    try {
      affected = JSON.parse(
        run('yarn', [
          'nx',
          'show',
          'projects',
          '--affected',
          '--base=' + base + '^',
          '--head=' + base,
          '--json',
        ])
      );
      assert(Array.isArray(affected));
    } catch {
      ci = undefined;
    }
  }
  const options = {
    projects: selected,
    firstRelease: first,
    gitCommit: false,
    gitPush: false,
    gitTag: false,
    stageChanges: false,
  };
  const { projectsVersionData, releaseGraph } = await releaseVersion({
    ...options,
    specifier: intent.specifier || undefined,
  });
  const { projectChangelogs } = await releaseChangelog({
    ...options,
    releaseGraph,
    versionData: projectsVersionData,
    createRelease: false,
    forceChangelogGeneration: true,
  });
  const items = [];
  for (const [project, data] of Object.entries(projectsVersionData)) {
    if (!data.newVersion) continue;
    const pkg = packages.find((p) => p.project === project);
    assert(
      pkg &&
        pkg.previous === data.currentVersion &&
        initial.includes(project) === first,
      'Unexpected Nx release scope'
    );
    const { releaseVersion, contents } = projectChangelogs[project];
    const item = {
      ...pkg,
      version: data.newVersion,
      tag: releaseVersion.gitTag,
      notes: contents,
    };
    checkVersion(item, first);
    checkManifest(json(item.root + '/package.json'), item);
    items.push(item);
  }
  assert(items.length, 'Nx found no version changes');
  const paths = items.map((p) => p.root + '/package.json');
  const originals = new Map();
  const bumps = [];
  for (const p of items) {
    const path = p.root + '/package.json';
    const original = JSON.parse(git('show', base + ':' + path));
    originals.set(p.project, original);
    bumps.push(...manifestBumps(original, json(path), p, items));
  }
  if (bumps.length) {
    assert.equal(
      hash(readFileSync('yarn.lock')),
      hash(releaseLockfile(base, bumps)),
      'Unexpected Yarn lockfile changes'
    );
    paths.push('yarn.lock');
  }
  assert.deepEqual(
    git('diff', 'HEAD', '--name-only').split('\n').sort(),
    paths.sort(),
    'Unexpected release diff'
  );
  git('add', '--', ...paths);
  const tree = git('write-tree');
  for (const p of items) {
    const targets = nodes[p.project].data.targets;
    for (const name of ['build', 'lint', 'typecheck', 'test'])
      assert(targets[name], 'Missing ' + p.project + ':' + name);
    if (['nx-rust', 'nx-typeorm'].includes(p.project))
      assert(targets['test-package'], 'Missing archive check');
  }
  const scope = items.map((p) => p.project).join(',');
  const archives = {};
  const fallback = [];
  nx('run-many', '-t', 'build', '-p', scope);
  mkdirSync(dir, { recursive: true });
  for (const p of items) {
    const original = originals.get(p.project);
    const manifest = json(p.root + '/package.json');
    if (ci && affected.includes(p.project) && sourceOnly(original, manifest)) {
      p.sourceChecks = 'ci';
    } else {
      fallback.push(p.project);
    }
    if (p.project === 'nx-rust') p.consumer = rustCheck(p, base, manifest);
    const [packed] = JSON.parse(
      run('npm', [
        'pack',
        './' + p.root,
        '--json',
        '--ignore-scripts',
        '--pack-destination',
        dir,
      ])
    );
    assert(
      packed.name === p.name &&
        packed.version === p.version &&
        packed.files.some((f) => f.path === 'README.md'),
      'Check package identity and documentation'
    );
    const bytes = readFileSync(join(dir, packed.filename));
    Object.assign(p, {
      archive: packed.filename,
      sha256: hash(bytes),
      integrity: integrity(bytes),
      checks: [
        'build',
        'lint',
        'typecheck',
        'test',
        'test-release-workflows',
        'pack',
        ...(nodes[p.project].data.targets['test-package']
          ? ['test-package']
          : []),
      ],
    });
    archives[p.name] = { file: join(dir, p.archive), sha256: p.sha256 };
    writeFileSync(
      join(dir, p.project + '.json'),
      readFileSync(p.root + '/package.json')
    );
  }
  if (!ci) nx('run', '@anarchitecture-plugins/source:test-release-workflows');
  const packaged = items.filter((p) => p.checks.includes('test-package'));
  // One task graph per group. TypeORM's test also depends on test-package.
  process.env.RELEASE_ARCHIVES = JSON.stringify(archives);
  process.env.RUST_PACKAGE_CHECK =
    items.find((p) => p.project === 'nx-rust')?.consumer ?? 'full';
  if (fallback.length)
    nx(
      'run-many',
      '-t',
      'lint',
      'typecheck',
      'test',
      'test-package',
      '-p',
      fallback.join(',')
    );
  const remaining = packaged.filter((p) => !fallback.includes(p.project));
  if (remaining.length)
    nx(
      'run-many',
      '-t',
      'test-package',
      '-p',
      remaining.map((p) => p.project).join(',')
    );
  for (const p of items)
    assert.equal(
      hash(readFileSync(join(dir, p.archive))),
      p.sha256,
      'Changed archive after checks'
    );
  assert.equal(git('diff', '--name-only'), '');
  assert.equal(git('write-tree'), tree);
  const record = {
    format: 1,
    ci,
    repo,
    runId,
    base,
    tree,
    intent,
    selected,
    registry,
    channel: 'latest',
    mode: first ? 'manual-hold' : 'oidc',
    items,
  };
  writeFileSync(
    join(dir, 'record.json'),
    JSON.stringify(record, null, 2) + '\n'
  );
}
prepare().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
