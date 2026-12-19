// SPDX-License-Identifier: MIT
import { readJson, readNxJson, updateJson, type Tree } from '@nx/devkit';
import { posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { treePath } from '../../generation-adapter/tree-snapshot';
import {
  matchesScope,
  nestLifecycleTargets,
} from '../../utils/plugin-registration';
import type { ApplicationGeneratorSchema } from './schema';

const nativeScripts = [
  'oxlint --type-aware src/ test/',
  'oxlint --type-aware src/',
];

export function assertNativeOxlint(tree: Tree, root: string) {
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
    !nativeScripts.includes(pkg.scripts?.lint) ||
    pkg.devDependencies?.oxlint !== '^1.58.0' ||
    pkg.devDependencies?.['oxlint-tsgolint'] !== '^7.0.2001'
  ) {
    throw new Error(
      'Unrecognized native Oxlint scaffold. Review the generated tooling before selecting a lint policy.'
    );
  }
}

// Resolve only data files. Executable plugins and package lookup would introduce
// additional inputs that cannot be discovered from the caller's Tree.
function policyFiles(tree: Tree, shared: string) {
  const files = new Set<string>();
  const visiting = new Set<string>();
  function visit(file: string) {
    if (files.has(file)) return;
    if (visiting.has(file))
      throw new Error('Circular Oxlint extends at ' + file);
    if (!/^[\w@./ -]*\.jsonc?$/.test(file) || !tree.isFile(file))
      throw new Error(
        'Expected an existing workspace Oxlint JSON policy at ' + file
      );
    const config = readJson(tree, file);
    if (
      !config ||
      typeof config !== 'object' ||
      Array.isArray(config) ||
      config.jsPlugins !== undefined ||
      (config.overrides !== undefined &&
        (!Array.isArray(config.overrides) ||
          config.overrides.some(
            (override: { jsPlugins?: unknown }) =>
              override?.jsPlugins !== undefined
          ))) ||
      (config.extends !== undefined && !Array.isArray(config.extends))
    )
      throw new Error(
        'Expected a static Oxlint config with local extends at ' + file
      );
    visiting.add(file);
    for (const entry of config.extends ?? []) {
      if (typeof entry !== 'string' || /^(?:\/|[a-z]:)|\\/i.test(entry))
        throw new Error('Expected a relative Oxlint extends path in ' + file);
      visit(treePath(posix.join(posix.dirname(file), entry)));
    }
    visiting.delete(file);
    files.add(file);
  }
  visit(shared);
  return [...files];
}

function changesScript(options?: Record<string, unknown>) {
  return (
    options?.command ||
    options?.commands ||
    options?.script ||
    options?.args ||
    options?.fix
  );
}

function lintCaching(tree: Tree, root: string, vitest: boolean) {
  const nx = readNxJson(tree) ?? {};
  const plugins = nx.plugins ?? [];
  const competing = plugins.some((entry) => {
    const registration = typeof entry === 'string' ? { plugin: entry } : entry;
    const { plugin, include, exclude, options } = registration;
    const matches = (file: string) =>
      matchesScope(root + '/' + file, include, true) &&
      !matchesScope(root + '/' + file, exclude, false);
    if (plugin === '@nx/vitest' && vitest) {
      const unit = options as
        | { testTargetName?: string; ciTargetName?: string }
        | undefined;
      return (
        matches('vitest.config.ts') &&
        (unit?.testTargetName === 'lint' || unit?.ciTargetName === 'lint')
      );
    }
    if (plugin === '@nx/js/typescript') {
      const js = options as
        | { typecheck?: { targetName?: string; configName?: string } }
        | undefined;
      return (
        js?.typecheck?.targetName === 'lint' &&
        matches(js.typecheck.configName ?? 'tsconfig.json')
      );
    }
    if (((options as { targetName?: string })?.targetName ?? 'lint') !== 'lint')
      return false;
    if (plugin === '@nx/eslint/plugin')
      return matches('project.json') || matches('package.json');
    return (
      (plugin === '@nx/oxlint' || plugin === '@nx/oxlint/plugin') &&
      ['project.json', 'package.json', '.oxlintrc.json'].some(matches)
    );
  });
  const defaults = ['lint', 'nx:run-script'].flatMap(
    (key) => nx.targetDefaults?.[key] ?? []
  );
  if (
    competing ||
    nestLifecycleTargets(plugins, root).has('lint') ||
    defaults.some(
      (d) =>
        d.executor ||
        d.command ||
        changesScript(d.options) ||
        Object.values(d.configurations ?? {}).some(changesScript)
    )
  )
    throw new Error(
      'Shared Oxlint requires the read-only package script to own "lint" at ' +
        root +
        '. Use distinct target names or scopes.'
    );
  return !defaults.some((d) => d.cache === false);
}

export function planApplicationOxlint(
  tree: Tree,
  root: string,
  name: string,
  options: ApplicationGeneratorSchema
) {
  if (
    !tree.isFile('nx.json') ||
    !tree.isFile('package.json') ||
    options.minimal ||
    (options.language && options.language !== 'ts')
  )
    throw new Error(
      'Shared Oxlint requires a new independent full TypeScript app in an Nx workspace.'
    );
  const shared = treePath(options.oxlintSharedConfig ?? '.oxlintrc.json');
  const files = policyFiles(tree, shared);
  const cache = lintCaching(
    tree,
    root,
    options.type !== 'cjs' && options.spec !== false
  );
  const policy = root + '/.oxlintrc.json';
  const projectFile = root + '/project.json';
  const relative = posix.relative(root, shared);
  const inputs = [
    '...',
    'default',
    '^default',
    '{projectRoot}/**/*',
    // Cover the installed toolchain even if inherited inputs narrow Nx's
    // external dependency hashing to other workspace tools.
    '{workspaceRoot}/{yarn.lock,package-lock.json,pnpm-lock.yaml,bun.lock,bun.lockb}',
    ...files.map((file) => '{workspaceRoot}/' + file),
  ];
  for (let dir = posix.dirname(root); ; dir = posix.dirname(dir)) {
    inputs.push(
      '{workspaceRoot}/' +
        posix.join(
          dir,
          '{.gitignore,.eslintignore,tsconfig.json,tsconfig.base.json}'
        )
    );
    if (dir === '.') break;
  }
  if (tree.isFile(root) || tree.children(root).length) {
    const project = tree.isFile(projectFile) && readJson(tree, projectFile);
    const previous = project?.metadata?.['@anarchitects/nest'];
    const manifest =
      tree.isFile(root + '/package.json') &&
      readJson(tree, root + '/package.json');
    const target = project?.targets?.lint;
    if (
      project?.name !== name ||
      previous?.linter !== 'oxlint' ||
      previous.oxlintSharedConfig !== shared ||
      previous.unitTestRunner !==
        (options.unitTestRunner === 'vitest' ? 'vitest' : undefined) ||
      previous.typescriptProject !==
        (options.typescriptProject === 'solution' ? 'solution' : undefined) ||
      !tree.isFile(root + '/nest-cli.json') ||
      !tree.isFile(policy) ||
      !isDeepStrictEqual(readJson(tree, policy).extends, [relative]) ||
      !nativeScripts.includes(manifest?.scripts?.lint) ||
      (manifest.type === 'module') !== (options.type !== 'cjs') ||
      (manifest.nx?.includedScripts &&
        !manifest.nx.includedScripts.includes('lint')) ||
      manifest.nx?.targets?.lint ||
      target?.command ||
      target?.executor ||
      changesScript(target?.options) ||
      !inputs.every((input) => target?.inputs?.includes(input))
    )
      throw new Error(
        'Shared Oxlint requires an empty destination or the same previously selected app, policy and lint inputs at ' +
          root
      );
    return { existing: true } as const;
  }
  return {
    existing: false,
    apply(staged: Tree) {
      assertNativeOxlint(staged, root);
      updateJson(staged, policy, (config) => ({
        ...config,
        extends: [relative],
      }));
      updateJson(staged, projectFile, (project) => {
        project.metadata ??= {};
        project.metadata['@anarchitects/nest'] = {
          ...project.metadata['@anarchitects/nest'],
          linter: 'oxlint',
          oxlintSharedConfig: shared,
        };
        // Add caching metadata only. Nx keeps the script executor and its cwd.
        project.targets ??= {};
        project.targets.lint = { cache, inputs };
        return project;
      });
    },
  } as const;
}
