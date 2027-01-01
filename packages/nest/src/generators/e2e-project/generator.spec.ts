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
    expect(config.sourceRoot).toBe('apps/api-e2e/test');
    const sample = 'apps/api-e2e/test/app.e2e-spec.ts';
    expect(tree.read(sample, 'utf8')).toContain("appUrl('/')");
    expect(tree.isFile('apps/api-e2e/vitest.e2e.config.ts')).toBe(true);
    tree.write(sample, 'custom');
    await generate(tree, { project });
    expect(tree.read(sample, 'utf8')).toBe('custom');
    tree.rename(sample, 'apps/api-e2e/test/custom.e2e-spec.ts');
    await generate(tree, { project });
    expect(tree.exists(sample)).toBe(false);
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
    expect(tree.isFile('checks/app tests/test/app.e2e-spec.ts')).toBe(true);
    expect(tree.isFile('checks/app tests/jest.e2e.config.cjs')).toBe(true);
    expect(
      readJson(tree, 'checks/app tests/tsconfig.json').compilerOptions.types
    ).toEqual(['node', 'jest']);
    await expect(
      generate(tree, { project, e2eDirectory: 'checks/app tests' })
    ).rejects.toThrow(/Cannot add/);
  });

  it('refuses ambiguous legacy and typed configurations', async () => {
    await generate(tree, { project });
    tree.write('apps/api-e2e/suite.config.mjs', 'export default {};');
    await expect(generate(tree, { project })).rejects.toThrow(/Cannot add/);
  });

  it('only enables split tasks on request and keeps consumer inputs and test edits', async () => {
    const marker = 'apps/api-e2e/nest-e2e-ci.json';
    await generate(tree, { project });
    expect(tree.exists(marker)).toBe(false);
    tree.write('apps/api-e2e/test/app.e2e-spec.ts', 'custom');
    await generate(tree, { project, e2eCi: true });
    expect(readJson(tree, marker)).toEqual({ cache: true, env: [] });
    writeJson(tree, marker, { cache: true, env: ['NEST_E2E_INPUT_MODE'] });
    const before = tree.listChanges();
    await generate(tree, { project, e2eCi: true });
    await generate(tree, { project });
    expect(tree.listChanges()).toEqual(before);
  });

  it('requires a covered CI marker and rejects conflicting defaults before writing', async () => {
    for (const nx of [
      { plugins: [{ ...registration, include: ['apps/api/**'] }] },
      {
        plugins: [registration],
        targetDefaults: { 'e2e-ci': { dependsOn: ['serve'] } },
      },
    ]) {
      writeJson(tree, 'nx.json', nx);
      await expect(generate(tree, { project, e2eCi: true })).rejects.toThrow(
        /scope|targetDefaults/
      );
      expect(tree.exists('apps/api-e2e')).toBe(false);
    }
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
