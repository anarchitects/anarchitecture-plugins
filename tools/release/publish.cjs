const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} = require('node:fs');
const { join } = require('node:path');
const {
  registry,
  repo,
  git,
  run,
  json,
  hash,
  tagParts,
  checkManifest,
  checkVersion,
} = require('./policy.cjs');
const { archive } = require('./candidate.cjs');
const {
  authorization,
  assertRelease,
  checkPublisher,
  verifyApproval,
} = require('./release.cjs');
const rust = require('./rust-proof.cjs');
const { route } = require('./verify.cjs');

function publish(root, item, file) {
  // A tiny trusted workspace. No candidate sources, plugins, scripts, lock,
  // npm configuration, node_modules or task cache are loaded by Nx.
  const write = (path, obj) =>
    writeFileSync(join(root, path), JSON.stringify(obj), { flag: 'wx' });
  mkdirSync(join(root, 'selected'));
  write('nx.json', {
    release: { projects: [item.project], projectsRelationship: 'independent' },
  });
  write('package.json', {
    name: 'publisher',
    private: true,
    workspaces: ['selected'],
  });
  write('selected/package.json', {
    name: item.name,
    version: item.version,
    nx: {
      name: item.project,
      targets: {
        'nx-release-publish': {
          executor: '@nx/js:release-publish',
          cache: false,
        },
      },
    },
  });
  const adapter = join(__dirname, 'npm-archive.cjs');
  chmodSync(adapter, 0o755);
  symlinkSync(adapter, join(root, 'node_modules/.bin/npm'));
  const env = { ...process.env };
  delete env.GH_TOKEN;
  execFileSync(
    process.execPath,
    [
      join(root, 'node_modules/.bin/nx'),
      'release',
      'publish',
      '--projects=' + item.project,
      '--registry=' + registry,
      '--tag=latest',
      '--access=public',
      '--yes',
    ],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...env,
        REAL_NPM: run('which', ['npm']),
        APPROVED_ARCHIVE: file,
        APPROVED_ITEM: JSON.stringify({
          name: item.name,
          version: item.version,
          sha256: item.sha256,
        }),
        PUBLISH_ROOT: root,
        PATH: join(root, 'node_modules/.bin') + ':' + process.env.PATH,
        NX_DAEMON: 'false',
        NX_NO_CLOUD: 'true',
        NX_SKIP_NX_CACHE: 'true',
        npm_config_dry_run: 'true',
        npm_config_ignore_scripts: 'true',
      },
    }
  );
}

function checkController(tag, sha, command, eventName, readGit = git) {
  const changes = readGit(
    'diff',
    '--name-only',
    sha,
    'HEAD',
    '--',
    'tools/release',
    '.github/workflows/publish.yml'
  );
  if (!changes) return;

  // The tag predates npm's observed serialization. Pin the entire corrected
  // controller on protected main, only for read-only checks of this release.
  assert(
    tag === rust.tag &&
      sha === 'b8cbb11ad53be2f64841fb7374eaaff49748ba46' &&
      ((command === 'verify-rust' && !eventName) ||
        (command === 'inspect' && eventName === 'workflow_dispatch')) &&
      changes === 'tools/release/publish.cjs\ntools/release/verify.cjs',
    'Changed publishing controller'
  );
  const pin = readGit('show', 'HEAD:.github/nx-rust-0.0.1-verifier.tree');
  assert.match(pin, /^[a-f0-9]{40}$/);
  assert.equal(
    readGit('rev-parse', 'HEAD:tools/release'),
    pin,
    'Unreviewed Rust verifier'
  );
}

async function main() {
  const env = process.env;
  const local = process.argv[2] === 'verify-rust';
  const tag = local ? rust.tag : env.RELEASE_TAG;
  tagParts(tag);
  const event = !local && env.GITHUB_EVENT_NAME === 'release';
  const ref = 'refs/tags/' + tag;
  if (local) {
    assert(!env.GITHUB_ACTIONS && !env.GITHUB_EVENT_NAME);
    assert.match(env.DIGEST, /^[a-f0-9]{64}$/);
    assert.equal(
      git('status', '--porcelain'),
      '',
      'Use a clean operator checkout'
    );
  } else {
    assert.equal(env.GITHUB_REPOSITORY, repo);
    assert.equal(env.GITHUB_REF, event ? ref : 'refs/heads/main');
  }
  const sha = git('rev-parse', ref + '^{commit}');
  if (event) assert.equal(sha, env.GITHUB_SHA);
  git('merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main');
  checkController(tag, sha, process.argv[2], env.GITHUB_EVENT_NAME);
  const { digest, base, runId } = authorization(sha);
  if (local)
    assert.equal(digest, env.DIGEST, 'Unexpected release authorization');
  const api = (path) =>
    JSON.parse(run('gh', ['api', 'repos/' + repo + '/' + path]));
  const release = api('releases/tags/' + tag);
  if (event) assert.equal(release.id, json(env.GITHUB_EVENT_PATH).release.id);
  const dir = env.RELEASE_DIR;
  mkdirSync(dir, { recursive: !local, mode: 0o700 });
  const download = (name) => {
    const file = join(dir, name);
    run('gh', [
      'release',
      'download',
      tag,
      '--repo',
      repo,
      '--pattern',
      name,
      '--output',
      file,
    ]);
    return file;
  };
  const path = download('record.json');
  assert.equal(hash(readFileSync(path)), digest, 'Changed release record');
  const record = json(path);
  assert(
    record.format === 1 &&
      record.repo === repo &&
      record.base === base &&
      record.tree === git('rev-parse', sha + '^{tree}') &&
      record.runId === runId &&
      record.registry === registry &&
      record.channel === 'latest'
  );
  const item = record.items.find((p) => p.tag === tag);
  assert(
    item && /^packages\/[a-z0-9-]+$/.test(item.root),
    'Missing approved project'
  );
  checkVersion(item, record.mode === 'manual-hold');
  assert.equal(
    item.archive,
    item.name.slice(1).replace('/', '-') + '-' + item.version + '.tgz'
  );
  const manifest = JSON.parse(
    git('show', sha + ':' + item.root + '/package.json')
  );
  checkManifest(manifest, item);
  const previous = JSON.parse(
    git('show', base + ':' + item.root + '/package.json')
  );
  checkManifest(previous, { ...item, version: item.previous });
  assertRelease(release, item, digest);
  const file = download(item.archive);
  archive(file, item, manifest);
  const write = process.argv[2] === 'upload';
  let proof;
  if (tag === rust.tag) {
    assert(!write, 'Initial Rust upload is manual only');
    rust.checkTag(git, api('git/ref/tags/' + tag).object, sha, record);
    verifyApproval(runId, base, digest);
    const artifact = rust.artifactId(release.body);
    const bundle = download(rust.asset);
    rust.checkVerifier();
    proof = await rust.verifyProof({ record, digest }, artifact, bundle);
    assertRelease(release, item, digest, proof.bundleSha256);
    proof.bundle = json(bundle);
  }
  let result = await route(record, item, sha, event, { proof });
  if (result.action === 'publish') {
    checkPublisher();
    assert(
      event && record.mode === 'oidc' && (!write || digest === env.DIGEST),
      'Missing release authorization'
    );
    verifyApproval(runId, base, digest);
    const remote = api('git/ref/tags/' + tag);
    assert.equal(remote.object.sha, git('rev-parse', ref), 'Moved release tag');
  }
  if (write && result.action === 'publish') {
    publish(join(env.RUNNER_TEMP, 'publisher'), item, file);
    result = await route(record, item, sha, false);
  }
  const receipt = {
    digest,
    tag,
    sha,
    release: release.html_url,
    sha256: item.sha256,
    run: env.GITHUB_RUN_ID,
    attempt: env.GITHUB_RUN_ATTEMPT,
    ...(proof
      ? {
          base,
          tree: record.tree,
          package: item.name,
          version: item.version,
          registry: record.registry,
          channel: record.channel,
          invocation: proof.invocationId,
          bundleSha256: proof.bundleSha256,
          integrity: item.integrity,
        }
      : {}),
    ...result,
  };
  if (local) {
    console.log(JSON.stringify(receipt, null, 2));
    return;
  }
  appendFileSync(env.GITHUB_STEP_SUMMARY, JSON.stringify(receipt) + '\n');
  appendFileSync(
    env.GITHUB_OUTPUT,
    'action=' + result.action + '\ndigest=' + digest + '\n'
  );
  if (result.action === 'manual-hold') {
    appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      'Hold the first upload. Verify provenance and obtain separate owner authorization for ' +
        item.archive +
        '.\n'
    );
    assert(event, 'Manual upload has not been verified');
  }
}
module.exports = { publish, checkController };
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
