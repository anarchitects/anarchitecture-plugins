import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  createNxWorkspaceAdapterResult,
  readNxWorkspaceSnapshot,
} from '@anarchitects/governance-adapter-nx';
import extension, {
  createGovernanceExtensionNx,
} from '@anarchitects/governance-extension-nx';
import { buildGovernanceWorkspace } from '@anarchitects/governance-core';
import { assessEnvironment } from '@anarchitects/governance-core/architecture';

// A hoisted Core can hide an older copy nested under the host or adapter.
const require = createRequire(import.meta.url);
const core = '@anarchitects/governance-core/package.json';
const adapter = '@anarchitects/governance-adapter-nx/package.json';
const host = '@anarchitects/nx-governance';
const consumers = [
  require.resolve(adapter),
  require.resolve('@anarchitects/governance-extension-nx/package.json'),
];
if (require('./package.json').dependencies[host]) {
  const entry = require.resolve(host + '/package.json');
  assert.equal(createRequire(entry).resolve(adapter), require.resolve(adapter));
  assert.equal(
    (await import(host)).buildGovernanceWorkspace,
    buildGovernanceWorkspace
  );
  consumers.push(entry);
}
for (const path of consumers) {
  assert.equal(createRequire(path).resolve(core), require.resolve(core), path);
}
assert.equal(createGovernanceExtensionNx().id, extension.id);

const snapshot = await readNxWorkspaceSnapshot();
const workspace = buildGovernanceWorkspace(
  createNxWorkspaceAdapterResult(snapshot)
);
assert(workspace.nodes.some((node) => node.id === 'db'));

// Discovering a project is insufficient proof that a scan was performed.
const report = assessEnvironment({
  version: 1,
  id: 'consumer',
  asOf: '2026-01-01T00:00:00Z',
  inventories: [
    { sourceId: 'nx', revision: 'fixture', authority: 'discovered', workspace },
  ],
  links: [],
  requirements: [
    {
      id: 'scan',
      reference: { workspaceId: workspace.id, nodeId: 'db' },
      capabilityId: 'inventory',
      evidenceId: 'scan',
    },
  ],
});
assert.equal(report.status, 'unverified');
assert(report.coverage[0].gaps.includes('missing-evidence'));
