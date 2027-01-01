// SPDX-License-Identifier: MIT
import {
  getProjects,
  readJson,
  readNxJson,
  writeJson,
  type Tree,
} from '@nx/devkit';
import { minimatch } from 'minimatch';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { intersects, validRange } from 'semver';
import { treePath } from '../../generation-adapter/tree-snapshot';
import { nestLifecycleTargets } from '../../utils/plugin-registration';
import { runnerRanges, type Runner } from '../../utils/http-e2e';

interface Options {
  project: string;
  e2eDirectory?: string;
  e2eTestRunner?: Runner;
}

export default async function e2eProjectGenerator(
  tree: Tree,
  options: Options
) {
  const app = getProjects(tree).get(options.project);
  if (!app || app.projectType === 'library')
    throw new Error('Choose an existing Nest application with --project.');
  configureE2eProject(tree, options, app.root);
}

function checkPath(tree: Tree, path: string) {
  let parent = '';
  for (const part of path.split('/')) {
    if (
      !/^[\w@-][\w@ .-]*$/.test(part) ||
      /[. ]$/.test(part) ||
      /^(node_modules|con|aux|prn|nul|com\d|lpt\d)(\.|$)/i.test(part) ||
      tree
        .children(parent)
        .some(
          (child) =>
            child !== part && child.toLowerCase() === part.toLowerCase()
        )
    )
      throw new Error(`Unsafe or conflicting E2E path: ${path}`);
    parent = parent ? parent + '/' + part : part;
    const stat = lstatSync(join(tree.root, parent), { throwIfNoEntry: false });
    if (tree.isFile(parent) || (stat && !stat.isDirectory()))
      throw new Error(`Expected a directory without symlinks at ${parent}.`);
  }
}

const executor = '@anarchitects/nest:e2e';

function resolveApplication(
  tree: Tree,
  root: string,
  { project, e2eTestRunner }: Options
) {
  if (
    !root ||
    root === '.' ||
    !tree.isFile(root + '/nest-cli.json') ||
    !tree.isFile(root + '/package.json')
  )
    throw new Error(
      'Select an independent Nest application with a local package.json and nest-cli.json.'
    );
  const cli = readJson(tree, root + '/nest-cli.json');
  if (
    cli.type === 'library' ||
    cli.monorepo ||
    Object.keys(cli.projects ?? {}).length
  )
    throw new Error(
      'Select an independent Nest application, outside a native Nest monorepo.'
    );
  const manifest = readJson(tree, root + '/package.json');
  const runner =
    e2eTestRunner ?? (manifest.type === 'module' ? 'vitest' : 'jest');
  if (runner !== 'vitest' && runner !== 'jest')
    throw new Error('Choose --e2eTestRunner=vitest or jest.');
  const workspace = readJson(tree, 'package.json');
  const range =
    manifest.devDependencies?.[runner] ??
    manifest.dependencies?.[runner] ??
    workspace.devDependencies?.[runner] ??
    workspace.dependencies?.[runner];
  if (
    typeof range !== 'string' ||
    !validRange(range) ||
    !intersects(range, runnerRanges[runner])
  )
    throw new Error(
      `Declare ${runner} ${runnerRanges[runner]} in the app or workspace before generating E2E tests.`
    );

  const nx = readNxJson(tree);
  const lifecycle = nestLifecycleTargets(nx?.plugins ?? [], root);
  const build = [...lifecycle].find(([, command]) => command === 'build')?.[0];
  if (!build || lifecycle.size !== 2)
    throw new Error(
      `Expected one Nest build and start registration covering ${root}.`
    );
  const local = tree.isFile(root + '/project.json')
    ? readJson(tree, root + '/project.json')
    : {};
  for (const target of lifecycle.keys()) {
    for (const owner of [local, manifest.nx]) {
      const explicit = owner?.targets?.[target];
      if (
        typeof explicit === 'string' ||
        explicit?.command ||
        explicit?.executor ||
        explicit?.options?.command ||
        explicit?.options?.commands
      )
        throw new Error(
          `Expected Nest inference to own ${project}:${target}. Choose a distinct lifecycle name.`
        );
    }
  }
  return { build, runner };
}

function checkTargetDefaults(tree: Tree, name: string, directory: string) {
  const nx = readNxJson(tree);
  for (const [pattern, value] of Object.entries(nx?.targetDefaults ?? {})) {
    if (pattern !== executor && !minimatch('e2e', pattern, { nonegate: true }))
      continue;
    for (const defaults of Array.isArray(value) ? value : [value]) {
      const filter = defaults.filter;
      if (
        filter?.plugin ||
        (filter?.executor && filter.executor !== executor) ||
        (filter?.projects?.length &&
          filter.projects.every(
            (p) => /^[\w@.-]+$/.test(p) && p !== name && p !== directory
          ))
      )
        continue;
      if (
        defaults.dependsOn?.length ||
        defaults.continuous ||
        defaults.outputs?.length ||
        defaults.command ||
        defaults.options ||
        defaults.configurations ||
        defaults.syncGenerators?.length ||
        (defaults.executor && defaults.executor !== executor)
      )
        throw new Error(
          `Resolve conflicting targetDefaults for ${pattern} before generating HTTP tests.`
        );
    }
  }
}

export function configureE2eProject(
  tree: Tree,
  options: Options,
  root: string
) {
  const { project, e2eDirectory } = options;
  const { build, runner } = resolveApplication(tree, root, options);
  const name = project + '-e2e';
  const directory = treePath(e2eDirectory ?? root + '-e2e').replace(/\/$/, '');
  checkTargetDefaults(tree, name, directory);
  checkPath(tree, directory);
  const dest = directory.toLowerCase();
  const conflict = () =>
    new Error(
      `Cannot add ${name} at ${directory}. Choose an unused sibling name and directory.`
    );
  for (const [other, app] of [
    ...getProjects(tree),
    [project, { root }] as const,
  ]) {
    const path = app.root.toLowerCase();
    if (other === name && app.root === directory) continue;
    if (
      other.toLowerCase() === name.toLowerCase() ||
      path === dest ||
      path.startsWith(dest + '/') ||
      dest.startsWith(path + '/')
    )
      throw conflict();
  }

  const config = {
    name,
    projectType: 'application',
    sourceRoot: directory + '/src',
    implicitDependencies: [project],
    targets: {
      e2e: {
        executor,
        cache: false,
        dependsOn: [{ projects: [project], target: build }],
        options: { project, runner },
      },
    },
  };
  const vitest = runner === 'vitest';
  const extension = vitest ? 'mjs' : 'cjs';
  const file = directory + '/project.json';
  const settings = directory + '/suite.config.' + extension;
  const suite = directory + '/src/app.http.' + extension;
  if (
    tree.exists(directory) ||
    lstatSync(join(tree.root, directory), { throwIfNoEntry: false })
  ) {
    if (
      tree.isFile(file) &&
      isDeepStrictEqual(readJson(tree, file), config) &&
      tree.isFile(settings) &&
      tree.isFile(suite)
    )
      return;
    throw conflict();
  }
  writeJson(tree, file, config);
  // Distinct names keep workspace unit-test plugins and native globs out of this suite.
  tree.write(
    settings,
    vitest
      ? `export default {
  test: { globals: true, environment: 'node', include: ['src/**/*.http.mjs'], pool: 'threads' },
};
`
      : `module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.http.cjs'],
  transform: {},
};
`
  );
  tree.write(
    suite,
    `test('GET /', async () => {
  const response = await fetch(process.env.NEST_E2E_URL + '/');
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('Hello World!');
});
`
  );
}
