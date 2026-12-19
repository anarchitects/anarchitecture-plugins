// SPDX-License-Identifier: MIT
import { readJson, writeJson, type ProjectGraph, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { configureTarget } from './generator';
import { checkTarget } from '../../utils/ownership/check-target';

describe('check-ownership-configuration', () => {
  let tree: Tree;
  const root = 'apps/api';
  const file = root + '/project.json';
  const name = 'check-ownership';
  const setup = (targets = {}, targetName = name) =>
    configureTarget(tree, { project: 'api', targetName }, {
      nodes: { api: { type: 'app', name: 'api', data: { root, targets } } },
      dependencies: {},
    } satisfies ProjectGraph);

  beforeEach(() => {
    tree = createTreeWithEmptyWorkspace();
    writeJson(tree, file, {
      name: 'api',
      tags: ['existing'],
      targets: { build: { command: 'user' } },
    });
  });

  it('only adds the requested target and preserves later edits on repeat', () => {
    const before = readJson(tree, file);
    setup({}, 'inspect');
    expect(readJson(tree, file)).toEqual({
      ...before,
      targets: { ...before.targets, inspect: checkTarget },
    });
    const content = tree.read(file, 'utf8');
    setup({ inspect: checkTarget }, 'inspect');
    expect(tree.read(file, 'utf8')).toBe(content);
  });

  it.each([
    { cache: true },
    { continuous: true },
    { dependsOn: ['build'] },
    { outputs: ['{projectRoot}/dist'] },
    { options: { taskGraph: 'persisted.json' } },
    { configurations: { ci: { taskGraph: 'secret' } } },
  ])('refuses inherited behavior %j before writing', (defaults) => {
    writeJson(tree, 'nx.json', { targetDefaults: { 'check-*': defaults } });
    const before = tree.listChanges();
    expect(() => setup()).toThrow('--targetName');
    expect(tree.listChanges()).toEqual(before);
  });

  it('honors executor defaults and skips defaults for another plugin', () => {
    writeJson(tree, 'nx.json', {
      targetDefaults: { [checkTarget.executor]: { dependsOn: ['compile'] } },
    });
    expect(() => setup()).toThrow('--targetName');
    writeJson(tree, 'nx.json', {
      targetDefaults: {
        [name]: [{ filter: { plugin: 'other' }, cache: true }],
      },
    });
    setup();
    expect(readJson(tree, file).targets[name]).toEqual(checkTarget);
  });

  it('protects inferred, explicit, ambiguous and package script owners', () => {
    const before = tree.read(file, 'utf8');
    expect(() => setup({ [name]: { executor: 'other:check' } })).toThrow(
      '--targetName'
    );
    expect(() => setup({}, 'build')).toThrow('--targetName');
    writeJson(tree, root + '/package.json', {
      name: 'api',
      scripts: { [name]: 'user' },
    });
    expect(() => setup()).toThrow('--targetName');
    writeJson(tree, root + '/package.json', {
      name: 'api',
      nx: { targets: { other: { command: 'user' } } },
    });
    expect(() => setup()).toThrow('--targetName');
    expect(tree.read(file, 'utf8')).toBe(before);
  });

  it('requires an existing host and a safe target name', () => {
    expect(() => setup({}, 'bad:name')).toThrow('--targetName');
    expect(() => setup({}, '__proto__')).toThrow('--targetName');
    tree.delete(file);
    expect(() => setup()).toThrow('--project');
  });
});
