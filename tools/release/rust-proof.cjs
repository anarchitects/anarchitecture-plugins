// One production signer. Keep verification available after the exception ends.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { run, repo, registry, hash, npmModule } = require('./policy.cjs');
const tag = 'nx-rust@0.0.1';
const asset = 'rust.sigstore.json';
const source = 'https://github.com/' + repo;
const path = '.github/workflows/release.yml';
const ref = 'refs/heads/main';
const intent = { projects: 'nx-rust', first: 'true', specifier: '0.0.1' };
const sha512 = (p) =>
  Buffer.from(p.integrity.slice(7), 'base64').toString('hex');

// Node builds with the same version can compress the same tar stream differently.
function checkPackagingRuntime(runtime) {
  assert.deepEqual(runtime, {
    platform: 'darwin',
    arch: 'arm64',
    node: '24.24.0',
    zlib: '1.4-02826db',
    npm: '11.21.3',
  });
}

function checkArchive(p) {
  assert.equal(p.root, 'packages/rust');
  assert.equal(p.name, '@anarchitects/nx-rust');
  assert.equal(
    p.sha256,
    'f24144fc721b65384139292c6669a7d9dce6148b825db1e980891600990574df',
    'Archive differs from the reviewed rehearsal'
  );
}

function checkDispatch(env, now = Date.now()) {
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert.equal(env.GITHUB_REF, ref);
  assert(
    now < Date.parse('2026-12-27T18:15:42Z'),
    'First upload exception expired'
  );
  assert.equal(env.GITHUB_ACTOR_ID, '5003361');
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_REF_PROTECTED, 'true');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.GITHUB_WORKFLOW_REF, repo + '/' + path + '@' + ref);
  assert.match(env.REVISION, /^[a-f0-9]{40}$/);
  assert.equal(env.GITHUB_SHA, env.REVISION);
  assert.equal(env.GITHUB_WORKFLOW_SHA, env.REVISION);
}

function artifactId(body) {
  const match = /\r?\n\r?\nCandidate artifact ([1-9]\d*)$/.exec(
    body?.trimEnd()
  );
  assert(match, 'Missing original candidate artifact ID');
  return match[1];
}

function checkRecord(record) {
  assert.equal(record.repo, repo);
  assert.equal(record.registry, registry);
  assert.equal(record.channel, 'latest');
  assert.equal(record.mode, 'manual-hold');
  assert.deepEqual(record.intent, intent);
  assert.deepEqual(record.selected, ['nx-rust']);
  assert.equal(record.items.length, 1);
  const [p] = record.items;
  assert.equal(p.project, 'nx-rust');
  assert.equal(p.previous, '0.0.0');
  assert.equal(p.version, '0.0.1');
  assert.equal(p.tag, tag);
  checkArchive(p);
}

function checkTag(git, remote, sha, record) {
  checkRecord(record);
  const name = 'refs/tags/' + tag;
  assert.equal(remote.type, 'tag');
  assert.equal(remote.sha, git('rev-parse', name));
  assert.equal(git('cat-file', '-t', name), 'tag');
  assert.equal(
    git('cat-file', 'tag', name).split('\n').slice(0, 3).join('\n'),
    'object ' + sha + '\ntype commit\ntag ' + tag
  );
  assert.equal(
    git('show', '-s', '--format=%P', sha),
    record.base,
    'Unexpected release parents'
  );
  assert.equal(git('rev-parse', sha + '^{tree}'), record.tree);
  assert.equal(
    git('diff', '--name-only', record.base, sha),
    'packages/rust/package.json'
  );
}

// Fulcio's newer extensions carry a DER UTF8String inside the OCTET STRING.
// All expected values here are short ASCII strings.
function extension(value) {
  assert(Buffer.byteLength(value) < 128);
  return Buffer.concat([
    Buffer.from([0x0c, Buffer.byteLength(value)]),
    Buffer.from(value),
  ]);
}

function certificate(base, invocation) {
  const identity = source + '/' + path + '@' + ref;
  return {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateIdentityURI: '^' + identity.replaceAll('.', '\\.') + '$',
    certificateOIDs: {
      '1.3.6.1.4.1.57264.1.10': extension(base), // Workflow revision
      '1.3.6.1.4.1.57264.1.11': extension('github-hosted'),
      '1.3.6.1.4.1.57264.1.13': extension(base), // Source revision
      '1.3.6.1.4.1.57264.1.14': extension(ref),
      '1.3.6.1.4.1.57264.1.20': extension('workflow_dispatch'),
      '1.3.6.1.4.1.57264.1.21': extension(invocation),
    },
  };
}

async function verifyProof(
  { record, digest },
  artifact,
  file,
  verify = npmModule('sigstore').verify,
  verifyNpm = npmModule('libnpmpublish/lib/provenance.js').verifyProvenance
) {
  checkRecord(record);
  assert.match(artifact, /^[1-9]\d*$/);
  const bytes = readFileSync(file);
  const bundle = JSON.parse(bytes);
  const {
    base,
    runId,
    tree,
    items: [p],
  } = record;
  const runUrl = source + '/actions/runs/' + runId;
  const invocationId = runUrl + '/attempts/1';
  await verify(bundle, certificate(base, invocationId));
  assert.equal(bundle.verificationMaterial.tlogEntries.length, 1);
  const envelope = bundle.dsseEnvelope;
  assert.equal(envelope.signatures.length, 1);
  assert.equal(envelope.payloadType, 'application/vnd.in-toto+json');
  const statement = JSON.parse(Buffer.from(envelope.payload, 'base64'));
  const subject = {
    name: 'pkg:npm/%40' + p.name.slice(1) + '@' + p.version,
    digest: { sha512: sha512(p) },
  };
  assert.deepEqual(statement, {
    _type: 'https://in-toto.io/Statement/v1',
    predicateType: 'https://slsa.dev/provenance/v1',
    subject: [subject],
    predicate: {
      buildDefinition: {
        buildType:
          'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
        externalParameters: { workflow: { repository: source, path, ref } },
        internalParameters: {
          github: {
            event_name: 'workflow_dispatch',
            repository_id: '1066371567',
            repository_owner_id: '140235337',
          },
        },
        resolvedDependencies: [
          { uri: 'git+' + source + '@' + ref, digest: { gitCommit: base } },
        ],
      },
      runDetails: {
        builder: { id: 'https://github.com/actions/runner/github-hosted' },
        metadata: { invocationId },
        byproducts: [
          { name: 'record.json', digest: { sha256: digest } },
          { name: 'versioned tree', digest: { gitTree: tree } },
          { name: 'candidate', uri: runUrl + '/artifacts/' + artifact },
        ],
      },
    },
  });
  // Exercise the same supplied-file check as npm, without invoking publish.
  assert.deepEqual(await verifyNpm(subject, file), bundle);
  return {
    invocationId,
    bundleSha256: hash(bytes),
    sha512: subject.digest.sha512,
  };
}

function checkVerifier() {
  assert.equal(npmModule('../package.json').version, '11.21.3');
  assert.equal(npmModule('sigstore/package.json').version, '4.1.1');
}

module.exports = {
  tag,
  asset,
  sha512,
  checkPackagingRuntime,
  checkArchive,
  checkDispatch,
  checkRecord,
  artifactId,
  checkTag,
  checkVerifier,
  verifyProof,
};
if (require.main === module) {
  assert.equal(process.argv[2], 'runtime');
  if (process.env.GITHUB_ACTIONS) checkDispatch(process.env);
  checkPackagingRuntime({
    platform: process.platform,
    arch: process.arch,
    node: process.versions.node,
    zlib: process.versions.zlib,
    npm: run('npm', ['--version']),
  });
}
