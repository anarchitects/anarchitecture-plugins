// Verification of a manual rehearsal only. No release or publication entry point.
const assert = require('node:assert/strict');
const { appendFileSync, readFileSync } = require('node:fs');
const { inspect, report } = require('../release/candidate.cjs');
const {
  git,
  run,
  repo,
  hash,
  npmModule,
  history,
  metadata,
  githubReleases,
} = require('../release/policy.cjs');

const source = 'https://github.com/' + repo;
const path = '.github/workflows/rust-provenance.yml';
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

function checkRehearsalItem(p) {
  assert.equal(p.root, 'packages/rust');
  assert.equal(p.name, '@anarchitects/nx-rust');
  assert.equal(
    p.sha256,
    'f24144fc721b65384139292c6669a7d9dce6148b825db1e980891600990574df',
    'Archive differs from the reviewed rehearsal'
  );
}

function candidate(env) {
  assert.match(env.ARTIFACT, /^[1-9]\d*$/);
  assert.equal(env.REVISION, env.GITHUB_SHA);
  assert.equal(env.GITHUB_WORKFLOW_SHA, env.REVISION);
  assert.equal(env.GITHUB_WORKFLOW_REF, repo + '/' + path + '@' + ref);
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(git('rev-parse', 'HEAD'), env.REVISION);
  const result = inspect(env.RELEASE_DIR, {
    base: env.REVISION,
    runId: env.GITHUB_RUN_ID,
    intent,
  });
  checkRehearsalItem(result.record.items[0]);
  return result;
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
          { name: 'rehearsal', uri: runUrl + '/artifacts/' + artifact },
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

async function main(mode, env) {
  if (mode === 'runtime') {
    const runtime = {
      platform: process.platform,
      arch: process.arch,
      node: process.versions.node,
      zlib: process.versions.zlib,
      npm: run('npm', ['--version']),
    };
    console.log('Rust archive packaging runtime', runtime);
    checkPackagingRuntime(runtime);
    return;
  }
  assert.equal(npmModule('../package.json').version, '11.21.3');
  assert.equal(npmModule('sigstore/package.json').version, '4.1.1');
  const result = candidate(env);
  if (mode === 'inspect') {
    const [p] = result.record.items;
    history(
      p.project,
      p.previous,
      true,
      git('tag', '--list').split('\n'),
      githubReleases(),
      await metadata(p.name)
    );
    assert.equal(
      run('gh', [
        'api',
        'repos/' + repo + '/git/ref/heads/main',
        '--jq',
        '.object.sha',
      ]),
      env.REVISION,
      'Main advanced'
    );
    report(result);
    appendFileSync(
      env.GITHUB_OUTPUT,
      'tree=' + result.record.tree + '\nsha512=' + sha512(p) + '\n'
    );
    return;
  }
  assert.equal(mode, 'verify');
  const receipt = await verifyProof(result, env.ARTIFACT, env.BUNDLE);
  report(result);
  appendFileSync(
    env.GITHUB_STEP_SUMMARY,
    [
      '',
      '## Rehearsal only · signature and npm file verification passed',
      '',
      receipt.invocationId,
      '',
      'Candidate artifact ' + env.ARTIFACT,
      '',
      'Archive SHA-512 ' + receipt.sha512,
      '',
      'Bundle SHA-256 ' + receipt.bundleSha256,
      '',
      'Registry acceptance remains untested. Release and upload remain on hold.',
      '',
    ].join('\n')
  );
}

module.exports = {
  candidate,
  certificate,
  checkPackagingRuntime,
  checkRehearsalItem,
  verifyProof,
};
if (require.main === module) main(process.argv[2], process.env);
