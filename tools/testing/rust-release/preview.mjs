// Run only in the proof's detached, disposable Modeling checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

assert.equal(process.cwd(), process.env.MODELING_RELEASE_SCRATCH);
const [, , output, lane, operation] = process.argv;
assert(['preview', 'materialize'].includes(operation));
const host = createRequire(resolve('package.json'));
const { ReleaseClient } = host('nx/release');
const config = host('./nx.json').release;
const npm = ['modeling-core', 'modeling-metamodel'];
assert.deepEqual(config.projects, npm);
assert.equal(config.projectsRelationship, 'independent');
assert.equal(config.version.conventionalCommits, true);
assert.equal(config.version.adjustSemverBumpsForZeroMajorVersion, true);
assert(!config.groups && !config.version.preVersionCommand && !config.docker);
assert.equal(config.changelog.projectChangelogs.createRelease, false);
const units = [];
if (lane === 'cargo') {
  const local = (file) => import(pathToFileURL(resolve('tools/release', file)));
  const { distributionIdentities } = await local('distribution-identities.mjs');
  const { latestCargoTag } = await local('cargo-history.mjs');
  const graph = await host('@nx/devkit').createProjectGraphAsync();
  const cargo = JSON.parse(
    execFileSync('cargo', [
      'metadata',
      '--format-version',
      '1',
      '--frozen',
      '--no-deps',
    ])
  );
  for (const unit of distributionIdentities(graph, cargo)) {
    if (unit.registry !== 'crates.io') continue;
    // Historical tag trees keep their original roots, including after a move.
    const root =
      unit.root === 'packages/modeling-metamodel/semantic'
        ? 'packages/modeling-metamodel/rust'
        : unit.root;
    assert.equal(
      latestCargoTag({ ...unit, root }, 'HEAD'),
      unit.tagPrefix + unit.sourceVersion
    );
    units.push(unit);
  }
  assert.deepEqual(
    units.map((u) => u.project),
    npm.map((p) => p + '-rust')
  );
  config.projects = units.map((u) => u.project);
  config.releaseTag.pattern = units[0].tagPattern;
  config.version.versionActions = resolve(
    'tools/release/cargo-version-actions.cjs'
  );
  config.version.versionPrefix = '=';
  config.changelog.projectChangelogs.file =
    '{projectRoot}/' + units[0].changelog;
  config.changelog.projectChangelogs.renderOptions = {
    versionTitleDate: false,
    applyUsernameToAuthors: false,
  };
} else {
  assert.equal(lane, 'npm');
  // No package manager subprocesses. Check the existing workspace protocol separately.
  config.version.versionActionsOptions = { skipLockFileUpdate: true };
}
const client = new ReleaseClient(config, true);
const opts = {
  projects: config.projects,
  gitCommit: false,
  gitTag: false,
  gitPush: false,
  stageChanges: false,
};
const { projectsVersionData: versions } = await client.releaseVersion({
  ...opts,
  dryRun: true,
});
const projects = Object.keys(versions).filter((p) => versions[p].newVersion);
const notes = {};
if (projects.length) {
  const log = { ...opts, projects, versionData: versions };
  const { projectChangelogs } = await client.releaseChangelog({
    ...log,
    dryRun: true,
  });
  for (const p of projects) {
    notes[p] = projectChangelogs[p].contents;
    assert(notes[p].includes(versions[p].newVersion));
  }
  if (operation === 'materialize') {
    assert.equal(
      execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }),
      ''
    );
    const result = await client.releaseVersion({ ...opts, dryRun: false });
    assert.deepEqual(result.projectsVersionData, versions);
    const written = await client.releaseChangelog({ ...log, dryRun: false });
    for (const p of projects) {
      assert.equal(written.projectChangelogs[p].contents, notes[p]);
    }
  }
}
writeFileSync(output, JSON.stringify({ versions, notes, units }), {
  flag: 'wx',
});
