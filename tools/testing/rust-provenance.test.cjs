const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { runInNewContext } = require('node:vm');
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

test('preparation checks the compression runtime before installing dependencies or packing', () => {
  const { steps } = jobs.prepare;
  const setup = steps.findIndex((s) =>
    s.uses?.startsWith('actions/setup-node@')
  );
  const check = steps.findIndex(
    (s) => s.run === 'node tools/release/rust-proof.cjs runtime'
  );
  const install = steps.findIndex((s) => s.run?.includes('yarn install'));
  const prepare = steps.findIndex(
    (s) => s.run === 'node tools/release/prepare.cjs'
  );
  assert(setup >= 0 && setup < check && check < install && install < prepare);
  assert.equal(
    steps[check].if,
    "inputs.first_release && inputs.projects == 'nx-rust'"
  );
  assert.equal(steps[check]['continue-on-error'], undefined);
  const runtime = {
    platform: 'darwin',
    arch: 'arm64',
    node: steps[setup].with['node-version'],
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

test('only the isolated production signer has OIDC and receives no checkout or candidate files', () => {
  assert.deepEqual(Object.keys(on), ['workflow_dispatch']);
  assert.equal(on.workflow_dispatch.inputs.revision.type, 'string');
  assert.deepEqual(permissions, { contents: 'read', actions: 'read' });
  assert.deepEqual(Object.keys(jobs), [
    'prepare',
    'inspect',
    'sign',
    'verify',
    'release',
  ]);
  assert.doesNotMatch(
    JSON.stringify(jobs.sign),
    /secrets\.|environment|npm publish|release\.cjs apply|GH_TOKEN|checkout@|download-artifact@/
  );
  for (const [name, job] of Object.entries(jobs)) {
    if (name !== 'sign') assert.equal(job.permissions, undefined);
    for (const step of job.steps) {
      if (step.uses) assert.match(step.uses, /^actions\/[\w-]+@[0-9a-f]{40}$/);
      if (step.uses?.startsWith('actions/checkout@')) {
        assert.equal(step.with['persist-credentials'], false);
        assert.equal(step.with.ref, '${{ github.sha }}');
      }
    }
  }
  const { sign } = jobs;
  assert.deepEqual(sign.needs, ['prepare', 'inspect']);
  assert.deepEqual(sign.permissions, { 'id-token': 'write' });
  assert.match(sign.if, /github\.actor_id == '5003361'/);
  assert.match(
    sign.if,
    /github\.ref == 'refs\/heads\/main' && github\.ref_protected/
  );
  assert.match(sign.if, /github\.run_attempt == 1/);
  assert.match(sign.if, /inputs\.revision == github\.sha/);
  assert.deepEqual(
    sign.steps.map((s) => s.uses?.split('@')[0] ?? s.shell),
    ['actions/setup-node', 'node {0}', 'actions/upload-artifact']
  );
  assert.equal(sign.steps[0].with['package-manager-cache'], false);
  assert.match(sign.if, /!inputs\.resume && inputs\.first_release/);
  assert.match(
    sign.if,
    /inputs\.projects == 'nx-rust' && inputs\.specifier == '0\.0\.1'/
  );
  assert.match(sign.if, /outputs\.mode == 'manual-hold'/);
  assert.match(
    jobs.verify.if,
    /needs\.sign\.result == 'success' && !inputs\.resume/
  );
  assert.match(
    jobs.release.if,
    /'manual-hold' && needs\.verify\.result == 'success' && needs\.verify\.outputs\.sha256/
  );
  assert.doesNotMatch(
    JSON.stringify(jobs.verify),
    /secrets\.|environment:|install|id-token/
  );
  const downloads = jobs.verify.steps.filter((s) =>
    s.uses?.startsWith('actions/download-artifact@')
  );
  assert.deepEqual(
    downloads.map((s) => s.with['artifact-ids']),
    [
      '${{ needs.inspect.outputs.candidate }}',
      '${{ needs.sign.outputs.bundle || needs.inspect.outputs.signature }}',
    ]
  );
  assert.equal(
    jobs.release.steps.at(-1).env.BUNDLE_SHA256,
    '${{ needs.verify.outputs.sha256 }}'
  );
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

// Execute the workflow's actual statement construction with no OIDC, filesystem
// access or SDK calls. The simulated envelope exercises the independent verifier.
async function simulate(overrides = {}, now = expiry - 1) {
  const env = {
    GITHUB_WORKFLOW_REF: ref,
    GITHUB_SHA: record.base,
    GITHUB_WORKFLOW_SHA: record.base,
    GITHUB_RUN_ID: record.runId,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REPOSITORY_ID: '1066371567',
    GITHUB_REPOSITORY_OWNER_ID: '140235337',
    RUNNER_ENVIRONMENT: 'github-hosted',
    TREE: record.tree,
    DIGEST: candidate.digest,
    ARTIFACT: artifact,
    SHA512: Buffer.from(item.integrity.slice(7), 'base64').toString('hex'),
    ...overrides,
  };
  let output;
  const modules = {
    'node:assert/strict': assert,
    'node:path': require('node:path'),
    'node:fs': {
      writeFileSync(file, data) {
        assert.equal(file, 'rust.sigstore.json');
        output = JSON.parse(data);
      },
    },
    '/lib/node_modules/npm/package.json': { version: '11.21.3' },
    '/lib/node_modules/npm/node_modules/sigstore/package.json': {
      version: '4.1.1',
    },
    '/lib/node_modules/npm/node_modules/sigstore': {
      async attest(bytes, payloadType) {
        return {
          verificationMaterial: { tlogEntries: [{}] },
          dsseEnvelope: {
            payloadType,
            payload: bytes.toString('base64'),
            signatures: [{}],
          },
        };
      },
    },
  };
  await runInNewContext(jobs.sign.steps[1].run, {
    Date: { now: () => now, parse: Date.parse },
    process: { env, execPath: '/bin/node' },
    Buffer,
    require(name) {
      assert(Object.hasOwn(modules, name));
      return modules[name];
    },
  });
  return output;
}

const decode = (bundle) =>
  JSON.parse(Buffer.from(bundle.dsseEnvelope.payload, 'base64'));
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rust-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'rust.sigstore.json');
}

test('inspection and signing reject the old gzip bytes even though the tar stream matched', async () => {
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
  await assert.rejects(
    simulate({
      SHA512:
        '7bf593065b4b34ab3302f4def52108e259636e3cf04687e2f9ea19a21335920b6d81b87145ad91f88ee60ebd98a03199ad1fc7949f01bf79f5fba78e15b14272',
    }),
    assert.AssertionError
  );
});

test('the signer accepts only main workflow metadata and fixed-format identifiers', async () => {
  await assert.rejects(simulate({}, expiry), /expired/);
  for (const patch of [
    { ARTIFACT: '0' },
    { SHA512: '0'.repeat(128) },
    { TREE: 'a'.repeat(41) },
    { DIGEST: 'x\nmore=1' },
    { GITHUB_EVENT_NAME: 'release' },
    { GITHUB_WORKFLOW_REF: ref + '-other' },
    { GITHUB_WORKFLOW_SHA: record.tree },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
  ])
    await assert.rejects(simulate(patch), assert.AssertionError);
});

test('npm receives the exact subject and file after certificate and statement checks', async (t) => {
  const bundle = await simulate();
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
    const bundle = await simulate();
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
