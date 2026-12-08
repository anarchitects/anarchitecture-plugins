// SPDX-License-Identifier: MIT
import {
  getProjects,
  logger,
  readJson,
  readNxJson,
  updateNxJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { stageTree } from '../../generation-adapter/staged-tree';
import {
  planApplicationEslint,
  prepareEslintManifest,
  applicationLintTarget,
} from './eslint';
import { posix } from 'node:path';
import { runNestSchematic } from '../../generation-adapter/run-nest-schematic';
import { treePath } from '../../generation-adapter/tree-snapshot';
import { registerNestPlugin } from '../../utils/plugin-registration';
import { planApplicationScriptOwnership } from './script-ownership';
import { planPackageWorkspaceRegistration } from '../../utils/register-package-workspace';
import {
  dependencyState,
  installAfterGeneration,
  nativeInstallRequired,
} from '../../utils/dependency-install';
import type { ApplicationGeneratorSchema } from './schema';
import { isHttpPlatform } from '../../utils/http-platform';

function applicationLocation(options: ApplicationGeneratorSchema) {
  if (
    (typeof options.name !== 'string' && typeof options.name !== 'number') ||
    !String(options.name).trim()
  ) {
    throw new Error('A non-empty Nest application name is required.');
  }
  // Match Nest's name-to-directory normalization, without changing its options
  // or generated package name. Scoped and path-qualified names remain native.
  const name = String(options.name)
    .trim()
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/\s/g, '-');
  treePath(name);
  const root = treePath(
    !options.directory || options.directory === 'undefined'
      ? name
      : options.directory
  );
  const { base, dir } = posix.parse(name);
  return { root, name: /^@[^\s]/.test(dir) ? `${dir}/${base}` : base };
}

export async function applicationGenerator(
  tree: Tree,
  options: ApplicationGeneratorSchema
): Promise<GeneratorCallback | undefined> {
  const { linter, ...native } = options;
  if (linter === undefined || linter === 'native')
    return generateNative(tree, native);
  if (linter !== 'eslint')
    throw new Error('Choose --linter=eslint or --linter=native.');
  const { root, name } = applicationLocation(native);
  const setup = await planApplicationEslint(tree, root, native);
  const target = await stageTree(tree, async (staged) => {
    await generateNative(staged, { ...native, skipInstall: true });
    prepareEslintManifest(staged, root);
    if (setup) await setup(staged, name);
    return applicationLintTarget(staged, root);
  });
  logger.info(
    `Use nx run ${name}:${target} to lint this application with the workspace ESLint policy.`
  );
  return installAfterGeneration(tree, native.skipInstall, true);
}

async function generateNative(tree: Tree, options: ApplicationGeneratorSchema) {
  if (options.platform !== undefined && !isHttpPlatform(options.platform)) {
    throw new Error(
      'Unsupported HTTP platform. Use --platform=node, --platform=express or --platform=fastify, or omit platform for native Nest generation.'
    );
  }
  if (
    options.platform !== undefined &&
    options.language !== undefined &&
    options.language !== 'ts'
  ) {
    throw new Error(
      `--platform=${options.platform} requires TypeScript (--language=ts).`
    );
  }
  if (options.platform !== undefined && options.minimal) {
    throw new Error(
      'Explicit HTTP platforms require the full native application template; omit --minimal.'
    );
  }
  if (!tree.exists('nx.json') || !tree.exists('package.json')) {
    throw new Error(
      'Generate the Nest application inside an existing Nx workspace.'
    );
  }
  const { root, name } = applicationLocation(options);
  const nxJson = readNxJson(tree)!;
  // Validate registration and project collisions before staging native files.
  const plugins = registerNestPlugin(nxJson.plugins, {});
  const registerWorkspace = planPackageWorkspaceRegistration(
    tree,
    root,
    options.packageManager
  );
  const existing = getProjects(tree).get(name);
  if (existing && existing.root !== root) {
    throw new Error(
      `Nx project "${name}" already exists at "${existing.root}".`
    );
  }
  const fresh = tree.children(root).length === 0;
  const manifestPath = `${root}/package.json`;
  const applicationPackageTransform =
    !options.minimal && (!options.language || options.language === 'ts')
      ? planApplicationScriptOwnership(tree, root, plugins, fresh)
      : undefined;
  const before = dependencyState(tree, ['', root]);
  const beforeWorkspaces = tree.read('package.json', 'utf8');
  const beforePnpm = tree.read('pnpm-workspace.yaml', 'utf8');
  const { skipInstall, platform, ...nativeOptions } = options;
  const result = await runNestSchematic(tree, {
    schematic: 'application',
    httpPlatform: platform,
    options: { ...nativeOptions, directory: root },
    applicationPackageTransform,
    postTransform: (guard) => {
      guard.addJsonProperties(`${root}/project.json`, {
        name,
        projectType: 'application',
        sourceRoot: `${root}/src`,
      });
    },
  });
  registerWorkspace();
  if (JSON.stringify(nxJson.plugins) !== JSON.stringify(plugins)) {
    updateNxJson(tree, { ...nxJson, plugins });
  }
  if (
    fresh &&
    applicationPackageTransform &&
    readJson(tree, manifestPath).nx?.includedScripts
  )
    logger.info(
      `Nest lifecycle targets use native inference. Editing a colliding package script affects its direct command only. To expose additional scripts as Nx targets, add them to nx.includedScripts in ${manifestPath}.`
    );
  return installAfterGeneration(
    tree,
    skipInstall,
    nativeInstallRequired(result),
    before !== dependencyState(tree, ['', root]),
    beforeWorkspaces !== tree.read('package.json', 'utf8') ||
      beforePnpm !== tree.read('pnpm-workspace.yaml', 'utf8')
  );
}

export default applicationGenerator;
