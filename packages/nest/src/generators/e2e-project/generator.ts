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
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { intersects, validRange } from 'semver';
import { treePath } from '../../generation-adapter/tree-snapshot';
import {
  nestLifecycleTargets,
  scopedNestOptions,
} from '../../utils/plugin-registration';
import { ciFile, readCiInputs } from '../../utils/http-ci';
import { httpConfigs, runnerRanges, type Runner } from '../../utils/http-e2e';

interface Options {
  project: string;
  e2eDirectory?: string;
  e2eTestRunner?: Runner;
  e2eCi?: boolean;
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

function checkTargetDefaults(
  tree: Tree,
  name: string,
  directory: string,
  ci: boolean
) {
  const nx = readNxJson(tree);
  for (const [pattern, value] of Object.entries(nx?.targetDefaults ?? {})) {
    const split =
      ci &&
      (pattern === executor ||
        ['e2e-ci', 'e2e-ci--test/app.e2e-spec.ts'].some((target) =>
          minimatch(target, pattern, { nonegate: true })
        ));
    if (
      !split &&
      pattern !== executor &&
      !minimatch('e2e', pattern, { nonegate: true })
    )
      continue;
    for (const defaults of Array.isArray(value) ? value : [value]) {
      const filter = defaults.filter;
      if (
        (filter?.plugin &&
          (!split ||
            !['@anarchitects/nest', '@anarchitects/nest/plugin'].includes(
              filter.plugin
            ))) ||
        (filter?.executor && filter.executor !== executor) ||
        (filter?.projects?.length &&
          filter.projects.every(
            (p) => /^[\w@.-]+$/.test(p) && p !== name && p !== directory
          ))
      )
        continue;
      if (
        defaults.dependsOn?.length ||
        (split && (defaults.inputs || defaults.cache === false)) ||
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
  checkTargetDefaults(tree, name, directory, !!options.e2eCi);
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
    sourceRoot: directory + '/test',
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
  const file = directory + '/project.json';
  const { typed, legacy } = httpConfigs[runner];
  const settings = directory + '/' + typed;
  const previous = directory + '/' + legacy;
  const marker = directory + '/' + ciFile;
  function enableCi() {
    if (!options.e2eCi) return;
    const plugins = readNxJson(tree)?.plugins ?? [];
    if (
      ![marker, directory + '/test/app.e2e-spec.ts'].every(
        (file) => [...scopedNestOptions(plugins, file)].length
      )
    )
      throw new Error(
        `Include ${marker} and sibling specs in the Nest plugin scope for --e2eCi.`
      );
    if (tree.exists(marker)) {
      readCiInputs(readJson(tree, marker));
      return;
    }
    writeJson(tree, marker, { cache: true, env: [] });
  }
  if (
    tree.exists(directory) ||
    lstatSync(join(tree.root, directory), { throwIfNoEntry: false })
  ) {
    if (tree.isFile(file) && tree.isFile(settings) !== tree.isFile(previous)) {
      // The sample may have been renamed or replaced. Never regenerate it.
      const expected = tree.isFile(settings)
        ? config
        : { ...config, sourceRoot: directory + '/src' };
      if (isDeepStrictEqual(readJson(tree, file), expected)) {
        if (options.e2eCi && tree.isFile(previous))
          throw new Error(
            'Migrate the legacy HTTP suite before enabling --e2eCi.'
          );
        return enableCi();
      }
    }
    throw conflict();
  }
  enableCi();
  writeJson(tree, file, config);
  const vitest = runner === 'vitest';
  const app = posix.relative(directory, root);
  // The runner and its types may be installed under the app instead of hoisted.
  const modules = [app, posix.relative(directory, '.')].map(
    (path) => path + '/node_modules'
  );
  writeJson(tree, directory + '/tsconfig.json', {
    compilerOptions: {
      target: 'ES2023',
      module: 'preserve',
      isolatedModules: true,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: ['node', vitest ? 'vitest/globals' : 'jest'],
      typeRoots: modules.flatMap((path) =>
        vitest ? [path + '/@types', path] : [path + '/@types']
      ),
    },
    include: ['test/**/*.ts'],
  });
  tree.write(
    settings,
    vitest
      ? `export default {
  test: {
    globals: true,
    environment: 'node',
    include: [process.env.NEST_E2E_SPEC ?? 'test/**/*.e2e-spec.ts'],
    pool: 'threads',
  },
};
`
      : `const { resolve } = require('node:path');
const transform = require.resolve('ts-jest', { paths: [resolve(__dirname, ${JSON.stringify(
          app
        )})] });

module.exports = {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  transform: { '^.+\\\\.ts$': [transform, { tsconfig: '<rootDir>/tsconfig.json' }] },
};
`
  );
  tree.write(
    directory + '/test/support/http.ts',
    `export function appUrl(path: string): URL {
  const origin = process.env.NEST_E2E_URL;
  if (!origin) throw new Error('Run the HTTP E2E project through Nx.');
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('Expected an application path.');
  return url;
}
`
  );
  tree.write(
    directory + '/test/app.e2e-spec.ts',
    `import { appUrl } from './support/http';

test('GET /', async () => {
  const response = await fetch(appUrl('/'));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe('Hello World!');
});
`
  );
}
