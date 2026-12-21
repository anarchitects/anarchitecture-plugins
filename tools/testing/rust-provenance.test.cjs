const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { parse } = require('yaml');
const { repo, json, hash } = require('../release/policy.cjs');
const {
  checkDispatch,
  checkRecord,
  checkPackagingRuntime,
  checkArchive,
  verifyProof,
} = require('../release/rust-proof.cjs');
const { provenance } = require('../release/verify.cjs');

const path = '.github/workflows/release.yml';
const yaml = readFileSync(path, 'utf8');
const { jobs, permissions, on } = parse(yaml);
const ref = repo + '/' + path + '@refs/heads/main';
const item = {
  project: 'nx-rust',
  previous: '0.0.0',
  root: 'packages/rust',
  name: '@anarchitects/nx-rust',
  version: '0.0.1',
  tag: 'nx-rust@0.0.1',
  sha256: 'f24144fc721b65384139292c6669a7d9dce6148b825db1e980891600990574df',
  integrity:
    'sha512-pCyVMldSZHzqo1Rf71uv6cVfau7Y+rqEHt5WNHIPxSactEb8Tz2YxBIXHwhMg66SsK0UXNTyae9YbQpPhNRJNA==',
};
const record = {
  repo,
  registry: 'https://registry.npmjs.org/',
  channel: 'latest',
  mode: 'manual-hold',
  selected: ['nx-rust'],
  intent: { projects: 'nx-rust', first: 'true', specifier: '0.0.1' },
  base: 'a'.repeat(40),
  tree: 'b'.repeat(40),
  runId: '123',
  items: [item],
};
const candidate = { record, digest: 'c'.repeat(64) };
const artifact = '456';

test('the historical compression pin only applies to the original archive', () => {
  const runtime = {
    platform: 'darwin',
    arch: 'arm64',
    node: '24.24.0',
    zlib: '1.4-02826db',
    npm: '11.21.3',
  };
  checkPackagingRuntime(runtime);
  for (const change of [
    { platform: 'linux' },
    { arch: 'x64' },
    { node: '24.21.0' },
    { zlib: '1.2.12' },
    { npm: '11.21.2' },
  ]) {
    assert.throws(
      () => checkPackagingRuntime({ ...runtime, ...change }),
      assert.AssertionError
    );
  }
});

test('routine release has no signing job, upload permission or initial Rust dispatch', () => {
  assert.deepEqual(Object.keys(on), ['workflow_dispatch']);
  assert.equal(on.workflow_dispatch.inputs.revision, undefined);
  assert.deepEqual(permissions, { contents: 'read', actions: 'read' });
  assert.deepEqual(Object.keys(jobs), ['prepare', 'inspect', 'release']);
  assert.doesNotMatch(yaml, /rust-proof|sigstore|id-token|manual-hold/);
  assert.match(jobs.release.if, /outputs.mode == 'oidc'/);
  for (const job of Object.values(jobs)) {
    assert.equal(job.permissions, undefined);
    for (const step of job.steps) {
      if (step.uses) assert.match(step.uses, /^actions\/[\w-]+@[0-9a-f]{40}$/);
      if (step.uses?.startsWith('actions/checkout@')) {
        assert.equal(step.with['persist-credentials'], false);
        assert.equal(step.with.ref, '${{ github.sha }}');
      }
    }
  }
});

const expiry = Date.parse('2026-12-27T18:15:42Z');
test('the first handoff is scoped to the reviewed production dispatch and exact package', () => {
  const env = {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF: 'refs/heads/main',
    GITHUB_ACTOR_ID: '5003361',
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF_PROTECTED: 'true',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_WORKFLOW_REF: ref,
    GITHUB_WORKFLOW_SHA: record.base,
    GITHUB_SHA: record.base,
    REVISION: record.base,
  };
  checkDispatch(env, expiry - 1);
  assert.throws(() => checkDispatch(env, expiry), /expired/);
  for (const key of Object.keys(env))
    assert.throws(() => checkDispatch({ ...env, [key]: 'other' }, expiry - 1));
  checkRecord(record);
  for (const patch of [
    { mode: 'oidc' },
    { selected: ['nx-js'] },
    { items: [item, item] },
    { channel: 'next' },
    { registry: 'other' },
    { intent: { ...record.intent, first: 'false' } },
  ])
    assert.throws(() => checkRecord({ ...record, ...patch }));
  for (const key of [
    'project',
    'tag',
    'previous',
    'root',
    'name',
    'version',
    'sha256',
  ])
    assert.throws(() =>
      checkRecord({ ...record, items: [{ ...item, [key]: 'changed' }] })
    );
});

// Historical release fixture. No active signing workflow or OIDC is needed.
function simulate() {
  const source = 'https://github.com/' + repo;
  const ref = 'refs/heads/main';
  const e = {
    GITHUB_SHA: record.base,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY_ID: '1066371567',
    GITHUB_REPOSITORY_OWNER_ID: '140235337',
    TREE: record.tree,
    DIGEST: candidate.digest,
    ARTIFACT: artifact,
    SHA512: Buffer.from(item.integrity.slice(7), 'base64').toString('hex'),
  };
  const runUrl = source + '/actions/runs/' + record.runId;
  const statement = {
    _type: 'https://in-toto.io/Statement/v1',
    predicateType: 'https://slsa.dev/provenance/v1',
    subject: [
      {
        name: 'pkg:npm/%40anarchitects/nx-rust@0.0.1',
        digest: { sha512: e.SHA512 },
      },
    ],
    predicate: {
      buildDefinition: {
        buildType:
          'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: { workflow: { repository: source, path, ref } },
        internalParameters: {
          github: {
            event_name: e.GITHUB_EVENT_NAME,
            repository_id: e.GITHUB_REPOSITORY_ID,
            repository_owner_id: e.GITHUB_REPOSITORY_OWNER_ID,
          },
        },
        resolvedDependencies: [
          {
            uri: 'git+' + source + '@' + ref,
            digest: { gitCommit: e.GITHUB_SHA },
          },
        ],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId: runUrl + '/attempts/1' },
        byproducts: [
          { name: 'record.json', digest: { sha256: e.DIGEST } },
          { name: 'versioned tree', digest: { gitTree: e.TREE } },
          { name: 'candidate', uri: runUrl + '/artifacts/' + e.ARTIFACT },
        ],
      },
    },
  };
  return {
    verificationMaterial: { tlogEntries: [{}] },
    dsseEnvelope: {
      payloadType: 'application/vnd.in-toto+json',
      payload: Buffer.from(JSON.stringify(statement)).toString('base64'),
      signatures: [{}],
    },
  };
}

const decode = (bundle) =>
  JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64'));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rust-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'rust.sigstore.json');
}

test('historical verification rejects the old gzip bytes even though the tar stream matched', () => {
  checkArchive(item);
  assert.throws(
    () =>
      checkArchive({
        ...item,
        sha256:
          '4d05e54971d272737301266257731c5e6fa377e9d468785ea88a50f235ff7ec6',
      }),
    /Archive differs/
  );
});

test('npm receives the exact subject and file after certificate and statement checks', async (t) => {
  const bundle = simulate();
  const file = fixture(t);
  writeFileSync(file, JSON.stringify(bundle));
  const invocation =
    'https://github.com/' + repo + '/actions/runs/123/attempts/1';
  const calls = [];
  const receipt = await verifyProof(
    candidate,
    artifact,
    file,
    async (b, policy) => {
      assert.deepEqual(b, bundle);
      assert.equal(
        policy.certificateIssuer,
        'https://token.actions.githubusercontent.com'
      );
      const identity = new RegExp(policy.certificateIdentityURI);
      assert(identity.test('https://github.com/' + ref));
      assert(!identity.test('https://github.com/' + ref + '2'));
      assert(
        !identity.test('https://github.com/' + ref.replace('.yml', '-yml'))
      );
      for (const [id, value] of [
        [10, record.base],
        [11, 'github-hosted'],
        [13, record.base],
        [14, 'refs/heads/main'],
        [20, 'workflow_dispatch'],
        [21, invocation],
      ]) {
        const ext = policy.certificateOIDs['1.3.6.1.4.1.57264.1.' + id];
        assert.deepEqual(
          ext,
          Buffer.concat([Buffer.from([12, value.length]), Buffer.from(value)])
        );
      }
      calls.push('signature');
    },
    async (subject, provided) => {
      assert.equal(provided, file);
      assert.deepEqual([subject], decode(bundle).subject);
      calls.push('npm');
      return json(provided);
    }
  );
  assert.deepEqual(calls, ['signature', 'npm']);
  assert.equal(receipt.invocationId, invocation);
  assert.equal(receipt.bundleSha256, hash(readFileSync(file)));
  const ok = async () => undefined;
  await assert.rejects(
    verifyProof(
      candidate,
      artifact,
      file,
      async () => {
        throw Error('signature failed');
      },
      assert.fail
    ),
    /signature failed/
  );
  await assert.rejects(
    verifyProof(candidate, artifact, file, ok, async () => {
      throw Error('npm failed');
    }),
    /npm failed/
  );
  // An unbound bundle is never eligible for the registry comparison.
  const predicateType = decode(bundle).predicateType;
  await assert.rejects(
    provenance(
      { attestations: [{ predicateType, bundle }] },
      item,
      record.base,
      ok
    ),
    /Missing verified Rust handoff/
  );
});

test('verification rejects substitutions before calling npm', async (t) => {
  const file = fixture(t);
  for (const change of [
    (s) =>
      (s.predicate.buildDefinition.externalParameters.workflow.path =
        '.github/workflows/rust-provenance.yml'),
    (s) => (s.predicate.runDetails.byproducts[2].name = 'rehearsal'),
    (s) => s.subject.push(s.subject[0]),
    (s) => (s.subject[0].name += '-other'),
    (s) => (s.subject[0].digest.sha512 = '0'.repeat(128)),
    (s) =>
      (s.predicate.buildDefinition.externalParameters.workflow.path =
        'publish.yml'),
    (s) =>
      (s.predicate.buildDefinition.internalParameters.github.event_name =
        'release'),
    (s) =>
      (s.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit =
        record.tree),
    (s) => (s.predicate.runDetails.builder.id = 'self-hosted'),
    (s) => (s.predicate.runDetails.metadata.invocationId += '2'),
    (s) =>
      (s.predicate.runDetails.byproducts[0].digest.sha256 = 'd'.repeat(64)),
    (s) => (s.predicate.runDetails.byproducts[1].digest.gitTree = record.base),
    (s) => (s.predicate.runDetails.byproducts[2].uri += '7'),
    (_, b) => b.dsseEnvelope.signatures.push({}),
    (_, b) => (b.verificationMaterial.tlogEntries = []),
  ]) {
    const bundle = simulate();
    const statement = decode(bundle);
    change(statement, bundle);
    bundle.dsseEnvelope.payload = Buffer.from(
      JSON.stringify(statement)
    ).toString('base64');
    writeFileSync(file, JSON.stringify(bundle));
    await assert.rejects(
      verifyProof(
        candidate,
        artifact,
        file,
        async () => undefined,
        async () => {
          throw Error('reached npm');
        }
      ),
      assert.AssertionError
    );
  }
});
