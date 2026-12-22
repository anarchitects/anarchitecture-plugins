// Runs in a fresh process in the installed application, outside the Nx host.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  cases,
  verifyCase,
  verifyRuntimeSurface,
} from './conformance/replay.ts';
import { verifyCallbackBoundary } from './conformance/callbacks.mjs';

const mode = process.argv[2];
const name = '@anarchitects/governance-core';
const require = createRequire(import.meta.url);
const manifest = require(name + '/package.json');
assert.equal(manifest.version, mode === 'previous' ? '0.4.4' : '0.4.5');
const api = await import(name);
const js = await import(
  './node_modules/@anarchitects/governance-core/dist/index.js'
);
assert.equal(
  require(name).buildGovernanceWorkspace,
  api.buildGovernanceWorkspace
);
assert.equal(
  api.buildGovernanceWorkspace === js.buildGovernanceWorkspace,
  mode !== 'native'
);
const workspace = api.buildGovernanceWorkspace({
  nodes: [{ id: 'sample', kind: 'project' }],
});
assert.equal(workspace.nodes[0].id, 'sample');
verifyRuntimeSurface(api);
for (const entry of cases) await verifyCase(api, entry);
await verifyCallbackBoundary(js, api, api.buildGovernanceAssessmentArtifacts);
console.log(
  'Installed Core',
  manifest.version,
  process.platform,
  process.arch,
  mode,
  cases.length,
  'cases and callbacks'
);
