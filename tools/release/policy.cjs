// Validation uses Node built-ins and the bundled npm libraries.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { readFileSync, realpathSync } = require('node:fs');
const { dirname, join } = require('node:path');
const repo = 'anarchitects/anarchitecture-plugins';
const registry = 'https://registry.npmjs.org/';
const run = (command, args, options) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  }).trimEnd();
const git = (...args) => run('git', args);
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const hash = (bytes, algorithm = 'sha256', encoding = 'hex') =>
  createHash(algorithm).update(bytes).digest(encoding);
const integrity = (bytes) => 'sha512-' + hash(bytes, 'sha512', 'base64');
const npmBin = realpathSync(process.env.REAL_NPM || run('which', ['npm']));
const npmModule = (name) =>
  require(join(dirname(npmBin), '../node_modules', name));
const semver = npmModule('semver');

function tagParts(tag) {
  const match = /^([a-zA-Z0-9][a-zA-Z0-9._-]*)@([0-9][0-9a-zA-Z.+-]*)$/.exec(
    tag
  );
  assert(
    match && semver.valid(match[2]) && !match[1].includes('..'),
    'Invalid release tag'
  );
  return { project: match[1], version: match[2] };
}

function selection(input, available) {
  const first = input.first === 'true';
  assert(
    ['true', 'false'].includes(input.first),
    'Missing first-release intent'
  );
  const projects = input.projects ? input.projects.split(',') : available;
  assert(
    projects.length &&
      new Set(projects).size === projects.length &&
      projects.every((p) => available.includes(p)),
    'Select exact publishable Nx project names'
  );
  assert(
    first
      ? input.projects && projects.length === 1 && input.specifier === '0.0.1'
      : !input.specifier,
    'Only an explicit initial 0.0.1 may override Nx'
  );
  return { projects, first };
}

function commit(message, projects, initial, touched, types) {
  const header = /^([a-z]+)(?:\(([^()\r\n]+)\))?(!)?: \S/.exec(message);
  assert(
    header && Object.hasOwn(types, header[1]),
    'Unknown commit type or invalid header'
  );
  const [, type, scope, bang] = header;
  assert(
    !scope || projects.includes(scope),
    'Expected an exact Nx project scope'
  );
  const fresh = touched.filter((p) => initial.includes(p));
  if (type === 'init' || fresh.length || initial.includes(scope)) {
    assert(
      type === 'init' &&
        initial.includes(scope) &&
        touched.every((p) => p === scope),
      'Use init only for one unreleased project and split mixed changes'
    );
    assert(!bang && !/^BREAKING[ -]CHANGE:/im.test(message), 'Breaking init');
  }
  if (touched.length === 1)
    assert(scope === touched[0], 'Package changes require the matching scope');
}

function checkManifest(pkg, item) {
  assert(
    pkg.nx?.name === item.project &&
      pkg.name === item.name &&
      /^@anarchitects\/[a-z0-9-]+$/.test(pkg.name) &&
      pkg.version === item.version &&
      !pkg.private &&
      pkg.publishConfig?.access === 'public',
    'Public package identity mismatch'
  );
  assert(
    Object.keys(pkg.publishConfig).every((k) =>
      ['access', 'provenance'].includes(k)
    ) &&
      !pkg.scripts &&
      pkg.repository?.url === 'git+https://github.com/' + repo + '.git',
    'Unexpected publication configuration'
  );
}

async function metadata(name, request = fetch) {
  assert(/^@anarchitects\/[a-z0-9-]+$/.test(name));
  const result = await request(registry + name.replace('/', '%2f'), {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  const body = await result.json();
  if (
    result.status === 404 &&
    body.error === 'Not found' &&
    Object.keys(body).length === 1
  )
    return null;
  assert(
    result.status === 200 &&
      body.name === name &&
      body.versions &&
      body['dist-tags'] &&
      Object.keys(body.versions).length &&
      !body.time?.unpublished,
    'Cannot establish public npm history'
  );
  return body;
}

function history(project, previous, first, tags, releases, packument) {
  const prefix = project + '@';
  const gitTags = tags.filter((t) => t.startsWith(prefix));
  const published = releases.filter((r) => r.tag_name.startsWith(prefix));
  if (first) {
    assert(
      previous === '0.0.0' &&
        !gitTags.length &&
        !published.length &&
        packument === null,
      'Conflicting first-release history'
    );
  } else {
    const tag = prefix + previous;
    assert(
      previous !== '0.0.0' &&
        gitTags.includes(tag) &&
        published.some(
          (r) => r.tag_name === tag && !r.draft && !r.prerelease
        ) &&
        packument?.versions[previous]?.version === previous &&
        packument['dist-tags'].latest === previous,
      'Prior release history missing or inconsistent'
    );
    for (const version of [...gitTags, ...published.map((r) => r.tag_name)]
      .map((t) => tagParts(t).version)
      .concat(Object.keys(packument.versions))) {
      assert(semver.lte(version, previous), 'Unexpected newer version');
    }
  }
}

function githubReleases() {
  const pages = JSON.parse(
    run('gh', [
      'api',
      '--paginate',
      '--slurp',
      'repos/' + repo + '/releases?per_page=100',
    ])
  );
  assert(
    pages.length && pages.every(Array.isArray),
    'Incomplete release history'
  );
  return pages.flat();
}

function checkVersion(item, first) {
  assert.deepEqual(tagParts(item.tag), {
    project: item.project,
    version: item.version,
  });
  assert(
    semver.valid(item.version) === item.version &&
      !semver.prerelease(item.version) &&
      semver.gt(item.version, item.previous),
    'Invalid release version'
  );
  assert(
    first
      ? item.previous === '0.0.0' && item.version === '0.0.1'
      : item.previous !== '0.0.0' &&
          !(
            semver.major(item.previous) === 0 && semver.major(item.version) > 0
          ),
    'Unexpected first release or stabilization'
  );
}

module.exports = {
  repo,
  registry,
  run,
  git,
  json,
  hash,
  integrity,
  npmModule,
  tagParts,
  selection,
  commit,
  checkManifest,
  metadata,
  history,
  githubReleases,
  checkVersion,
};
