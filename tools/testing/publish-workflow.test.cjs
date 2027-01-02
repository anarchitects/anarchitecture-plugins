const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  readdirSync,
} = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { parse } = require('yaml');
const {
  tagParts,
  selection,
  checkVersion,
  checkManifest,
  commit,
  history,
  metadata,
  json,
  registry,
  repo,
  integrity,
  hash,
  npmModule,
  git,
} = require('../release/policy.cjs');
const { route, provenance } = require('../release/verify.cjs');
const { checkController } = require('../release/publish.cjs');
const { archiveArgs } = require('../release/npm-archive.cjs');
const {
  authorization,
  assertRelease,
  checkPublisher,
  checkApproval,
  needsRelease,
} = require('../release/release.cjs');
const {
  inspect,
  manifestBumps,
  releaseLockfile,
} = require('../release/candidate.cjs');
const workflow = (name) =>
  parse(readFileSync('.github/workflows/' + name + '.yml', 'utf8'));
const release = workflow('release');
const publish = workflow('publish');
const types = json('nx.json').release.conventionalCommits.types;
const intent = { projects: 'nx-rust', first: 'true', specifier: '0.0.1' };
const projects = ['nx-js', 'nx-nest', 'nx-rust'];
const sha = 'a'.repeat(40);
const bytes = Buffer.from('approved archive');
const item = {
  project: 'nx-nest',
  name: '@anarchitects/nest',
  previous: '0.2.0',
  version: '0.2.1',
  tag: 'nx-nest@0.2.1',
  archive: 'anarchitects-nest-0.2.1.tgz',
  sha256: hash(bytes),
  integrity: integrity(bytes),
};
const initial = {
  ...item,
  name: '@anarchitects/nx-rust',
  project: 'nx-rust',
  previous: '0.0.0',
  version: '0.0.1',
  tag: 'nx-rust@0.0.1',
};
const existing = { mode: 'oidc' };
const held = { mode: 'manual-hold' };
const response = (body, status = 200) => ({
  status,
  json: async () => body,
  arrayBuffer: async () => body,
});

test('release credentials and candidate execution run on separate runners', () => {
  const { prepare, inspect, release: apply } = release.jobs;
  assert.equal(apply.environment, 'shared-bot-release');
  assert.equal(apply.needs, 'inspect');
  assert.equal(inspect.needs, 'prepare');
  assert.match(apply.if, /outputs.mode == 'oidc'/);
  assert.match(apply.name, /inspect.outputs.digest/);
  assert.match(
    apply.if,
    /refs\/heads\/main.*github.ref_protected.*github.run_attempt == 1/
  );
  assert.equal(release.permissions.contents, 'read');
  assert.equal(release.permissions['id-token'], undefined);
  assert.doesNotMatch(
    JSON.stringify([prepare, inspect]),
    /private-key|secrets\.|id-token|shared-bot-release/
  );
  assert.match(JSON.stringify(prepare), /yarn install --immutable/);
  assert.match(JSON.stringify(prepare), /upload-artifact/);
  assert.match(JSON.stringify(apply), /create-github-app-token/);
  for (const job of [apply, inspect, publish.jobs.publish]) {
    const checkout = job.steps.find((s) =>
      s.uses?.startsWith('actions/checkout')
    );
    assert.equal(checkout.with['persist-credentials'], false);
    assert.doesNotMatch(
      JSON.stringify(job),
      /yarn install|npm ci|actions\/cache|nx build|pull_request_target/
    );
  }
  for (const name of ['ci', 'main'])
    assert.match(JSON.stringify(workflow(name)), /prepare.cjs pr/);
});

test('manual dispatch can only verify and tag pushes never trigger publication', () => {
  assert.deepEqual(publish.on.release.types, ['published']);
  assert.deepEqual(Object.keys(publish.on.workflow_dispatch.inputs), ['tag']);
  assert.equal(publish.on.push, undefined);
  assert.equal(publish.concurrency['cancel-in-progress'], false);
  assert.match(
    publish.concurrency.group,
    /inputs.tag \|\| github.event.release.tag_name/
  );
  assert.equal(publish.permissions['id-token'], undefined);
  for (const [name, job] of Object.entries(publish.jobs)) {
    if (name !== 'publish')
      assert.equal(job.permissions?.['id-token'], undefined);
  }
  const job = publish.jobs.publish;
  assert.equal(job.permissions['id-token'], 'write');
  assert.equal(job.environment, 'npm-publish');
  for (const route of [publish.jobs.tools, job]) {
    assert(
      route.if.includes("github.event.release.tag_name != 'nx-rust@0.0.1'")
    );
    assert(route.if.includes("github.ref != 'refs/tags/nx-rust@0.0.1'"));
  }
  assert.match(job.if, /github.event_name == 'release'.*action == 'publish'/);
  assert.match(JSON.stringify(publish.jobs.tools), /ref":"[a-f0-9]{40}"/);
});

test('resolve all seven actual public project names separately from their npm names', () => {
  const names = [];
  for (const dir of readdirSync('packages', { withFileTypes: true }).filter(
    (d) => d.isDirectory()
  )) {
    const pkg = json('packages/' + dir.name + '/package.json');
    if (pkg.private) continue;
    const project = pkg.nx.name;
    checkManifest(pkg, { project, name: pkg.name, version: pkg.version });
    assert.deepEqual(tagParts(project + '@' + pkg.version), {
      project,
      version: pkg.version,
    });
    names.push(project);
  }
  assert.deepEqual(names.sort(), [
    'governance-adapter-nx',
    'governance-extension-nx',
    'nx-governance',
    'nx-js',
    'nx-nest',
    'nx-rust',
    'nx-typeorm',
  ]);
  assert.equal(json('packages/nest/package.json').name, item.name);
  for (const change of [
    { private: true },
    { version: '0.0.0' },
    { name: '@anarchitects/other' },
    { publishConfig: { access: 'public', registry: 'elsewhere' } },
    { scripts: { prepare: 'run' } },
  ]) {
    assert.throws(() =>
      checkManifest(
        {
          ...json('packages/nest/package.json'),
          version: item.version,
          ...change,
        },
        item
      )
    );
  }
});
for (const tag of [
  '',
  'main',
  '1.2.3',
  '@1.2.3',
  'nx-js@',
  'nx-js@latest',
  'nx-js@1.2.3\ninjected=true',
  '$(exit 0)@1.2.3',
  '--all@1.2.3',
  'nx-*@1.2.3',
  'nx-js,nx-nest@1.2.3',
  'nx-js@01.2.3',
]) {
  test('reject tag ' + JSON.stringify(tag), () =>
    assert.throws(() => tagParts(tag))
  );
}
test('parse historical prereleases and metadata without authorizing new initial prereleases', () => {
  for (const version of ['1.2.3-beta.1', '1.2.3+build.1'])
    assert.equal(tagParts('nx-js@' + version).version, version);
  for (const version of ['0.0.1-beta.0', '0.0.0', '0.1.0', '1.0.0'])
    assert.throws(() =>
      checkVersion({ ...initial, version, tag: 'nx-rust@' + version }, true)
    );
  assert.throws(() =>
    checkVersion({ ...item, version: '1.0.0', tag: 'nx-nest@1.0.0' }, false)
  );
  checkVersion(item, false);
  checkVersion(initial, true);
});
test('reject overrides, option injection and contradictory scopes', () => {
  assert.deepEqual(selection(intent, projects), {
    projects: ['nx-rust'],
    first: true,
  });
  for (const change of [
    { projects: '' },
    { projects: 'nx-js,nx-rust' },
    { projects: '--all' },
    { projects: 'rust' },
    { specifier: 'minor' },
    { specifier: '--yes' },
    { specifier: '' },
    { first: 'false' },
  ])
    assert.throws(() => selection({ ...intent, ...change }, projects));
  assert.deepEqual(
    selection(
      { first: 'false', projects: 'nx-js,nx-nest', specifier: '' },
      projects
    ).projects,
    ['nx-js', 'nx-nest']
  );
});
test('exact scopes, explicit types and separate initialization for mixed histories', () => {
  const check = (message, touched = []) =>
    commit(message, projects, ['nx-rust'], touched, types);
  check('docs: repository changes');
  check('init(nx-rust): introduce', ['nx-rust']);
  check('fix(nx-nest)!: changed interface', ['nx-nest']);
  for (const message of [
    'unknown: new',
    'fix(nest): wrong',
    'fix(@anarchitects/nest): wrong',
    'init(nx-js): released',
    'init: unscoped',
    'init(nx-rust)!: breaking',
    'init(nx-rust): new\n\nBREAKING CHANGE: no',
    'init(nx-rust): new\nBREAKING-CHANGE: no',
  ])
    assert.throws(() => check(message));
  assert.throws(() => check('feat(nx-rust): new', ['nx-rust']));
  assert.throws(() => check('init(nx-rust): both', ['nx-js', 'nx-rust']));
  assert.throws(() => check('fix(nx-js): other', ['nx-nest']));
});
test('first-release history requires all three sources to agree', () => {
  const check = (tags = [], releases = [], npm = null) =>
    history('nx-rust', '0.0.0', true, tags, releases, npm);
  check(['nx-js@1.2.3']);
  assert.throws(() => check([initial.tag]));
  assert.throws(() => check([], [{ tag_name: initial.tag, draft: true }]));
  assert.throws(() => check([], [], {}));
  const tag = 'nx-nest@0.2.0';
  const normal = (tags, releases, npm) =>
    history('nx-nest', '0.2.0', false, tags, releases, npm);
  normal([tag], [{ tag_name: tag }], prior());
  assert.throws(() => normal([tag], [{ tag_name: tag }], null));
  assert.throws(() => normal([tag, item.tag], [{ tag_name: tag }], prior()));
  assert.throws(() => normal([tag], [], prior()));
  assert.throws(() => normal([], [{ tag_name: tag }], prior()));
});

function prior() {
  return {
    name: item.name,
    versions: { '0.2.0': { version: '0.2.0' } },
    'dist-tags': { latest: '0.2.0' },
  };
}
const absent = async () => response({ error: 'Not found' }, 404);
test('registry and transport failures never select a publication path', async () => {
  for (const request of [
    async () => response({}, 401),
    async () => response({}, 503),
    async () => response({}, 404),
    async () => response({}),
    async () => {
      throw new Error('timeout');
    },
    async () => response({ ...prior(), name: 'unrelated' }),
  ])
    await assert.rejects(metadata(item.name, request));
  await assert.rejects(route(existing, item, sha, true, { request: absent }));
});
test('initial release stays held on duplicate events and recovery, existing upload requires event intent', async () => {
  for (const allow of [true, true, false])
    assert.equal(
      (await route(held, initial, sha, allow, { request: absent })).action,
      'manual-hold'
    );
  const request = async () => response(prior());
  await assert.rejects(route(existing, item, sha, false, { request }));
  assert.equal(
    (await route(existing, item, sha, true, { request })).action,
    'publish'
  );
  await assert.rejects(route(existing, initial, sha, true, { request }));
});

function published(p = item) {
  const repository = 'https://github.com/' + repo;
  const ref = 'refs/tags/' + p.tag;
  const path = '.github/workflows/publish.yml';
  const predicateType = 'https://slsa.dev/provenance/v1';
  const tarball =
    registry + p.name + '/-/' + p.name.split('/')[1] + '-' + p.version + '.tgz';
  const url =
    registry +
    '-/npm/v1/attestations/' +
    p.name.replace('/', '%2f') +
    '@' +
    p.version;
  const version = {
    name: p.name,
    version: p.version,
    dist: { tarball, integrity: p.integrity, attestations: { url } },
  };
  const data = {
    name: p.name,
    versions: { [p.version]: version },
    'dist-tags': { latest: p.version },
  };
  const statement = {
    _type: 'https://in-toto.io/Statement/v1',
    predicateType,
    subject: [
      {
        name: 'pkg:npm/%40' + p.name.slice(1) + '@' + p.version,
        digest: { sha512: hash(bytes, 'sha512', 'hex') },
      },
    ],
    predicate: {
      buildDefinition: {
        buildType:
          'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: { workflow: { ref, repository, path } },
        internalParameters: { github: { event_name: 'release' } },
        resolvedDependencies: [
          { uri: 'git+' + repository + '@' + ref, digest: { gitCommit: sha } },
        ],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId: repository + '/actions/runs/10/attempts/1' },
      },
    },
  };
  const fixture = {
    version,
    data,
    statement,
    bytes,
    verify: async (bundle, policy) => {
      assert.equal(
        policy.certificateIssuer,
        'https://token.actions.githubusercontent.com'
      );
      const re = new RegExp(policy.certificateIdentityURI);
      assert(re.test(repository + '/' + path + '@' + ref));
      assert(!re.test(repository + '/' + path + '@' + ref + '-other'));
    },
    request: async (address) => {
      if (address === registry + p.name.replace('/', '%2f'))
        return response(data);
      if (address === tarball) return response(fixture.bytes);
      assert.equal(address, url);
      const bundle = {
        dsseEnvelope: {
          payloadType: 'application/vnd.in-toto+json',
          payload: Buffer.from(JSON.stringify(statement)).toString('base64'),
        },
      };
      return response({ attestations: [{ predicateType, bundle }] });
    },
  };
  return fixture;
}
test('verify existing bytes for upload retries and the manual handoff without moving latest', async () => {
  for (const [record, p] of [
    [existing, item],
    [
      held,
      {
        ...initial,
        project: 'nx-example',
        name: '@anarchitects/example',
        tag: 'nx-example@0.0.1',
      },
    ],
  ]) {
    for (const allow of [false, true])
      assert.equal(
        (await route(record, p, sha, allow, published(p))).action,
        'verified'
      );
  }
});
test('only the pinned read-only verifier can differ from the first Rust tag', () => {
  const released = 'b8cbb11ad53be2f64841fb7374eaaff49748ba46';
  const paths = [
    'candidate',
    'checks',
    'prepare',
    'publish',
    'release',
    'verify',
  ]
    .map((name) => 'tools/release/' + name + '.cjs')
    .join('\n');
  const pin = readFileSync(
    '.github/nx-rust-0.0.1-verifier.tree',
    'utf8'
  ).trim();
  const read =
    (changes = paths, tree = pin) =>
    (command, ...args) => {
      if (command === 'diff') {
        assert.deepEqual(args.slice(-2), [
          'tools/release',
          '.github/workflows/publish.yml',
        ]);
        return changes;
      }
      if (command === 'show') {
        assert.equal(args[0], 'HEAD:.github/nx-rust-0.0.1-verifier.tree');
        return pin;
      }
      assert.deepEqual([command, ...args], ['rev-parse', 'HEAD:tools/release']);
      return tree;
    };
  const dispatch = 'workflow_dispatch';
  checkController(item.tag, sha, 'upload', 'release', read(''));
  checkController(initial.tag, released, 'inspect', dispatch, read());
  checkController(initial.tag, released, 'verify-rust', undefined, read());
  for (const args of [
    [item.tag, released, 'inspect', dispatch, read()],
    [initial.tag, sha, 'inspect', dispatch, read()],
    [initial.tag, released, 'inspect', 'release', read()],
    [initial.tag, released, 'upload', dispatch, read()],
    [initial.tag, released, 'verify-rust', 'release', read()],
    [
      initial.tag,
      released,
      'inspect',
      dispatch,
      read(paths + '\n.github/workflows/publish.yml'),
    ],
    [initial.tag, released, 'inspect', dispatch, read(paths, sha)],
  ])
    assert.throws(
      () => checkController(...args),
      /Changed publishing controller|Unreviewed Rust verifier/
    );
});

test('Rust permits only the two empty npm defaults missing from the signed original', async () => {
  const proof = {
    invocationId: 'approved invocation',
    bundle: {
      dsseEnvelope: { signatures: [{ sig: 'signed' }], payload: 'original' },
      verificationMaterial: {
        timestampVerificationData: {},
        certificate: { rawBytes: 'certificate' },
        tlogEntries: [{ logIndex: '1' }],
      },
    },
  };
  const original = structuredClone(proof.bundle);
  const check = (bundle) =>
    provenance(
      {
        attestations: [
          { predicateType: 'https://slsa.dev/provenance/v1', bundle },
        ],
      },
      initial,
      sha,
      undefined,
      proof
    );
  const published = structuredClone(original);
  published.dsseEnvelope.signatures[0].keyid = '';
  published.verificationMaterial.timestampVerificationData.rfc3161Timestamps =
    [];
  const snapshot = structuredClone(published);
  assert.equal(await check(published), proof.invocationId);
  assert.deepEqual(published, snapshot);
  assert.deepEqual(proof.bundle, original);
  for (const change of [
    (b) => (b.dsseEnvelope.signatures[0].keyid = 'different'),
    (b) => (b.dsseEnvelope.signatures[0].keyid = null),
    (b) => (b.dsseEnvelope.signatures[0].sig = 'changed'),
    (b) => b.dsseEnvelope.signatures.push({ sig: 'extra' }),
    (b) => (b.dsseEnvelope.payload = 'changed'),
    (b) =>
      (b.verificationMaterial.timestampVerificationData.rfc3161Timestamps = ''),
    (b) =>
      b.verificationMaterial.timestampVerificationData.rfc3161Timestamps.push(
        {}
      ),
    (b) => (b.verificationMaterial.certificate.rawBytes = 'changed'),
    (b) => (b.verificationMaterial.tlogEntries[0].logIndex = '2'),
    (b) => (b.extra = []),
  ]) {
    const changed = structuredClone(published);
    change(changed);
    await assert.rejects(check(changed), /provenance mismatch/);
  }
});

test('Rust requires the same verified release bundle on duplicate events and verification dispatch', async () => {
  const f = published(initial);
  const url = f.version.dist.attestations.url;
  const { bundle } = (await (await f.request(url)).json()).attestations[0];
  await assert.rejects(route(held, initial, sha, false, f), /Missing verified/);
  f.proof = { bundle, invocationId: 'approved invocation' };
  for (const allow of [false, true])
    assert.deepEqual(await route(held, initial, sha, allow, f), {
      action: 'verified',
      invocation: 'approved invocation',
    });
  f.data['dist-tags'].latest = '0.0.2';
  f.data.versions['0.0.2'] = { version: '0.0.2' };
  await assert.rejects(route(held, initial, sha, false, f), /wrong latest/);
  f.historical = true;
  await assert.rejects(route(held, initial, sha, true, f), /wrong latest/);
  assert.deepEqual(await route(held, initial, sha, false, f), {
    action: 'verified-history',
    invocation: 'approved invocation',
    latest: '0.0.2',
  });
  f.data['dist-tags'].latest = initial.version;
  f.bytes = Buffer.from('other');
  await assert.rejects(route(held, initial, sha, false, f), /archive mismatch/);
  f.bytes = bytes;
  f.statement.subject[0].name = 'other';
  await assert.rejects(
    route(held, initial, sha, true, f),
    /provenance mismatch/
  );
});

test('fail on changes to public bytes, channel, signature, subject, source or workflow', async () => {
  for (const change of [
    (f) => (f.bytes = Buffer.from('changed')),
    (f) => (f.version.dist.integrity = 'bad'),
    (f) => (f.data['dist-tags'].latest = '0.2.0'),
    (f) => (f.version.dist.attestations = null),
    (f) => (f.version.dist.tarball = 'https://unexpected.invalid/'),
    (f) =>
      (f.verify = async () => {
        throw new Error('bad signature');
      }),
    (f) => f.statement.subject.push({}),
    (f) => (f.statement.subject[0].digest.sha512 = 'bad'),
    (f) =>
      (f.statement.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit =
        'wrong'),
    (f) =>
      (f.statement.predicate.buildDefinition.externalParameters.workflow.path =
        'other.yml'),
    (f) =>
      (f.statement.predicate.buildDefinition.externalParameters.workflow.ref =
        'refs/heads/main'),
  ]) {
    const fixture = published();
    change(fixture);
    await assert.rejects(route(existing, item, sha, true, fixture));
  }
});

test('Nx receives an archive-only npm adapter even for manifests disabling provenance', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, item.archive);
  writeFileSync(file, bytes);
  const call = (args) => archiveArgs(args, root, item, file);
  const args = [
    'publish',
    join(root, 'selected'),
    '--json',
    '--@anarchitects:registry=' + registry,
    '--tag=latest',
    '--access=public',
  ];
  const command = call(args);
  assert.equal(command[1], file);
  assert(
    command.includes('--ignore-scripts') && command.includes('--provenance')
  );
  assert.throws(() => call(['dist-tag', 'add', item.name, 'latest']));
  assert.throws(() => call([...args, '--force']));
  writeFileSync(file, 'changed');
  assert.throws(() => call(args));
});

test('GitHub Release recovery needs the bot, exact tag and both approved assets', () => {
  const release = {
    author: { login: 'anarchitects-bot[bot]' },
    tag_name: item.tag,
    assets: [
      {
        name: item.archive,
        state: 'uploaded',
        digest: 'sha256:' + item.sha256,
      },
      { name: 'record.json', state: 'uploaded', digest: 'sha256:abc' },
    ],
  };
  assertRelease(release, item, 'abc');
  for (const patch of [
    { draft: true },
    { tag_name: 'other' },
    { author: { login: 'other' } },
    { assets: [] },
  ])
    assert.throws(() => assertRelease({ ...release, ...patch }, item, 'abc'));
  assert.throws(() => assertRelease(release, item, 'different'));
});

function temporaryRepository(t) {
  const cwd = process.cwd();
  const temp = mkdtempSync(join(tmpdir(), 'candidate-'));
  const index = process.env.GIT_INDEX_FILE;
  t.after(() => {
    process.chdir(cwd);
    if (index) process.env.GIT_INDEX_FILE = index;
    else delete process.env.GIT_INDEX_FILE;
    rmSync(temp, { recursive: true, force: true });
  });
  process.chdir(temp);
  process.env.GIT_INDEX_FILE = join(temp, 'fixture.index');
  git('init', '--initial-branch=main');
  git('config', 'user.name', 'Local fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  return temp;
}

test('only an exact sibling bump can update the Yarn workspace and its dependent', (t) => {
  const host = {
    name: '@anarchitects/host',
    root: 'packages/host',
    previous: '0.2.0',
    version: '0.2.1',
  };
  const dep = {
    name: '@anarchitects/lib',
    root: 'packages/lib',
    previous: '0.1.0',
    version: '0.1.1',
  };
  const original = {
    version: '0.2.0',
    dependencies: { [dep.name]: dep.previous },
  };
  const next = {
    version: host.version,
    dependencies: { [dep.name]: dep.version },
  };
  const bumps = manifestBumps(original, next, host, [host, dep]);
  assert.deepEqual(bumps, [{ host, dep }]);
  for (const bad of [original.dependencies, {}, { [dep.name]: '^0.1.1' }])
    assert.throws(
      () =>
        manifestBumps(original, { ...next, dependencies: bad }, host, [dep]),
      /manifest edit/
    );
  assert.throws(
    () => manifestBumps(original, next, host, [host]),
    /manifest edit/
  );
  assert.equal(releaseLockfile(sha, []), undefined);

  temporaryRepository(t);
  const lock = (
    v
  ) => `"@anarchitects/lib@npm:${v}, @anarchitects/lib@workspace:packages/lib":
  resolution: "@anarchitects/lib@workspace:packages/lib"

"@anarchitects/host@workspace:packages/host":
  resolution: "@anarchitects/host@workspace:packages/host"
  dependencies:
    "@anarchitects/lib": "npm:${v}"
    external: "npm:0.1.0"

"other@workspace:packages/other":
  resolution: "other@workspace:packages/other"
  dependencies:
    "@anarchitects/lib": "npm:0.1.0"
`;
  const before = lock(dep.previous);
  function project(source) {
    writeFileSync('yarn.lock', source);
    git('add', 'yarn.lock');
    return releaseLockfile(git('write-tree'), bumps);
  }
  assert.equal(project(before), lock(dep.version));
  for (const bad of [
    before.replace('lib@npm:0.1.0', 'lib@npm:0.0.9'),
    before.replace('  dependencies:', '  peerDependencies:'),
    before.replace('    "@anarchitects/lib": "npm:0.1.0"', ''),
    before.replace('    external:', '    "@anarchitects/lib":'),
    before + '\n' + before,
  ])
    assert.throws(() => project(bad), /Yarn/);
});

test('reconstruct the approved tree, bind the record to the tag and reject a stale or altered candidate', (t) => {
  const manifest = json('packages/rust/package.json');
  const temp = temporaryRepository(t);
  const dir = join(temp, 'artifacts');
  const root = 'packages/rust';
  const file = root + '/package.json';
  mkdirSync(root, { recursive: true });
  mkdirSync(join(dir, 'package'), { recursive: true });
  writeFileSync(file, JSON.stringify({ ...manifest, version: '0.0.0' }));
  git('add', file);
  git('commit', '-m', 'init(nx-rust): sample');
  const base = git('rev-parse', 'HEAD');
  const runId = '123';
  const expected = { base, runId, intent };
  const proposed = JSON.stringify({ ...manifest, version: '0.0.1' });
  writeFileSync(file, proposed);
  git('add', file);
  const tree = git('write-tree');
  writeFileSync(join(dir, 'nx-rust.json'), proposed);
  writeFileSync(join(dir, 'package/package.json'), proposed);
  writeFileSync(join(dir, 'package/README.md'), 'Installation');
  const archive = 'anarchitects-nx-rust-0.0.1.tgz';
  const path = join(dir, archive);
  npmModule('tar').create({ file: path, cwd: dir, sync: true, gzip: true }, [
    'package/package.json',
    'package/README.md',
  ]);
  const data = readFileSync(path);
  const checks = [
    'build',
    'lint',
    'typecheck',
    'test',
    'test-release-workflows',
    'pack',
    'test-package',
  ];
  const p = {
    ...initial,
    root,
    notes: 'Initial release',
    archive,
    checks,
    sha256: hash(data),
    integrity: integrity(data),
  };
  const record = {
    format: 1,
    repo,
    registry,
    ...expected,
    selected: ['nx-rust'],
    channel: 'latest',
    mode: 'manual-hold',
    tree,
    items: [p],
  };
  const save = (r) =>
    writeFileSync(join(dir, 'record.json'), JSON.stringify(r));
  save(record);
  const { digest } = inspect(dir, expected);
  assert.throws(() => authorization(base));
  assert.throws(() => inspect(dir, { ...expected, base: sha }));
  assert.throws(() => inspect(dir, { ...expected, runId: '321' }));
  for (const patch of [
    { channel: 'next' },
    { mode: 'oidc' },
    { tree: sha },
    { items: [{ ...p, checks: [] }] },
  ]) {
    save({ ...record, ...patch });
    assert.throws(() => inspect(dir, expected));
  }
  save({ ...record, items: [{ ...p, notes: 'new' }] });
  assert.throws(() => inspect(dir, { ...expected, digest }), /Changed record/);
  save(record);
  writeFileSync(
    join(dir, 'nx-rust.json'),
    JSON.stringify({ ...manifest, version: '0.0.1', private: true })
  );
  assert.throws(() => inspect(dir, expected), /manifest edit/);
  writeFileSync(join(dir, 'nx-rust.json'), proposed);
  inspect(dir, { ...expected, digest });
  git(
    'commit',
    '-m',
    'chore: publish\n\nRelease-Record: ' + digest + '\nRelease-Run: ' + runId
  );
  git('tag', '-a', p.tag, '-m', p.tag);
  const released = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-m', 'docs: later main');
  git('branch', p.tag);
  const tagged = git('rev-parse', 'refs/tags/' + p.tag + '^{commit}');
  assert.equal(tagged, released);
  const rust = require('../release/rust-proof.cjs');
  const bound = {
    ...record,
    items: [
      {
        ...p,
        sha256:
          'f24144fc721b65384139292c6669a7d9dce6148b825db1e980891600990574df',
      },
    ],
  };
  const remote = { type: 'tag', sha: git('rev-parse', 'refs/tags/' + p.tag) };
  rust.checkTag(git, remote, tagged, bound);
  for (const changed of [{ type: 'commit' }, { sha: base }])
    assert.throws(() =>
      rust.checkTag(git, { ...remote, ...changed }, tagged, bound)
    );
  for (const changed of [{ tree: base }, { base: tagged }])
    assert.throws(() =>
      rust.checkTag(git, remote, tagged, { ...bound, ...changed })
    );
  assert.throws(() => rust.checkTag(git, remote, base, bound));
  assert.deepEqual(authorization(tagged), { base, runId, digest });
  const existingRelease = {
    tag_name: p.tag,
    author: { login: 'anarchitects-bot[bot]' },
    assets: [
      { name: p.archive, state: 'uploaded', digest: 'sha256:' + p.sha256 },
      { name: 'record.json', state: 'uploaded', digest: 'sha256:' + digest },
    ],
  };
  const signature = hash('proof');
  existingRelease.body = 'Notes\r\n\r\nCandidate artifact 123';
  assert.equal(rust.artifactId(existingRelease.body), '123');
  assert.throws(() => rust.artifactId('Notes'));
  assert.throws(() => rust.artifactId('Notes\n\nCandidate artifact 0'));
  assert.throws(() => assertRelease(existingRelease, p, digest, signature));
  existingRelease.assets.push({
    name: 'rust.sigstore.json',
    state: 'uploaded',
    digest: 'sha256:' + signature,
  });
  assertRelease(existingRelease, p, digest, signature);
  assert.throws(() => assertRelease(existingRelease, p, digest, hash('other')));
  assert.equal(needsRelease(p, undefined, runId, tagged, digest), true);
  assert.equal(needsRelease(p, existingRelease, runId, tagged, digest), false);
  assert.throws(() =>
    needsRelease(p, existingRelease, runId, tagged, 'changed')
  );
  assert.throws(
    () => needsRelease(p, undefined, runId, base, digest),
    /Wrong recovery commit/
  );
  assert.throws(
    () => needsRelease(p, existingRelease, '', base, digest),
    /already exists/
  );
  writeFileSync(path, 'other');
  assert.throws(() => inspect(dir, { ...expected, digest }), /Changed archive/);
});

test('the release run, approval, branch, candidate digest and reviewer must match', () => {
  const run = {
    path: '.github/workflows/release.yml',
    event: 'workflow_dispatch',
    head_branch: 'main',
    head_sha: sha,
    run_attempt: 1,
  };
  const job = {
    head_sha: sha,
    status: 'in_progress',
    name: 'Approve release ' + item.sha256,
  };
  const review = {
    user: { id: 5003361 },
    state: 'approved',
    environments: [{ name: 'shared-bot-release' }],
  };
  const check = (r = run, reviews = [review], jobs = [job]) =>
    checkApproval(r, reviews, jobs, sha, item.sha256);
  check();
  assert.throws(() => check({ ...run, head_sha: 'changed' }));
  assert.throws(() => check({ ...run, head_branch: 'other' }));
  assert.throws(() => check({ ...run, run_attempt: 2 }));
  assert.throws(() => check(run, []));
  assert.throws(() => check(run, [{ ...review, user: { id: 2 } }]));
  assert.throws(() => check(run, [{ ...review, state: 'rejected' }]));
  assert.throws(() =>
    check(run, [review], [{ ...job, name: 'Approve release other' }])
  );
});

test('missing or branch-accessible publishing environments cannot receive publication credentials', () => {
  const check = (type, bypass = false) =>
    checkPublisher((path) =>
      path.endsWith('branch-policies')
        ? { total_count: 1, branch_policies: [{ type }] }
        : {
            can_admins_bypass: bypass,
            deployment_branch_policy: { custom_branch_policies: true },
          }
    );
  check('tag');
  assert.throws(() => check('branch'));
  assert.throws(() => check('tag', true));
  assert.throws(() =>
    checkPublisher(() => {
      throw new Error('not found');
    })
  );
});

test('a later version on a different channel stops a stale upload', async () => {
  const state = prior();
  state.versions['0.3.0'] = { version: '0.3.0' };
  await assert.rejects(
    route(existing, item, sha, true, { request: async () => response(state) })
  );
});

test('reuse only successful Main CI for the exact integrated tree and affected range', (t) => {
  const { sourceCI, sourceOnly } = require('../release/checks.cjs');
  const main = workflow('main');
  const env = main.jobs.checks.steps.find(
    (s) => s.name === 'Run affected tasks'
  ).env;
  assert.equal(main['run-name'], 'Main CI ' + env.NX_BASE + '..' + env.NX_HEAD);
  assert.equal(env.NX_BASE, '${{ github.event.pull_request.base.sha }}');
  assert.equal(env.NX_HEAD, '${{ github.sha }}');
  // An Nx agent can have only the tested commit. Own the comparison range.
  temporaryRepository(t);
  git('commit', '--allow-empty', '-m', 'base');
  const parent = git('rev-parse', 'HEAD');
  const lookup = t.mock.fn();
  assert.equal(sourceCI('HEAD', lookup), undefined);
  assert.equal(lookup.mock.callCount(), 0);
  writeFileSync('app.txt', 'integrated change');
  git('add', 'app.txt');
  git('commit', '-m', 'integrate change');
  const tree = git('rev-parse', 'HEAD^{tree}');
  const result = {
    display_title: 'Main CI ' + parent + '..' + sha,
    path: '.github/workflows/main.yml',
    event: 'pull_request',
    status: 'completed',
    conclusion: 'success',
    head_sha: 'b'.repeat(40),
    head_repository: { full_name: repo },
    id: 11,
    run_attempt: 2,
  };
  const merge = {
    tree: { sha: tree },
    parents: [{ sha: parent }, { sha: result.head_sha }],
  };
  const job = {
    id: 12,
    name: 'checks',
    conclusion: 'success',
    head_sha: result.head_sha,
    steps: [
      'Check formatting and release workflow handoff',
      'Run affected tasks',
    ].map((name) => ({ name, conclusion: 'success' })),
  };
  const find = (patch = {}, commit = merge, checks = job) =>
    sourceCI('HEAD', (path) => {
      if (path === 'git/commits/' + sha) return commit;
      if (path === 'actions/runs/11/attempts/2/jobs') return { jobs: [checks] };
      assert.match(path, /^actions\/workflows\/main.yml\/runs/);
      return { workflow_runs: [{ ...result, ...patch }] };
    });
  assert.deepEqual(find(), {
    runId: '11',
    attempt: 2,
    job: 12,
    merge: sha,
    tree,
  });
  for (const patch of [
    { display_title: 'Main CI' },
    { path: 'other' },
    { event: 'push' },
    { head_repository: { full_name: 'fork' } },
    { status: 'queued' },
    { conclusion: 'failure' },
    { head_sha: sha },
  ])
    assert.equal(find(patch), undefined);
  assert.equal(find({}, { ...merge, tree: { sha } }), undefined);
  assert.equal(find({}, { ...merge, parents: [] }), undefined);
  assert.equal(find({}, merge, { ...job, steps: [] }), undefined);
  assert.equal(
    sourceCI('HEAD', () => {
      throw Error('offline');
    }),
    undefined
  );
  const pkg = { version: '0.0.1', dependencies: { other: '0.1.0' } };
  assert(sourceOnly(pkg, { ...pkg, version: '0.0.2' }));
  assert(!sourceOnly(pkg, { ...pkg, dependencies: { other: '0.1.1' } }));
});

test('Rust checks distinguish routine, host compatibility and runtime changes', () => {
  const { rustCheck } = require('../release/checks.cjs');
  const pkg = json('packages/rust/package.json');
  const p = { project: 'nx-rust', previous: '0.0.1' };
  const select = (files, patch = {}, lock = 'resolved') =>
    rustCheck(p, sha, { ...pkg, version: '0.0.2', ...patch }, (cmd, ref) => {
      if (cmd === 'diff') return files;
      if (ref.endsWith(':yarn.lock'))
        return ref.startsWith(sha) ? lock : 'resolved';
      return JSON.stringify(pkg);
    });
  assert.equal(select('packages/rust/README.md'), 'smoke');
  assert.equal(select('packages/rust/src/package.spec.ts'), 'smoke');
  assert.equal(
    select('packages/rust/package.json', {
      peerDependencies: { nx: '24.1.0' },
    }),
    'peers'
  );
  assert.equal(select('tools/testing/rust-package.mjs'), 'peers');
  assert.equal(select('yarn.lock', {}, 'new version'), 'full');
  assert.equal(select('packages/rust/src/plugins/plugin.ts'), 'full');
  assert.equal(select('tools/testing/rust-cache.mjs'), 'full');
  assert.equal(
    select('packages/rust/package.json', { dependencies: { tslib: '1.0.0' } }),
    'full'
  );
  assert.equal(select('packages/rust/package.json', { exports: {} }), 'full');
  assert.equal(rustCheck(initial, sha, pkg), 'full');
});

test('a supplied release archive is used unchanged, never regenerated on a mismatch', async (t) => {
  const { packageArchive } = await import('./package-archive.mjs');
  const temp = mkdtempSync(join(tmpdir(), 'archive-check-'));
  const original = process.env.RELEASE_ARCHIVES;
  t.after(() => {
    if (original === undefined) delete process.env.RELEASE_ARCHIVES;
    else process.env.RELEASE_ARCHIVES = original;
    rmSync(temp, { recursive: true, force: true });
  });
  const dir = join(temp, 'package');
  mkdirSync(dir);
  const file = join(temp, 'original.tgz');
  const manifest = { name: item.name, version: item.version };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  writeFileSync(join(dir, 'README.md'), 'Archive only');
  npmModule('tar').create({ file, cwd: temp, sync: true, gzip: true }, [
    'package/package.json',
    'package/README.md',
  ]);
  const digest = hash(readFileSync(file));
  process.env.RELEASE_ARCHIVES = '{}';
  assert.throws(() => packageArchive(dir, temp), /Missing release archive/);
  process.env.RELEASE_ARCHIVES = JSON.stringify({
    [item.name]: { file, sha256: digest },
  });
  assert.equal(packageArchive(dir, temp).archive, file);
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ ...manifest, version: '9.0.0' })
  );
  assert.throws(() => packageArchive(dir, temp), /Packed manifest mismatch/);
  writeFileSync(file, 'changed');
  assert.throws(() => packageArchive(dir, temp), /Changed release archive/);
  assert.deepEqual(readdirSync(temp).sort(), ['original.tgz', 'package']);
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
  for (const [extra, expected] of [
    ['package/package.json', /Duplicate package entry/],
    ['outside.txt', /Unsafe package entry/],
  ]) {
    writeFileSync(join(temp, 'outside.txt'), 'outside');
    npmModule('tar').create({ file, cwd: temp, sync: true, gzip: true }, [
      'package/package.json',
      extra,
    ]);
    process.env.RELEASE_ARCHIVES = JSON.stringify({
      [item.name]: { file, sha256: hash(readFileSync(file)) },
    });
    assert.throws(() => packageArchive(dir, temp), expected);
  }
});
