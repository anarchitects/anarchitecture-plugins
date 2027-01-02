import { readJson, Tree } from '@nx/devkit';

import addExtensionGenerator from './generator.js';

let createTreeWithEmptyWorkspace:
  | typeof import('nx/src/devkit-testing-exports')['createTreeWithEmptyWorkspace']
  | undefined;

describe('addExtensionGenerator', () => {
  let tree: Tree;

  beforeEach(() => {
    if (!createTreeWithEmptyWorkspace) {
      throw new Error('createTreeWithEmptyWorkspace was not loaded.');
    }

    tree = createTreeWithEmptyWorkspace();
  });

  it('creates native plugin options in a minimal nx.json', async () => {
    tree.write('nx.json', '{}\n');

    await addExtensionGenerator(tree, {
      package: '@anarchitects/governance-extension-angular',
      skipFormat: true,
    });

    expect(readJson(tree, 'nx.json')).toEqual({
      plugins: [
        {
          plugin: '@anarchitects/nx-governance',
          options: {
            extensions: [
              {
                package: '@anarchitects/governance-extension-angular',
                optional: true,
              },
            ],
          },
        },
      ],
    });
  });

  it('appends extensions while preserving existing entries', async () => {
    tree.write(
      'nx.json',
      `${JSON.stringify(
        {
          governance: {
            extensions: [
              {
                package: '@anarchitects/governance-extension-typescript',
                optional: false,
              },
            ],
          },
        },
        null,
        2
      )}\n`
    );

    await addExtensionGenerator(tree, {
      package: '@anarchitects/governance-extension-angular',
      optional: true,
      skipFormat: true,
    });

    expect(
      readJson(tree, 'nx.json').plugins[0].options.extensions.map(
        (entry: { package: string }) => entry.package
      )
    ).toEqual([
      '@anarchitects/governance-extension-typescript',
      '@anarchitects/governance-extension-angular',
    ]);
  });

  it('does not duplicate an existing package entry', async () => {
    tree.write(
      'nx.json',
      `${JSON.stringify(
        {
          governance: {
            extensions: [
              {
                package: '@anarchitects/governance-extension-angular',
                optional: false,
              },
            ],
          },
        },
        null,
        2
      )}\n`
    );

    await addExtensionGenerator(tree, {
      package: '@anarchitects/governance-extension-angular',
      skipFormat: true,
    });

    expect(readJson(tree, 'nx.json').plugins[0].options.extensions).toEqual([
      {
        package: '@anarchitects/governance-extension-angular',
        optional: false,
      },
    ]);
  });

  it('updates the optional flag only when explicitly passed', async () => {
    tree.write(
      'nx.json',
      `${JSON.stringify(
        {
          governance: {
            extensions: [
              {
                package: '@anarchitects/governance-extension-angular',
                optional: true,
              },
            ],
          },
        },
        null,
        2
      )}\n`
    );

    await addExtensionGenerator(tree, {
      package: '@anarchitects/governance-extension-angular',
      optional: false,
      skipFormat: true,
    });

    expect(readJson(tree, 'nx.json').plugins[0].options.extensions).toEqual([
      {
        package: '@anarchitects/governance-extension-angular',
        optional: false,
      },
    ]);
  });

  it('rejects an empty package name', async () => {
    await expect(
      addExtensionGenerator(tree, {
        package: '   ',
        skipFormat: true,
      })
    ).rejects.toThrow(
      'Governance extension package must be a non-empty string.'
    );
  });

  it('refuses to merge competing extension lists without modifying the tree', async () => {
    const original = JSON.stringify({
      plugins: [
        { plugin: '@anarchitects/nx-governance', options: { extensions: [] } },
      ],
      governance: { extensions: [{ package: 'existing' }] },
    });
    tree.write('nx.json', original);
    await expect(
      addExtensionGenerator(tree, { package: 'new', skipFormat: true })
    ).rejects.toThrow('Conflicting');
    expect(tree.read('nx.json', 'utf8')).toEqual(original);
  });

  it('preserves filters, native rules and registration options on repeated updates', async () => {
    const original = {
      plugins: [
        '@nx/owners',
        {
          plugin: '@anarchitects/nx-governance/plugin',
          include: ['tools/**'],
          options: {
            profileGlob: 'tools/governance/profiles/test*.json',
            extensions: [
              {
                package: 'test',
                optional: false,
                options: { custom: { enabled: true } },
              },
            ],
          },
        },
      ],
      conformance: { rules: [{ rule: '@nx/owners/ensure-owners' }] },
      owners: { format: 'github' },
      targetDefaults: { build: { dependsOn: ['^build'] } },
    };
    tree.write('nx.json', JSON.stringify(original));
    for (let i = 0; i < 2; i++)
      await addExtensionGenerator(tree, { package: 'test', skipFormat: true });
    expect(readJson(tree, 'nx.json')).toEqual(original);
  });
});

beforeAll(async () => {
  ({ createTreeWithEmptyWorkspace } = await import(
    'nx/src/devkit-testing-exports'
  ));
});
