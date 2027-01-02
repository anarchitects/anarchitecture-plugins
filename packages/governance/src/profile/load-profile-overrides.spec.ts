import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  backendLayered3TierProfile,
  backendLayeredDddProfile,
  createBackendLayered3TierStarterProfile,
  createBackendLayeredDddStarterProfile,
} from '../presets/backend-layered/profile.js';
import {
  createFrontendLayeredStarterProfile,
  frontendLayeredProfile,
} from '../presets/frontend-layered/profile.js';
import { createLayeredWorkspaceStarterProfile } from '../presets/layered-workspace/profile.js';
import { loadProfileOverrides } from './load-profile-overrides.js';

describe('loadProfileOverrides', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns defaults with empty exceptions when the profile file is missing', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      const result = await loadProfileOverrides(
        workspaceRoot,
        'missing-profile'
      );

      expect(result.exceptions).toEqual([]);
      expect(result.nodeOverrides).toEqual({});
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('loads existing profile files and merges overrides', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        boundaryPolicySource: 'profile',
        layers: ['app', 'feature', 'util'],
        allowedDomainDependencies: {
          '*': ['shared'],
        },
        ownership: {
          required: false,
        },
        metrics: {
          architecturalEntropyWeight: 0.4,
        },
        nodeOverrides: {
          'billing-app': {
            documentation: true,
          },
        },
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.exceptions).toEqual([]);
      expect(result.layers).toEqual(['app', 'feature', 'util']);
      expect(result.ownership).toEqual({
        required: false,
      });
      expect(result.metrics?.['architectural-entropy']).toBe(0.4);
      expect(result.nodeOverrides).toEqual({
        'billing-app': {
          documentation: true,
        },
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('loads host runtime renderer and settings config separately from canonical profile overrides', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        runtime: {
          renderers: [
            {
              id: 'cli',
              enabled: true,
              options: {
                verbose: false,
              },
            },
            {
              id: 'governance-graph',
              enabled: true,
            },
          ],
          settings: {
            severityThreshold: 'warning',
          },
        },
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.runtimeConfig).toEqual({
        renderers: [
          {
            id: 'cli',
            enabled: true,
            options: {
              verbose: false,
            },
          },
          {
            id: 'governance-graph',
            enabled: true,
          },
        ],
        settings: {
          severityThreshold: 'warning',
        },
      });
      expect(result.runtimeWarnings).toEqual([]);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('normalizes deprecated composition renderers/settings but ignores extension activation there', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        composition: {
          legacyPluginProbing: false,
          extensions: [
            {
              package: '@anarchitects/governance-extension-nx',
              optional: false,
            },
          ],
          renderers: [
            {
              id: 'json',
              enabled: true,
            },
          ],
          settings: {
            severityThreshold: 'warning',
          },
        },
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.runtimeConfig).toEqual({
        renderers: [
          {
            id: 'json',
            enabled: true,
          },
        ],
        settings: {
          severityThreshold: 'warning',
        },
      });
      expect(result.runtimeWarnings).toEqual([
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} contains deprecated composition-based extension activation. Move extensions into the Governance plugin options.extensions in nx.json and remove legacyPluginProbing. Profile-level extension loading is ignored.`,
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} uses deprecated composition.renderers. Move renderer defaults under runtime.renderers.`,
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} uses deprecated composition.settings. Move host runtime settings under runtime.settings.`,
      ]);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects unknown renderer ids in runtime config', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        runtime: {
          renderers: [
            {
              id: 'unknown-renderer',
            },
          ],
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has unknown runtime renderer "unknown-renderer".`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects invalid profile composition extension config early', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        composition: {
          extensions: [
            {
              package: '',
            },
          ],
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has invalid composition.extensions[0].package: expected a non-empty string.`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('passes through optional normalized rule configuration without changing legacy fields', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        rules: {
          'project-name-convention': {
            enabled: true,
            options: {
              pattern: '^[a-z-]+$',
            },
          },
          'missing-domain': {
            enabled: true,
            options: {
              required: true,
            },
          },
        },
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.rules).toEqual({
        'project-name-convention': {
          enabled: true,
          options: {
            pattern: '^[a-z-]+$',
          },
        },
        'missing-domain': {
          enabled: true,
          options: {
            required: true,
          },
        },
      });
      expect(result.layers).toEqual(frontendLayeredProfile.layers);
      expect(result.allowedDomainDependencies).toEqual(
        frontendLayeredProfile.allowedDomainDependencies
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('normalizes explicit layer dependency matrices deterministically', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        layers: ['app', 'feature', 'ui', 'data-access', 'util'],
        allowedLayerDependencies: {
          app: ['util', 'feature', 'ui', 'util'],
          feature: ['data-access', 'ui', 'ui'],
          util: [],
        },
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.allowedLayerDependencies).toEqual({
        app: ['feature', 'ui', 'util'],
        feature: ['ui', 'data-access'],
        util: [],
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('resolves the frontend-layered profile name with the expected defaults', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.layers).toEqual(frontendLayeredProfile.layers);
      expect(result.allowedDomainDependencies).toEqual(
        frontendLayeredProfile.allowedDomainDependencies
      );
      expect(result.ownership).toEqual(frontendLayeredProfile.ownership);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('lets frontend-layered fall back to an existing layered-workspace runtime profile file', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(
        workspaceRoot,
        {
          boundaryPolicySource: 'profile',
          layers: ['app', 'feature', 'util'],
          nodeOverrides: {
            checkout: {
              documentation: true,
            },
          },
        },
        'layered-workspace'
      );

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.layers).toEqual(['app', 'feature', 'util']);
      expect(result.nodeOverrides).toEqual({
        checkout: {
          documentation: true,
        },
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('resolves backend-layered-3tier with its dedicated layer taxonomy', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      const result = await loadProfileOverrides(
        workspaceRoot,
        'backend-layered-3tier'
      );

      expect(result.layers).toEqual(backendLayered3TierProfile.layers);
      expect(createBackendLayered3TierStarterProfile().layers).toEqual([
        'api',
        'service',
        'data-access',
      ]);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('resolves backend-layered-ddd with its dedicated layer taxonomy', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      const result = await loadProfileOverrides(
        workspaceRoot,
        'backend-layered-ddd'
      );

      expect(result.layers).toEqual(backendLayeredDddProfile.layers);
      expect(createBackendLayeredDddStarterProfile().layers).toEqual([
        'api',
        'application',
        'domain',
        'infrastructure',
      ]);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('loads ESLint constraints from a custom helper path declared in the runtime profile', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        boundaryPolicySource: 'eslint',
        eslint: {
          helperPath: 'tools/custom/governance-helper.mjs',
        },
      });
      writeHelper(
        workspaceRoot,
        'tools/custom/governance-helper.mjs',
        `export const governanceDepConstraints = [
  {
    sourceTag: 'domain:billing',
    onlyDependOnLibsWithTags: ['domain:shared', 'domain:reporting'],
  },
];
`
      );

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.eslintHelperPath).toBe(
        'tools/custom/governance-helper.mjs'
      );
      expect(result.runtimeWarnings).toEqual([
        'Boundary policy source is ESLint constraints (tools/custom/governance-helper.mjs). Profile allowedDomainDependencies is treated as fallback.',
      ]);
      expect(result.allowedDomainDependencies).toEqual({
        '*': ['shared'],
        billing: ['reporting', 'shared'],
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('loads and normalizes policy and conformance exceptions', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        exceptions: [
          {
            id: ' z-conformance ',
            source: 'conformance',
            scope: {
              source: 'conformance',
              ruleId: ' enforce-module-boundaries ',
              relatedNodeIds: ['payments-lib', 'checkout-app', 'payments-lib'],
            },
            reason: ' Known migration overlap. ',
            owner: ' @org/architecture ',
            review: {
              reviewBy: ' 2026-06-01 ',
            },
          },
          {
            id: ' a-policy ',
            source: 'policy',
            scope: {
              source: 'policy',
              ruleId: ' domain-boundary ',
              nodeId: ' billing-feature ',
              relatedNodeIds: [' shared-util '],
            },
            reason: ' Transitional boundary. ',
            owner: ' @org/architecture ',
            review: {
              expiresAt: ' 2026-08-01 ',
            },
          },
        ],
      });

      const result = await loadProfileOverrides(
        workspaceRoot,
        'frontend-layered'
      );

      expect(result.exceptions).toEqual([
        {
          id: 'a-policy',
          source: 'policy',
          scope: {
            source: 'policy',
            ruleId: 'domain-boundary',
            nodeId: 'billing-feature',
            relatedNodeIds: ['shared-util'],
          },
          reason: 'Transitional boundary.',
          owner: '@org/architecture',
          review: {
            expiresAt: '2026-08-01',
          },
        },
        {
          id: 'z-conformance',
          source: 'conformance',
          scope: {
            source: 'conformance',
            ruleId: 'enforce-module-boundaries',
            relatedNodeIds: ['checkout-app', 'payments-lib'],
          },
          reason: 'Known migration overlap.',
          owner: '@org/architecture',
          review: {
            reviewBy: '2026-06-01',
          },
        },
      ]);
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects unknown allowedLayerDependencies source layers', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        layers: ['app', 'feature', 'util'],
        allowedLayerDependencies: {
          platform: ['util'],
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has invalid allowedLayerDependencies source layer "platform": layer is not declared in layers.`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects unknown allowedLayerDependencies target layers', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        layers: ['app', 'feature', 'util'],
        allowedLayerDependencies: {
          app: ['feature', 'platform'],
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has invalid allowedLayerDependencies target layer "platform" for source layer "app": layer is not declared in layers.`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects non-array allowedLayerDependencies target lists', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        layers: ['app', 'feature', 'util'],
        allowedLayerDependencies: {
          app: 'feature',
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has invalid allowedLayerDependencies target list for source layer "app": expected an array.`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects non-array exceptions', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        exceptions: {
          id: 'invalid',
        },
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has invalid exceptions: expected an array.`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects invalid exception entries with file-aware context', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        exceptions: [
          {
            id: 'bad-review',
            source: 'policy',
            scope: {
              source: 'policy',
              ruleId: 'domain-boundary',
              nodeId: 'billing-feature',
            },
            reason: 'Missing review window.',
            owner: '@org/architecture',
            review: {},
          },
        ],
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toMatchObject({
        message: expect.stringContaining(
          `Governance profile at ${path.join(
            workspaceRoot,
            'tools/governance/profiles/frontend-layered.json'
          )} has invalid exception "bad-review" at index 0: Governance exception review must define reviewBy or expiresAt.`
        ),
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects duplicate exception ids', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        exceptions: [
          {
            id: 'duplicate-id',
            source: 'policy',
            scope: {
              source: 'policy',
              ruleId: 'domain-boundary',
              nodeId: 'billing-feature',
            },
            reason: 'First exception.',
            owner: '@org/architecture',
            review: {
              reviewBy: '2026-06-01',
            },
          },
          {
            id: 'duplicate-id',
            source: 'conformance',
            scope: {
              source: 'conformance',
              ruleId: 'enforce-module-boundaries',
            },
            reason: 'Second exception.',
            owner: '@org/architecture',
            review: {
              expiresAt: '2026-08-01',
            },
          },
        ],
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toThrow(
        `Governance profile at ${path.join(
          workspaceRoot,
          'tools/governance/profiles/frontend-layered.json'
        )} has duplicate exception id "duplicate-id".`
      );
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('rejects mismatched top-level and scope sources through the loader', async () => {
    const workspaceRoot = mkTempWorkspaceRoot();

    try {
      writeProfile(workspaceRoot, {
        exceptions: [
          {
            id: 'source-mismatch',
            source: 'policy',
            scope: {
              source: 'conformance',
              ruleId: 'enforce-module-boundaries',
            },
            reason: 'Mismatched source.',
            owner: '@org/architecture',
            review: {
              reviewBy: '2026-06-01',
            },
          },
        ],
      });

      await expect(
        loadProfileOverrides(workspaceRoot, 'frontend-layered')
      ).rejects.toMatchObject({
        message: expect.stringContaining(
          'Exception "source-mismatch" has source "policy" but scope source "conformance".'
        ),
      });
    } finally {
      cleanupTempWorkspaceRoot(workspaceRoot);
    }
  });

  it('does not reintroduce angular-cleanup into runtime profile loading', () => {
    const files = [
      path.join(__dirname, 'load-profile-overrides.ts'),
      path.join(__dirname, 'runtime-profile.ts'),
    ];

    for (const filePath of files) {
      expect(readFileSync(filePath, 'utf8')).not.toContain('angular-cleanup');
    }

    expect(createLayeredWorkspaceStarterProfile()).toEqual(
      createFrontendLayeredStarterProfile()
    );
  });
});

function mkTempWorkspaceRoot(): string {
  return mkdtempSync(path.join(tmpdir(), 'nx-governance-profile-'));
}

function cleanupTempWorkspaceRoot(workspaceRoot: string): void {
  rmSync(workspaceRoot, { recursive: true, force: true });
}

function writeProfile(
  workspaceRoot: string,
  content: Record<string, unknown>,
  profileName = 'frontend-layered'
): void {
  const profilesDir = path.join(workspaceRoot, 'tools/governance/profiles');
  mkdirSync(profilesDir, { recursive: true });
  writeFileSync(
    path.join(profilesDir, `${profileName}.json`),
    `${JSON.stringify(content, null, 2)}\n`
  );
}

function writeHelper(
  workspaceRoot: string,
  helperPath: string,
  content: string
): void {
  const absolutePath = path.join(workspaceRoot, helperPath);
  mkdirSync(path.dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content);
}
