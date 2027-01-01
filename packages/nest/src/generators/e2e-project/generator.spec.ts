// SPDX-License-Identifier: MIT
import { readJson, writeJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import generate from './generator';

describe('Nest HTTP E2E projects', () => {
  let tree: Tree;
  const project = 'api';
  const registration = {
    plugin: '@anarchitects/nest/plugin',
    options: { buildTargetName: 'compile', startTargetName: 'serve' },
  };
  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    writeJson(tree, 'nx.json', { plugins: [registration] });
    writeJson(tree, 'apps/api/project.json', {
      name: project,
      projectType: 'application',
    });
    writeJson(tree, 'apps/api/nest-cli.json', {});
    writeJson(tree, 'apps/api/package.json', {
      type: 'module',
      devDependencies: { vitest: '^4.1.2' },
    });
  });

  it('schedules the configured compiler once and preserves edited tests', async () => {
    await generate(tree, { project });
    const config = readJson(tree, 'apps/api-e2e/project.json');
    expect(config.implicitDependencies).toEqual([project]);
    expect(Object.keys(config.targets)).toEqual(['e2e']);
    expect(config.targets.e2e).toEqual({
      executor: '@anarchitects/nest:e2e',
      cache: false,
      dependsOn: [{ projects: [project], target: 'compile' }],
      options: { project, runner: 'vitest' },
    });
    tree.write('apps/api-e2e/src/app.http.mjs', 'custom');
    await generate(tree, { project });
    expect(tree.read('apps/api-e2e/src/app.http.mjs', 'utf8')).toBe('custom');
    await expect(
      generate(tree, { project, e2eDirectory: 'other' })
    ).rejects.toThrow(/Cannot add/);
  });

  it('can select a declared alternate runner independently of unit tests', async () => {
    writeJson(tree, 'package.json', { devDependencies: { jest: '^30.0.0' } });
    await generate(tree, {
      project,
      e2eTestRunner: 'jest',
      e2eDirectory: 'checks/app tests',
    });
    expect(tree.isFile('checks/app tests/src/app.http.cjs')).toBe(true);
    await expect(
      generate(tree, { project, e2eDirectory: 'checks/app tests' })
    ).rejects.toThrow(/Cannot add/);
  });

  it.each([
    '../outside',
    'C:\\outside',
    'apps',
    'APPS/api-e2e',
    'apps/api/tests',
    'apps/api',
    'node_modules/e2e',
    'checks/aux',
    'checks/occupied',
  ])('rejects %s without changes', async (e2eDirectory) => {
    tree.write('checks/occupied/file', 'keep');
    const before = tree.listChanges();
    await expect(generate(tree, { project, e2eDirectory })).rejects.toThrow();
    expect(tree.listChanges()).toEqual(before);
  });

  it('refuses scope gaps, lifecycle changes and conflicting target defaults', async () => {
    writeJson(tree, 'nx.json', {
      plugins: [{ ...registration, exclude: ['apps/**'] }],
    });
    await expect(generate(tree, { project })).rejects.toThrow(/registration/);
    writeJson(tree, 'nx.json', {
      plugins: [registration],
      targetDefaults: { e2e: { dependsOn: ['serve'] } },
    });
    await expect(generate(tree, { project })).rejects.toThrow(/targetDefaults/);
    writeJson(tree, 'nx.json', { plugins: [registration] });
    await generate(tree, { project });
    writeJson(tree, 'nx.json', { plugins: [registration.plugin] });
    await expect(generate(tree, { project })).rejects.toThrow(/Cannot add/);
  });
});
