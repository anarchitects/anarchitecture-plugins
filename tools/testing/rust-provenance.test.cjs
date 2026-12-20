const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { runInNewContext } = require('node:vm');
const { parse } = require('yaml');
const { repo, json, hash } = require('../release/policy.cjs');
const { verifyProof } = require('./rust-proof.cjs');
const { provenance } = require('../release/verify.cjs');

const path = '.github/workflows/rust-provenance.yml';
const yaml = readFileSync(path, 'utf8');
const { jobs, permissions, on } = parse(yaml);
const ref = repo + '/' + path + '@refs/heads/main';
const item = {
  name: '@anarchitects/nx-rust',
  version: '0.0.1',
  tag: 'nx-rust@0.0.1',
  integrity:
    'sha512-e/WTBltLNKszAvTe9SEI4lljbjzwRofi+eoZohM1kgttgbhxRa2R+I7mDr2YoDGZrR/HlJ8Bv3n1+6eOFbFCcg==',
};
const record = {
  base: 'a'.repeat(40),
  tree: 'b'.repeat(40),
  runId: '123',
  items: [item],
};
const candidate = { record, digest: 'c'.repeat(64) };
const artifact = '456';

test('only the isolated rehearsal signer has OIDC and receives no checkout or candidate files', () => {
  assert.deepEqual(Object.keys(on), ['workflow_dispatch']);
  assert.deepEqual(Object.keys(on.workflow_dispatch.inputs), ['revision']);
  assert.deepEqual(permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(jobs), ['prepare', 'inspect', 'sign', 'verify']);
  assert.doesNotMatch(
    yaml,
    /secrets\.|environment:|npm publish|release\.cjs apply/
  );
  assert.match(jobs.prepare.steps[0].run, /test "\$REVISION" = "\$GITHUB_SHA"/);
  assert.match(yaml, /node tools\/release\/prepare\.cjs/);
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
  for (const job of [jobs.inspect, jobs.verify]) {
    const download = job.steps.find((s) =>
      s.uses?.startsWith('actions/download-artifact@')
    );
    assert.equal(
      download.with['artifact-ids'],
      '${{ needs.prepare.outputs.candidate }}'
    );
    assert.equal(download.with['run-id'], undefined);
  }
  assert.equal(
    jobs.verify.steps.at(-2).with['artifact-ids'],
    '${{ needs.sign.outputs.bundle }}'
  );
});

// Execute the workflow's actual statement construction with no OIDC, filesystem
// access or SDK calls. The simulated envelope exercises the independent verifier.
async function simulate(overrides = {}) {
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

test('the signer accepts only main workflow metadata and fixed-format identifiers', async () => {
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
  // Even a successful signature callback cannot make this production evidence.
  const predicateType = decode(bundle).predicateType;
  await assert.rejects(
    provenance(
      { attestations: [{ predicateType, bundle }] },
      item,
      record.base,
      ok
    ),
    /publish\.yml/
  );
});

test('verification rejects substitutions before calling npm', async (t) => {
  const file = fixture(t);
  for (const change of [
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
