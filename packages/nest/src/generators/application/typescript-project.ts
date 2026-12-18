// SPDX-License-Identifier: MIT
import {
  logger,
  readJson,
  readNxJson,
  updateJson,
  type Tree,
} from '@nx/devkit';
import { installedNestPackageResolver } from '../../utils/installed-nest-package';
import {
  matchesScope,
  nestLifecycleTargets,
} from '../../utils/plugin-registration';
import { planPackageWorkspaceRegistration } from '../../utils/register-package-workspace';
import { applicationLintTarget } from './eslint';
import type { ApplicationGeneratorSchema } from './schema';

const syncGenerator = '@nx/js:typescript-sync';
const checkerDir = '.tsbuild';

function solutionTypecheckTarget(tree: Tree, root: string) {
  const nx = readNxJson(tree);
  const config = root + '/tsconfig.json';
  const applicable = (nx?.plugins ?? [])
    .map((entry) => (typeof entry === 'string' ? { plugin: entry } : entry))
    .filter(
      (entry) =>
        entry.plugin === '@nx/js/typescript' &&
        matchesScope(config, entry.include, true) &&
        !matchesScope(config, entry.exclude, false)
    )
    .map(
      (entry) =>
        entry.options as
          | {
              typecheck?:
                | boolean
                | { targetName?: string; configName?: string };
              compiler?: string;
            }
          | undefined
    )
    .filter(
      (options) =>
        options?.typecheck !== false &&
        (typeof options?.typecheck !== 'object' ||
          (options.typecheck.configName ?? 'tsconfig.json') === 'tsconfig.json')
    );
  if (applicable.length !== 1)
    throw new Error(
      `Solution enrollment needs one active @nx/js/typescript typecheck covering ${config}. Check plugin scopes and typecheck.configName.`
    );
  const options = applicable[0];
  if (options?.compiler && options.compiler !== 'tsc')
    throw new Error(
      'Solution enrollment requires the TypeScript compiler (tsc) for its declaration output.'
    );
  if (nx?.sync?.disabledTaskSyncGenerators?.includes(syncGenerator))
    throw new Error(`Enable ${syncGenerator} before enrolling ${root}.`);
  const typecheck = options?.typecheck;
  const runtimeNames =
    nx?.sync?.generatorOptions?.[syncGenerator]?.runtimeTsConfigFileNames;
  if (
    runtimeNames !== undefined &&
    (!Array.isArray(runtimeNames) ||
      !runtimeNames.includes('tsconfig.build.json'))
  )
    throw new Error(
      'Include tsconfig.build.json in the existing Nx JS sync runtimeTsConfigFileNames.'
    );
  return (typeof typecheck === 'object' && typecheck.targetName) || 'typecheck';
}

export function planSolutionEnrollment(
  tree: Tree,
  root: string,
  name: string,
  options: ApplicationGeneratorSchema
) {
  if (
    options.type === 'cjs' ||
    options.minimal ||
    (options.language && options.language !== 'ts')
  )
    throw new Error(
      'TypeScript solution enrollment requires a new independent full TypeScript ESM app.'
    );
  const solution =
    tree.isFile('tsconfig.json') && readJson(tree, 'tsconfig.json');
  const base =
    tree.isFile('tsconfig.base.json') && readJson(tree, 'tsconfig.base.json');
  const inputs = [solution?.files, solution?.include].filter(
    (value) => value !== undefined
  );
  if (
    solution?.extends !== './tsconfig.base.json' ||
    !inputs.length ||
    !inputs.every((value) => Array.isArray(value) && !value.length) ||
    base?.compilerOptions?.composite !== true ||
    base.compilerOptions.declaration === false
  )
    throw new Error(
      'Solution enrollment requires an existing root tsconfig.json extending ./tsconfig.base.json, empty files/include, and a composite base with declarations enabled.'
    );
  planPackageWorkspaceRegistration(tree, root, options.packageManager, true);
  const target = solutionTypecheckTarget(tree, root);
  const installed = installedNestPackageResolver(tree.root);
  const nx = installed('package.json', 'nx');
  if (!nx || installed('package.json', '@nx/js')?.version !== nx.version)
    throw new Error(
      'Install matching workspace nx and @nx/js versions before selecting solution enrollment.'
    );

  const existing = tree.isFile(root) || tree.children(root).length > 0;
  if (existing) {
    const file = root + '/project.json';
    const project = tree.isFile(file) && readJson(tree, file);
    const previous = project?.metadata?.['@anarchitects/nest'];
    if (
      project?.name !== name ||
      previous?.typescriptProject !== 'solution' ||
      previous.linter !==
        (options.linter === 'native' ? undefined : options.linter) ||
      previous.unitTestRunner !==
        (options.unitTestRunner === 'vitest' ? 'vitest' : undefined)
    )
      throw new Error(
        `Solution enrollment requires a fresh destination. Preserve the existing files at ${root} and use an explicit adoption plan.`
      );
  }
  return { target, existing };
}

export function enrollApplication(
  tree: Tree,
  root: string,
  target: string,
  name: string
) {
  const manifest = readJson(tree, root + '/package.json');
  const projectPath = root + '/project.json';
  const metadata = readJson(tree, projectPath).metadata?.['@anarchitects/nest'];
  const plugins = readNxJson(tree)?.plugins ?? [];
  if (
    nestLifecycleTargets(plugins, root).has(target) ||
    metadata?.vitestTarget === target ||
    (metadata?.linter === 'eslint' &&
      applicationLintTarget(tree, root) === target) ||
    (manifest.scripts?.[target] &&
      (!manifest.nx?.includedScripts ||
        manifest.nx.includedScripts.includes(target)))
  )
    throw new Error(
      `The Nx JS typecheck target "${target}" collides with an application target at ${root}. Choose distinct target names.`
    );
  updateJson(tree, root + '/tsconfig.json', (config) => {
    Object.assign(config.compilerOptions, {
      composite: true,
      outDir: './' + checkerDir,
      tsBuildInfoFile: './' + checkerDir + '/solution.tsbuildinfo',
      emitDeclarationOnly: true,
    });
    config.exclude = [
      ...new Set([
        ...(config.exclude ?? []),
        'node_modules',
        'dist',
        checkerDir,
      ]),
    ];
    return config;
  });
  updateJson(tree, root + '/tsconfig.build.json', (config) => {
    Object.assign(config.compilerOptions, {
      types: ['node'],
      outDir: './dist',
      tsBuildInfoFile: './dist/native.tsbuildinfo',
      emitDeclarationOnly: false,
    });
    return config;
  });
  updateJson(tree, projectPath, (project) => {
    project.metadata ??= {};
    project.metadata['@anarchitects/nest'] = {
      ...project.metadata['@anarchitects/nest'],
      typescriptProject: 'solution',
    };
    return project;
  });
  logger.info(
    `Run nx sync to update root tsconfig.json and dependency references, then nx sync:check and nx run ${name}:${target}. Review the reference diff before committing it.`
  );
}
