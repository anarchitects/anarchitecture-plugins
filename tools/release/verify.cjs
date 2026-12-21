const assert = require('node:assert/strict');
const {
  metadata,
  hash,
  integrity,
  npmModule,
  registry,
  repo,
} = require('./policy.cjs');

const rust = require('./rust-proof.cjs');
const predicate = 'https://slsa.dev/provenance/v1';
const source = 'https://github.com/' + repo;
const workflow = '.github/workflows/publish.yml';

// npm serializes two omitted protobuf defaults on the first Rust release.
// Compare against the verified original without modifying either bundle.
function rustBundleForComparison(bundle, original) {
  const copy = structuredClone(bundle);
  const signature = copy.dsseEnvelope?.signatures?.[0];
  if (
    signature?.keyid === '' &&
    !Object.hasOwn(original.dsseEnvelope.signatures[0], 'keyid')
  )
    delete signature.keyid;
  const timestamps = copy.verificationMaterial?.timestampVerificationData;
  if (
    Array.isArray(timestamps?.rfc3161Timestamps) &&
    timestamps.rfc3161Timestamps.length === 0 &&
    !Object.hasOwn(
      original.verificationMaterial.timestampVerificationData,
      'rfc3161Timestamps'
    )
  )
    delete timestamps.rfc3161Timestamps;
  return copy;
}

async function provenance(bundles, p, sha, verify, proof) {
  const matches = bundles.attestations.filter(
    (a) => a.predicateType === predicate
  );
  assert.equal(matches.length, 1, 'Missing or ambiguous provenance');
  const { bundle } = matches[0];
  if (p.tag === rust.tag) {
    // The independently verified Release asset must be the published bundle.
    assert(proof, 'Missing verified Rust handoff');
    assert.deepEqual(
      rustBundleForComparison(bundle, proof.bundle),
      proof.bundle,
      'Published Rust provenance mismatch'
    );
    return proof.invocationId;
  }
  assert(!proof, 'Unexpected Rust handoff');
  const ref = 'refs/tags/' + p.tag;
  const identity = source + '/' + workflow + '@' + ref;
  await verify(bundle, {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateIdentityURI:
      '^' + identity.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + '$',
  });
  const envelope = bundle.dsseEnvelope;
  assert.equal(envelope.payloadType, 'application/vnd.in-toto+json');
  const statement = JSON.parse(Buffer.from(envelope.payload, 'base64'));
  assert.equal(statement._type, 'https://in-toto.io/Statement/v1');
  assert.equal(statement.predicateType, predicate);
  assert.deepEqual(statement.subject, [
    {
      name: 'pkg:npm/%40' + p.name.slice(1) + '@' + p.version,
      digest: {
        sha512: Buffer.from(p.integrity.slice(7), 'base64').toString('hex'),
      },
    },
  ]);
  const { buildDefinition: build, runDetails } = statement.predicate;
  assert.equal(
    build.buildType,
    'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1'
  );
  assert.deepEqual(build.externalParameters.workflow, {
    repository: source,
    path: workflow,
    ref,
  });
  assert.equal(build.internalParameters.github.event_name, 'release');
  assert.deepEqual(build.resolvedDependencies, [
    { uri: 'git+' + source + '@' + ref, digest: { gitCommit: sha } },
  ]);
  assert.equal(
    runDetails.builder.id,
    'https://github.com/actions/runner/github-hosted'
  );
  const id = runDetails.metadata.invocationId;
  assert(
    id.startsWith(source + '/actions/runs/') &&
      /^\d+\/attempts\/\d+$/.test(id.slice((source + '/actions/runs/').length)),
    'Missing provenance invocation'
  );
  return id;
}

async function verifyPublic(
  p,
  sha,
  packument,
  request = fetch,
  verify = npmModule('sigstore').verify,
  proof,
  historical = false
) {
  const version = packument?.versions[p.version];
  assert(
    version?.name === p.name &&
      version.version === p.version &&
      !version.private &&
      (historical || packument['dist-tags'].latest === p.version),
    'Missing public version or wrong latest'
  );
  const { dist } = version;
  assert.equal(dist.integrity, p.integrity);
  assert.equal(
    dist.tarball,
    registry + p.name + '/-/' + p.name.split('/')[1] + '-' + p.version + '.tgz'
  );
  async function get(url) {
    const response = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    assert.equal(response.status, 200, 'Registry download failed');
    return response;
  }
  const bytes = Buffer.from(await (await get(dist.tarball)).arrayBuffer());
  assert(
    hash(bytes) === p.sha256 && integrity(bytes) === p.integrity,
    'Distributed archive mismatch'
  );
  const path =
    registry +
    '-/npm/v1/attestations/' +
    p.name.replace('/', '%2f') +
    '@' +
    p.version;
  assert.equal(dist.attestations?.url, path, 'Missing provenance endpoint');
  return provenance(await (await get(path)).json(), p, sha, verify, proof);
}

async function route(record, p, sha, allowUpload, options = {}) {
  const packument = await metadata(p.name, options.request);
  if (packument && Object.hasOwn(packument.versions, p.version)) {
    // A later official release may have advanced latest. Only the read-only
    // initial Rust verifier can report a historical match, never a retry.
    const latest = packument['dist-tags'].latest;
    const historical =
      options.historical &&
      !allowUpload &&
      p.tag === rust.tag &&
      record.mode === 'manual-hold' &&
      latest !== p.version &&
      packument.versions[latest]?.version === latest &&
      npmModule('semver').gt(latest, p.version) &&
      !npmModule('semver').prerelease(latest);
    const invocation = await verifyPublic(
      p,
      sha,
      packument,
      options.request,
      options.verify,
      options.proof,
      historical
    );
    if (historical) return { action: 'verified-history', invocation, latest };
    return { action: 'verified', invocation };
  }
  if (record.mode === 'manual-hold') {
    assert.equal(packument, null, 'Unexpected package history during handoff');
    return { action: 'manual-hold' };
  }
  assert(
    allowUpload &&
      record.mode === 'oidc' &&
      p.previous !== '0.0.0' &&
      p.version !== '0.0.1' &&
      packument?.versions[p.previous]?.version === p.previous &&
      Object.keys(packument.versions).every((v) =>
        npmModule('semver').lte(v, p.previous)
      ) &&
      packument['dist-tags'].latest === p.previous,
    'Upload unavailable or verification incomplete'
  );
  return { action: 'publish' };
}
module.exports = { route, provenance, verifyPublic };
