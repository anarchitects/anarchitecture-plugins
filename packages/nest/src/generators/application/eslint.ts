// SPDX-License-Identifier: MIT
import {
  ensurePackage,
  globAsync,
  readJson,
  readNxJson,
  updateJson,
  type Tree,
} from '@nx/devkit';
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { satisfies, subset } from 'semver';
import { installedNestPackageResolver } from '../../utils/installed-nest-package';
import {
  matchesScope,
  nestLifecycleTargets,
} from '../../utils/plugin-registration';
import type { ApplicationGeneratorSchema } from './schema';

const flatConfig = /^eslint\.config\.(js|mjs|cjs)$/;
const lintPolicy = /^(?:eslint\.config\.|\.eslintrc(?:\.|$)|\.eslintignore$)/;

function ancestorConfig(tree: Tree, root: string) {
  let nearest: string | undefined;
  for (let dir = posix.dirname(root); ; dir = posix.dirname(dir)) {
    const files = tree
      .children(dir === '.' ? '' : dir)
      .filter((name) => lintPolicy.test(name));
    if (
      files.length > 1 ||
      files.some((name) => !flatConfig.test(name)) ||
      (tree.exists(posix.join(dir, 'package.json')) &&
        readJson(tree, posix.join(dir, 'package.json')).eslintConfig)
    ) {
      throw new Error(
        'ESLint selection requires an unambiguous JS, MJS or CJS flat config. Check the lint policy at ' +
          dir
      );
    }
    if (files.length) nearest ??= posix.join(dir, files[0]);
    if (dir === '.') return nearest;
  }
}

function registrations(tree: Tree) {
  return (readNxJson(tree)?.plugins ?? [])
    .map((entry) => (typeof entry === 'string' ? { plugin: entry } : entry))
    .filter((entry) => entry.plugin === '@nx/eslint/plugin');
}

/** Match the same project files considered by upstream inference. */
export function applicationLintTarget(tree: Tree, root: string) {
  const entries = registrations(tree).filter((entry) =>
    ['project.json', 'package.json'].some(
      (file) =>
        matchesScope(root + '/' + file, entry.include, true) &&
        !matchesScope(root + '/' + file, entry.exclude, false)
    )
  );
  if (entries.length !== 1)
    throw new Error(
      'Expected one applicable @nx/eslint/plugin registration at ' +
        root +
        '. Check include and exclude scopes.'
    );
  const options = entries[0].options as
    | { targetName?: string; extensions?: string[] }
    | undefined;
  const name = options?.targetName ?? 'lint';
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    (Array.isArray(options?.extensions) &&
      !options.extensions.some((ext) => ext === 'ts' || ext === '.ts'))
  ) {
    throw new Error(
      'The Nx ESLint target must have a name and cover TypeScript at ' + root
    );
  }
  const defaults = readNxJson(tree)?.targetDefaults?.[name];
  const competingDefault = (
    Array.isArray(defaults) ? defaults : [defaults]
  ).some(
    (entry) =>
      entry?.executor ||
      entry?.command ||
      entry?.options?.command ||
      entry?.options?.commands
  );
  const manifest = posix.join(root, 'package.json');
  if (
    nestLifecycleTargets(readNxJson(tree)?.plugins ?? [], root).has(name) ||
    (tree.exists(manifest) && readJson(tree, manifest).scripts?.[name]) ||
    competingDefault
  ) {
    throw new Error(
      'The selected Nx ESLint target "' +
        name +
        '" has a competing owner at ' +
        root
    );
  }
  return name;
}

export async function planApplicationEslint(
  tree: Tree,
  root: string,
  options: ApplicationGeneratorSchema
) {
  if (
    !tree.exists('package.json') ||
    !tree.exists('nx.json') ||
    tree.isFile(root) ||
    tree.children(root).length ||
    options.minimal ||
    (options.language && options.language !== 'ts')
  ) {
    throw new Error(
      'ESLint selection requires a new independent full TypeScript application at an empty destination in an Nx workspace.'
    );
  }
  if (
    [options.dependencies, options.devDependencies].some(
      (value) =>
        value && /(?:^|[^\w@/-])oxlint(?:-tsgolint)?(?:$|[^\w/-])/.test(value)
    )
  ) {
    throw new Error(
      'Explicit Oxlint dependencies conflict with ESLint selection. Preserve them with --linter=native.'
    );
  }
  const load = createRequire(join(tree.root, 'package.json'));
  const installed = installedNestPackageResolver(tree.root);
  const nxLane = installed('package.json', 'nx')?.version;
  if (
    (nxLane !== '24.1.0' && nxLane !== '24.1.1') ||
    process.env.ESLINT_USE_FLAT_CONFIG === 'false'
  ) {
    throw new Error(
      'This ESLint generator path requires Nx 24.1.0 or 24.1.1 and flat config.'
    );
  }
  const plugin = installed('package.json', '@nx/eslint')?.version;
  if (plugin && plugin !== nxLane)
    throw new Error(
      'Align @nx/eslint with Nx ' + nxLane + ' before selecting ESLint.'
    );
  const eslint = installed('package.json', 'eslint')?.version;
  if (eslint && !satisfies(eslint, '^10.0.0'))
    throw new Error(
      'This opt-in path requires ESLint 10. Preserve the existing tooling or select native.'
    );
  const pkg = readJson(tree, 'package.json');
  for (const [name, version] of [
    ['eslint', eslint],
    ['@nx/eslint', plugin],
  ] as const) {
    const declared = pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
    if (declared && (!version || !satisfies(version, declared))) {
      throw new Error(
        'Resolve the declared ' +
          name +
          ' version in the workspace before selecting ESLint.'
      );
    }
  }
  const config = ancestorConfig(tree, root);
  const registered = registrations(tree).length > 0;
  if (config || registered) {
    if (!config || !plugin || !eslint || !registered) {
      throw new Error(
        'Incomplete shared ESLint setup. Configure the workspace-owned flat config, installed ESLint and matching @nx/eslint/plugin scope before generating.'
      );
    }
    load.resolve('eslint');
    load.resolve('@nx/eslint/plugin');
    applicationLintTarget(tree, root);
    return;
  }
  if (
    (
      await globAsync(tree, [
        '**/eslint.config.*',
        '**/.eslintrc*',
        '**/.eslintignore',
      ])
    ).length
  ) {
    throw new Error(
      'Existing workspace lint policy found outside the destination. Configure an explicit @nx/eslint/plugin scope before generating.'
    );
  }
  if (
    !plugin &&
    (options.skipInstall ||
      (process.env.NX_DRY_RUN && process.env.NX_DRY_RUN !== 'false'))
  ) {
    throw new Error(
      'Preview and --skipInstall require @nx/eslint@' +
        nxLane +
        ' in the workspace. Install it first or run normal generation.'
    );
  }
  return async (staged: Tree, project: string) => {
    const integration = plugin
      ? load('@nx/eslint')
      : ensurePackage('@nx/eslint', nxLane);
    await integration.lintProjectGenerator(staged, {
      project,
      eslintFilePatterns: ['{projectRoot}'],
      skipFormat: true,
    });
    // The pinned generator defers package installation. The enclosing application
    // returns one install covering both the new workspace member and Nx tooling.
    const pkg = readJson(staged, 'package.json');
    if (
      !subset(
        pkg.devDependencies?.eslint ?? pkg.dependencies?.eslint ?? '*',
        '^10.0.0'
      )
    ) {
      throw new Error(
        'Standard Nx setup selected an ESLint range outside the supported ESLint 10 lane.'
      );
    }
  };
}

/** This function only receives the isolated, freshly generated native scaffold. */
export function prepareEslintManifest(tree: Tree, root: string) {
  const config = root + '/.oxlintrc.json';
  const manifest = root + '/package.json';
  const pkg = readJson(tree, manifest);
  if (
    !tree.exists(config) ||
    !isDeepStrictEqual(readJson(tree, config), {
      $schema: './node_modules/oxlint/configuration_schema.json',
      rules: {
        'typescript/no-explicit-any': 'off',
        'typescript/no-floating-promises': 'error',
      },
      env: { node: true },
    }) ||
    !['oxlint --type-aware src/ test/', 'oxlint --type-aware src/'].includes(
      pkg.scripts?.lint
    ) ||
    pkg.devDependencies?.oxlint !== '^1.58.0' ||
    pkg.devDependencies?.['oxlint-tsgolint'] !== '^7.0.2001'
  ) {
    throw new Error(
      'Unrecognized native Oxlint scaffold. Review the generated tooling before selecting ESLint.'
    );
  }
  tree.delete(config);
  updateJson(tree, manifest, (pkg) => {
    delete pkg.scripts.lint;
    delete pkg.devDependencies.oxlint;
    delete pkg.devDependencies['oxlint-tsgolint'];
    if (pkg.nx?.includedScripts)
      pkg.nx.includedScripts = pkg.nx.includedScripts.filter(
        (script: string) => script !== 'lint'
      );
    return pkg;
  });
  updateJson(tree, root + '/project.json', (project) => {
    project.metadata ??= {};
    project.metadata['@anarchitects/nest'] = {
      ...project.metadata['@anarchitects/nest'],
      linter: 'eslint',
    };
    return project;
  });
}
