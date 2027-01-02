import type { CreateNodesContext, CreateNodesResultArray } from '@nx/devkit';

import { GOVERNANCE_INFERRED_TARGET_NAMES } from '../compatibility/public-workflows.js';
import { createNodesV2 } from './index.js';

describe('governance plugin createNodesV2', () => {
  const createNodes = createNodesV2[1];
  const context: CreateNodesContext = {
    workspaceRoot: '/workspace',
    nxJsonConfiguration: {} as CreateNodesContext['nxJsonConfiguration'],
  };

  it('returns no inferred targets when no governance profile files are discovered', async () => {
    const results = await createNodes([], undefined, context);

    expect(results).toEqual([]);
  });

  it('infers the four core governance targets for a single profile file', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/backend-layered-ddd.json'],
      undefined,
      context
    );

    expect(collectTargets(results)).toEqual({
      'repo-health': expect.objectContaining({
        executor: '@anarchitects/nx-governance:repo-health',
        cache: true,
        inputs: [
          'default',
          '{workspaceRoot}/tools/governance/**/*',
          '{workspaceRoot}/nx.json',
        ],
        outputs: [],
        options: {
          profile: 'backend-layered-ddd',
          output: 'cli',
        },
      }),
      'repo-boundaries': expect.objectContaining({
        executor: '@anarchitects/nx-governance:repo-boundaries',
        options: {
          profile: 'backend-layered-ddd',
          output: 'cli',
        },
      }),
      'repo-ownership': expect.objectContaining({
        executor: '@anarchitects/nx-governance:repo-ownership',
        options: {
          profile: 'backend-layered-ddd',
          output: 'cli',
        },
      }),
      'repo-architecture': expect.objectContaining({
        executor: '@anarchitects/nx-governance:repo-architecture',
        options: {
          profile: 'backend-layered-ddd',
          output: 'cli',
        },
      }),
    });
    expect(collectTargets(results)['governance-graph']).toBeUndefined();
  });

  it('attaches inferred governance targets to the root project only', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/frontend-layered.json'],
      undefined,
      context
    );

    expect(collectProjectRoots(results)).toEqual(['.']);
    expect(collectTargets(results)['repo-health']).toEqual(
      expect.objectContaining({
        executor: '@anarchitects/nx-governance:repo-health',
        options: {
          profile: 'frontend-layered',
          output: 'cli',
        },
      })
    );
  });

  it('prefers frontend-layered when multiple profiles exist', async () => {
    const results = await createNodes(
      [
        'tools/governance/profiles/backend-layered-ddd.json',
        'tools/governance/profiles/frontend-layered.json',
      ],
      undefined,
      context
    );

    expect(collectTargets(results)['repo-health']?.options).toEqual({
      profile: 'frontend-layered',
      output: 'cli',
    });
  });

  it('keeps inferred target configuration deterministic regardless of profile file order', async () => {
    const forward = await createNodes(
      [
        'tools/governance/profiles/z-team.json',
        'tools/governance/profiles/a-team.json',
      ],
      undefined,
      context
    );
    const reverse = await createNodes(
      [
        'tools/governance/profiles/a-team.json',
        'tools/governance/profiles/z-team.json',
      ],
      undefined,
      context
    );

    expect(collectTargets(forward)).toEqual(collectTargets(reverse));
  });

  it('falls back to lexical-first profile name when frontend-layered is absent', async () => {
    const results = await createNodes(
      [
        'tools/governance/profiles/z-team.json',
        'tools/governance/profiles/a-team.json',
      ],
      undefined,
      context
    );

    expect(collectTargets(results)['repo-health']?.options).toEqual({
      profile: 'a-team',
      output: 'cli',
    });
  });

  it('supports profileGlob as a narrowing filter over discovered profile files', async () => {
    const results = await createNodes(
      [
        'tools/governance/profiles/frontend-layered.json',
        'tools/governance/profiles/backend-layered-ddd.json',
      ],
      {
        profileGlob: 'tools/governance/profiles/backend-*.json',
        extensions: [{ package: 'uninstalled-during-graph-creation' }],
      },
      context
    );

    expect(collectTargets(results)['repo-health']?.options).toEqual({
      profile: 'backend-layered-ddd',
      output: 'cli',
    });
  });

  it('returns no inferred targets when no profiles match the configured glob', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/frontend-layered.json'],
      {
        profileGlob: 'tools/governance/profiles/backend-*.json',
      },
      context
    );

    expect(results).toEqual([]);
  });

  it('keeps unknown profile names deterministic without inventing new target names', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/custom-team.json'],
      undefined,
      context
    );

    expect(Object.keys(collectTargets(results))).toEqual([
      ...GOVERNANCE_INFERRED_TARGET_NAMES,
    ]);
    expect(collectTargets(results)['repo-health']?.options).toEqual({
      profile: 'custom-team',
      output: 'cli',
    });
  });

  it('preserves explicit-only governance target options without requiring inference', async () => {
    const mergedTargets = await mergeTargets(
      {},
      {
        'governance-graph': {
          executor: '@anarchitects/nx-governance:governance-graph',
          options: {
            profile: 'custom-graph',
            format: 'json',
            outputPath: 'dist/custom/governance-graph.json',
          },
          metadata: {
            description: 'Explicit graph target.',
          },
        },
      }
    );

    expect(mergedTargets['governance-graph']).toEqual({
      executor: '@anarchitects/nx-governance:governance-graph',
      options: {
        profile: 'custom-graph',
        format: 'json',
        outputPath: 'dist/custom/governance-graph.json',
      },
      metadata: {
        description: 'Explicit graph target.',
      },
    });
  });

  it('keeps explicit repo-health configuration authoritative when the same target is also inferred', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/frontend-layered.json'],
      undefined,
      context
    );

    const mergedTargets = await mergeTargets(collectTargets(results), {
      'repo-health': {
        executor: '@anarchitects/nx-governance:repo-health',
        options: {
          profile: 'custom-health',
          output: 'json',
          failOnViolation: true,
        },
        metadata: {
          description: 'Explicit health target.',
        },
      },
    });

    expect(mergedTargets['repo-health']).toEqual({
      executor: '@anarchitects/nx-governance:repo-health',
      cache: true,
      inputs: [
        'default',
        '{workspaceRoot}/tools/governance/**/*',
        '{workspaceRoot}/nx.json',
      ],
      outputs: [],
      options: {
        profile: 'custom-health',
        output: 'json',
        failOnViolation: true,
      },
      metadata: {
        description: 'Explicit health target.',
      },
    });
    expect(mergedTargets['repo-boundaries']?.options).toEqual({
      profile: 'frontend-layered',
      output: 'cli',
    });
  });

  it('keeps explicit governance-graph targets alongside inferred core targets because graph inference is disabled', async () => {
    const results = await createNodes(
      ['tools/governance/profiles/frontend-layered.json'],
      undefined,
      context
    );

    const mergedTargets = await mergeTargets(collectTargets(results), {
      'governance-graph': {
        executor: '@anarchitects/nx-governance:governance-graph',
        options: {
          format: 'html',
          outputPath: 'dist/governance/graph.html',
        },
      },
    });

    expect(mergedTargets['governance-graph']).toEqual({
      executor: '@anarchitects/nx-governance:governance-graph',
      options: {
        format: 'html',
        outputPath: 'dist/governance/graph.html',
      },
    });
    expect(Object.keys(mergedTargets)).toEqual(
      expect.arrayContaining([
        'repo-health',
        'repo-boundaries',
        'repo-ownership',
        'repo-architecture',
        'governance-graph',
      ])
    );
  });
});

function collectTargets(
  results: CreateNodesResultArray
): Record<string, Record<string, unknown>> {
  const collected: Record<string, Record<string, unknown>> = {};

  for (const [, result] of results) {
    const targets = result.projects?.['.']?.targets ?? {};

    for (const [targetName, targetConfig] of Object.entries(targets)) {
      collected[targetName] = targetConfig as Record<string, unknown>;
    }
  }

  return collected;
}

function collectProjectRoots(results: CreateNodesResultArray): string[] {
  const roots = new Set<string>();

  for (const [, result] of results) {
    for (const root of Object.keys(result.projects ?? {})) {
      roots.add(root);
    }
  }

  return [...roots].sort((left, right) => left.localeCompare(right));
}

async function mergeTargets(
  inferredTargets: Record<string, Record<string, unknown>>,
  explicitTargets: Record<string, Record<string, unknown>>
): Promise<Record<string, Record<string, unknown>>> {
  const mergedTargets = { ...inferredTargets };

  for (const [targetName, explicitTarget] of Object.entries(explicitTargets)) {
    const inferredTarget = mergedTargets[targetName];

    mergedTargets[targetName] = inferredTarget
      ? {
          ...inferredTarget,
          ...explicitTarget,
          options: {
            ...(inferredTarget['options'] as
              | Record<string, unknown>
              | undefined),
            ...(explicitTarget['options'] as
              | Record<string, unknown>
              | undefined),
          },
          metadata: {
            ...(inferredTarget['metadata'] as
              | Record<string, unknown>
              | undefined),
            ...(explicitTarget['metadata'] as
              | Record<string, unknown>
              | undefined),
          },
        }
      : explicitTarget;
  }

  return mergedTargets;
}
