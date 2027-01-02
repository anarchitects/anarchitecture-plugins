import * as nxDevkit from '@nx/devkit';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import type { GovernanceWorkspaceAdapterResult } from '@anarchitects/governance-core';

import {
  createNxWorkspaceSnapshotFromProjectGraph,
  createNxWorkspaceAdapterResult,
  discoverGovernanceProfileFiles,
  isDefaultWorkspaceRootTaskContainerProject,
  readNxWorkspaceSnapshot,
  resolveProjectTagsAndMetadata,
} from './read-workspace.js';
import type { AdapterWorkspaceSnapshot } from './types.js';

describe('read-workspace adapter compatibility', () => {
  let testRoot: string;

  beforeEach(() => {
    testRoot = join(tmpdir(), `nx-governance-read-workspace-${Date.now()}`);
    mkdirSync(testRoot, { recursive: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(testRoot, { recursive: true, force: true });
  });

  it('reads tags and metadata from project.json when package nx config is absent', () => {
    const projectRoot = 'libs/orders';
    const absProjectRoot = join(testRoot, projectRoot);
    mkdirSync(absProjectRoot, { recursive: true });

    writeFileSync(
      join(absProjectRoot, 'project.json'),
      JSON.stringify(
        {
          name: 'orders',
          tags: ['domain:orders', 'layer:feature'],
          metadata: {
            ownership: {
              team: '@org/orders',
            },
            documentation: true,
          },
        },
        null,
        2
      )
    );

    const result = resolveProjectTagsAndMetadata(projectRoot, testRoot);

    expect(result.tags).toEqual(['domain:orders', 'layer:feature']);
    expect(result.metadata).toEqual({
      ownership: {
        team: '@org/orders',
      },
      documentation: true,
    });
  });

  it('merges package.json nx, project.json, and graph values deterministically', () => {
    const projectRoot = 'libs/shared';
    const absProjectRoot = join(testRoot, projectRoot);
    mkdirSync(absProjectRoot, { recursive: true });

    writeFileSync(
      join(absProjectRoot, 'package.json'),
      JSON.stringify(
        {
          name: '@test/shared',
          nx: {
            tags: ['domain:shared'],
            metadata: {
              ownership: {
                team: '@org/shared-from-package',
              },
              documentation: true,
            },
          },
        },
        null,
        2
      )
    );

    writeFileSync(
      join(absProjectRoot, 'project.json'),
      JSON.stringify(
        {
          name: 'shared',
          tags: ['layer:util'],
          metadata: {
            ownership: {
              team: '@org/shared-from-project-json',
            },
          },
        },
        null,
        2
      )
    );

    const result = resolveProjectTagsAndMetadata(
      projectRoot,
      testRoot,
      ['domain:graph-derived'],
      {
        documentation: false,
        source: 'graph',
      }
    );

    expect(result.tags).toEqual([
      'domain:shared',
      'layer:util',
      'domain:graph-derived',
    ]);
    expect(result.metadata).toEqual({
      ownership: {
        team: '@org/shared-from-project-json',
      },
      documentation: false,
      source: 'graph',
    });
  });

  it('omits absent Nx metadata without losing explicit falsy values', () => {
    const graph = {
      description: undefined,
      documentation: false,
      value: null,
      count: 0,
    };
    const { metadata } = resolveProjectTagsAndMetadata(
      'apps/db',
      testRoot,
      [],
      graph
    );

    expect(metadata).toStrictEqual({
      documentation: false,
      value: null,
      count: 0,
    });
    expect(graph).toHaveProperty('description');
  });

  it('creates a Governance Core-compatible adapter result from a snapshot seam', () => {
    const snapshot: AdapterWorkspaceSnapshot = {
      root: '/workspace',
      projects: [
        {
          name: 'booking-ui',
          root: 'libs/booking/ui',
          sourceRoot: 'libs/booking/ui/src',
          type: 'library',
          tags: ['scope:booking', 'layer:ui'],
          nxTags: ['scope:booking', 'layer:ui', 'type:ui'],
          targets: ['build', 'test'],
          implicitDependencies: ['shared'],
          metadata: {
            documentation: true,
          },
        },
      ],
      dependencies: [],
      codeownersByProject: {
        'booking-ui': ['@booking-team'],
      },
    };

    const result = createNxWorkspaceAdapterResult(snapshot);
    const typedResult: GovernanceWorkspaceAdapterResult = result;

    expect(typedResult).not.toHaveProperty('projects');
    expect(typedResult).not.toHaveProperty('dependencies');
    expect(typedResult.metadata).toEqual({
      sourceSystem: 'nx',
    });
    expect(typedResult.nodes).toEqual([
      {
        id: 'booking-ui',
        name: 'booking-ui',
        kind: 'project',
        sourceSystem: 'nx',
        root: 'libs/booking/ui',
        path: 'libs/booking/ui',
        tags: ['scope:booking', 'layer:ui'],
        classification: {
          layer: 'ui',
          scope: 'booking',
          tags: ['scope:booking', 'layer:ui'],
        },
        metadata: {
          nx: {
            projectType: 'library',
            root: 'libs/booking/ui',
            sourceRoot: 'libs/booking/ui/src',
            tags: ['scope:booking', 'layer:ui', 'type:ui'],
            targets: ['build', 'test'],
            implicitDependencies: ['shared'],
            projectMetadata: {
              documentation: true,
            },
          },
        },
        ownership: {
          contacts: ['@booking-team'],
          source: 'codeowners',
        },
      },
    ]);
    expect(typedResult.relations).toEqual([]);
    expect(typedResult.capabilities).toEqual(
      expect.arrayContaining([
        {
          id: 'capability:nx',
          data: {
            workspaceRoot: '/workspace',
            projects: [
              {
                name: 'booking-ui',
                root: 'libs/booking/ui',
                type: 'library',
                tags: ['scope:booking', 'layer:ui', 'type:ui'],
                targets: ['build', 'test'],
              },
            ],
          },
        },
        {
          id: 'nx.project-graph',
          source: 'governance-adapter-nx',
          data: {
            workspaceRoot: '/workspace',
            projectCount: 1,
            projects: [
              {
                id: 'booking-ui',
                name: 'booking-ui',
                root: 'libs/booking/ui',
                type: 'library',
              },
            ],
          },
          metadata: {
            sourceSystem: 'nx',
          },
        },
      ])
    );
    expect(
      typedResult.capabilities?.map((capability) => capability.id)
    ).toEqual([
      'capability:nx',
      'capability:ownership',
      'nx.dependency-graph',
      'nx.inferred-targets',
      'nx.ownership-evidence',
      'nx.project-graph',
      'nx.project-metadata',
      'nx.project-tags',
      'nx.targets',
    ]);
    expect(
      typedResult.capabilities?.find(
        (capability) => capability.id === 'capability:ownership'
      )
    ).toEqual({
      id: 'capability:ownership',
      source: 'governance-adapter-nx',
      data: {
        source: 'codeowners',
      },
      metadata: {
        sourceSystem: 'nx',
      },
    });
  });

  it('splits canonical governance tags from raw Nx tags during snapshot normalization', () => {
    const snapshot = createNxWorkspaceSnapshotFromProjectGraph(
      {
        nodes: {
          booking: {
            type: 'lib',
            name: 'booking',
            data: {
              root: 'libs/booking',
              sourceRoot: 'libs/booking/src',
              projectType: 'library',
              tags: ['domain:booking', 'npm:private', 'type: api'],
              targets: {
                test: {},
              },
            },
          },
        },
        dependencies: {
          booking: [],
        },
      } as unknown as Awaited<
        ReturnType<typeof nxDevkit.createProjectGraphAsync>
      >,
      testRoot
    );

    expect(snapshot.projects).toEqual([
      {
        name: 'booking',
        root: 'libs/booking',
        sourceRoot: 'libs/booking/src',
        type: 'library',
        tags: ['domain:booking', 'type: api'],
        nxTags: ['domain:booking', 'npm:private', 'type: api'],
        targets: ['test'],
        implicitDependencies: [],
        metadata: {},
      },
    ]);
  });

  it('excludes the default workspace root task container from snapshot projects, relations, and capabilities', () => {
    const snapshot = createNxWorkspaceSnapshotFromProjectGraph(
      {
        nodes: {
          source: {
            type: 'lib',
            name: 'source',
            data: {
              root: '.',
              projectType: 'unknown',
              targets: {
                'repo-health': {},
                'workspace-graph': {},
              },
              metadata: {
                js: {
                  isInPackageManagerWorkspaces: true,
                  packageName: '@nx-workspace/source',
                  packageVersion: '0.0.0',
                },
                targetGroups: {},
              },
            },
          },
          orders: {
            type: 'lib',
            name: 'orders',
            data: {
              root: 'libs/orders',
              sourceRoot: 'libs/orders/src',
              projectType: 'library',
              tags: ['domain:orders', 'layer:feature'],
              targets: {
                build: {},
                test: {},
              },
              metadata: {
                documentation: true,
              },
            },
          },
          shared: {
            type: 'lib',
            name: 'shared',
            data: {
              root: 'libs/shared',
              sourceRoot: 'libs/shared/src',
              projectType: 'library',
              tags: ['domain:shared', 'layer:util'],
              targets: {
                lint: {},
              },
              metadata: {
                ownership: {
                  team: '@org/shared',
                },
              },
            },
          },
        },
        dependencies: {
          source: [{ target: 'orders', type: 'implicit' }],
          orders: [{ target: 'shared', type: 'static' }],
          shared: [{ target: 'source', type: 'dynamic' }],
        },
      } as unknown as Awaited<
        ReturnType<typeof nxDevkit.createProjectGraphAsync>
      >,
      testRoot
    );

    expect(snapshot.projects.map((project) => project.name)).toEqual([
      'orders',
      'shared',
    ]);
    expect(snapshot.dependencies).toEqual([
      {
        source: 'orders',
        target: 'shared',
        type: 'static',
      },
    ]);
    expect(Object.keys(snapshot.codeownersByProject)).toEqual([
      'orders',
      'shared',
    ]);

    const result = createNxWorkspaceAdapterResult(snapshot);
    const capabilityIds = [
      'capability:nx',
      'nx.project-graph',
      'nx.project-metadata',
      'nx.project-tags',
      'nx.targets',
    ];

    expect(result.nodes?.map((node) => node.id)).toEqual(['orders', 'shared']);
    expect(result.relations?.map((relation) => relation.sourceNodeId)).toEqual([
      'orders',
    ]);
    for (const capabilityId of capabilityIds) {
      const projects = (
        result.capabilities?.find(
          (capability) => capability.id === capabilityId
        )?.data as
          | {
              projects?: Array<{ id?: string; name?: string }>;
            }
          | undefined
      )?.projects;
      expect(
        projects?.some(
          (project) => project.id === 'source' || project.name === 'source'
        ) ?? false
      ).toBe(false);
    }
  });

  it('keeps an explicitly governed root project when governance tags or metadata are present', () => {
    expect(
      isDefaultWorkspaceRootTaskContainerProject({
        name: 'workspace',
        root: '.',
        type: 'unknown',
        tags: ['domain:workspace', 'layer:tooling'],
        targets: ['repo-health'],
        metadata: {
          js: {
            isInPackageManagerWorkspaces: true,
            packageName: '@nx-workspace/source',
          },
        },
      })
    ).toBe(false);

    expect(
      isDefaultWorkspaceRootTaskContainerProject({
        name: 'workspace',
        root: '.',
        type: 'unknown',
        targets: ['repo-health'],
        metadata: {
          js: {
            isInPackageManagerWorkspaces: true,
            packageName: '@nx-workspace/source',
          },
          ownership: {
            team: '@org/platform',
          },
          documentation: false,
        },
      })
    ).toBe(false);
  });

  it('discovers governance profile files without requiring host composition', () => {
    mkdirSync(join(testRoot, 'tools/governance/profiles'), {
      recursive: true,
    });
    writeFileSync(
      join(testRoot, 'tools/governance/profiles/z-profile.json'),
      '{}'
    );
    writeFileSync(
      join(testRoot, 'tools/governance/profiles/frontend-layered.json'),
      '{}'
    );
    writeFileSync(
      join(testRoot, 'tools/governance/profiles/readme.txt'),
      'not a profile'
    );

    expect(discoverGovernanceProfileFiles(testRoot)).toEqual([
      'tools/governance/profiles/frontend-layered.json',
      'tools/governance/profiles/z-profile.json',
    ]);
  });

  it('uses node and relation terminology in adapter diagnostics', async () => {
    jest.spyOn(nxDevkit, 'createProjectGraphAsync').mockResolvedValue({
      nodes: {
        app: {
          type: 'app',
          name: 'app',
          data: {
            root: 'apps/app',
            projectType: 'application',
            tags: [],
            targets: {},
          },
        },
      },
      dependencies: {
        missing: [{ target: 'app', type: 'static' }],
        app: [{ target: 'missing-target', type: 'dynamic' }, 'invalid-edge'],
      },
    } as unknown as Awaited<ReturnType<typeof nxDevkit.createProjectGraphAsync>>);

    const snapshot = await readNxWorkspaceSnapshot();

    expect(snapshot.diagnostics).toEqual([
      expect.objectContaining({
        code: 'NX_ADAPTER_RELATION_SOURCE_NOT_FOUND',
        message:
          'Skipped Nx relation edges from unknown source node "missing".',
        details: {
          sourceNodeId: 'missing',
        },
      }),
      expect.objectContaining({
        code: 'NX_ADAPTER_RELATION_TARGET_NOT_FOUND',
        message:
          'Skipped Nx relation from source node "app" to unknown target node "missing-target".',
        details: {
          sourceNodeId: 'app',
          targetNodeId: 'missing-target',
          dependencyType: 'dynamic',
        },
      }),
      expect.objectContaining({
        code: 'NX_ADAPTER_RELATION_EDGE_INVALID',
        message: 'Skipped malformed Nx relation edge from source node "app".',
        details: {
          sourceNodeId: 'app',
        },
      }),
    ]);
  });
});
