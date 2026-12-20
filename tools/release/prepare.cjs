const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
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
  assert.deepEqual(
    git('diff', 'HEAD', '--name-only').split('\n').sort(),
    paths.sort(),
    'Unexpected release diff'
  );
  git('add', '--', ...paths);
  const tree = git('write-tree');
  nx(
    'run-many',
    '-t',
    'build',
    'lint',
    'typecheck',
    'test',
    '-p',
    items.map((p) => p.project).join(','),
    '--skipNxCache'
  );
  nx(
    'run',
    '@anarchitecture-plugins/source:test-release-workflows',
    '--skipNxCache'
  );
  mkdirSync(dir, { recursive: true });
  for (const p of items) {
    if (nodes[p.project].data.targets['test-package'])
      nx('run', p.project + ':test-package', '--skipNxCache');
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
    writeFileSync(
      join(dir, p.project + '.json'),
      readFileSync(p.root + '/package.json')
    );
  }
  assert.equal(git('diff', '--name-only'), '');
  assert.equal(git('write-tree'), tree);
  const record = {
    format: 1,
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
