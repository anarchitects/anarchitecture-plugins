// The Python driver provides a detached, offline copy of the public history.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';

assert.equal(process.cwd(), process.env.GOVERNANCE_SCRATCH);
const [, , output, lane, root, operation] = process.argv;
const host = createRequire(resolve('package.json'));
const { ReleaseClient } = host('nx/release');
const graph = await host('@nx/devkit').createProjectGraphAsync();
const core = 'governance-core';
const napi = core + '-napi';
const rust = core + '-rust';
const project = lane === 'cargo' ? rust : core;
const config = host('./nx.json').release;
const diff = () => execFileSync('git', ['diff', '--binary', 'HEAD']);
const untracked = () =>
  execFileSync('git', ['ls-files', '--others', '--exclude-standard']);
const before = diff();
const others = untracked();
assert.equal(config.releaseTag.pattern, '{projectName}@{version}');
assert.equal(config.projectsRelationship, 'independent');
assert.equal(config.version.adjustSemverBumpsForZeroMajorVersion, true);
assert.equal(config.version.conventionalCommits, true);
assert.equal(config.version.updateDependents, 'auto');
assert.equal(config.version.preserveMatchingDependencyRanges, false);
assert(!config.groups && !config.docker && !config.version.preVersionCommand);
assert.equal(config.changelog.projectChangelogs.createRelease, false);
assert(!config.projects.includes(napi));
for (const [id, path] of [
  [core, root],
  [napi, root + '/bindings/napi'],
  [rust, root + '/rust'],
]) {
  assert.equal(graph.nodes[id].data.root, path);
}
for (const [source, target] of [
  [core, napi],
  [napi, rust],
]) {
  assert(graph.dependencies[source].some((edge) => edge.target === target));
}
const targets = graph.nodes[core].data.targets;
const pack = targets['pack-native-candidate'];
assert.deepEqual(pack.dependsOn, ['build', '^cargo-build']);
assert.deepEqual(graph.nodes[napi].data.targets['cargo-build'].dependsOn, [
  '^cargo-build',
]);
assert.deepEqual(pack.outputs, [
  '{workspaceRoot}/dist/governance-core-candidate',
]);
// The two native builds use the same output template at distinct nested roots.
const writers = new Map();
for (const [id, { data }] of Object.entries(graph.nodes)) {
  for (const [name, target] of Object.entries(data.targets)) {
    for (const output of target.outputs ?? []) {
      const path = output
        .replace('{projectRoot}', data.root)
        .replace('{workspaceRoot}/', '');
      if (!writers.has(path)) writers.set(path, []);
      writers.get(path).push(id + ':' + name);
    }
  }
}
assert.deepEqual(writers.get('dist/governance-core-candidate'), [
  core + ':pack-native-candidate',
]);
for (const id of [rust, napi]) {
  assert.deepEqual(writers.get(graph.nodes[id].data.root + '/dist/native'), [
    id + ':cargo-build',
  ]);
}

if (lane === 'cargo') {
  // The owner's actions can read an existing version but cannot advance it.
  config.projects = [rust];
  config.version.versionActions = resolve(
    'tools/governance-cargo/cargo-version-actions.cjs'
  );
} else {
  assert.equal(lane, 'npm');
  config.version.versionActionsOptions = { skipLockFileUpdate: true };
}
const client = new ReleaseClient(config, true);
const options = {
  projects: [project],
  gitCommit: false,
  gitPush: false,
  gitTag: false,
  stageChanges: false,
};
const { projectsVersionData: versions } = await client.releaseVersion({
  ...options,
  dryRun: true,
});
const projects = Object.keys(versions).filter((p) => versions[p].newVersion);
const notes = {};
if (operation === 'prepare' || operation === 'compare') {
  assert.equal(lane, 'npm');
  assert(projects.includes(core));
  const log = { ...options, projects, versionData: versions };
  const { projectChangelogs } = await client.releaseChangelog({
    ...log,
    dryRun: true,
  });
  for (const name of projects) {
    notes[name] = projectChangelogs[name].contents;
    assert(notes[name].includes(versions[name].newVersion));
  }
  assert.deepEqual(diff(), before);
  assert.deepEqual(untracked(), others);
  if (operation === 'prepare') {
    const result = await client.releaseVersion({ ...options, dryRun: false });
    assert.deepEqual(result.projectsVersionData, versions);
    const written = await client.releaseChangelog({ ...log, dryRun: false });
    for (const name of projects)
      assert.equal(written.projectChangelogs[name].contents, notes[name]);
  }
} else {
  assert.equal(operation, 'noop');
  assert.deepEqual(projects, []);
}
writeFileSync(output, JSON.stringify({ versions, notes }), { flag: 'wx' });
