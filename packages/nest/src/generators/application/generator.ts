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
import { configureE2eProject } from '../e2e-project/generator';
import { stageTree } from '../../generation-adapter/staged-tree';
import {
  planApplicationEslint,
  prepareEslintManifest,
  applicationLintTarget,
} from './eslint';
import {
  planSolutionEnrollment,
  enrollApplication,
} from './typescript-project';
import { planApplicationVitest } from './vitest';
import { planApplicationOxlint } from './oxlint';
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
  const {
    e2eProject = 'native',
    e2eDirectory,
    e2eCi,
    e2eTestRunner,
    ...app
  } = options;
  if (
    e2eProject === 'native' &&
    !e2eCi &&
    e2eDirectory === undefined &&
    e2eTestRunner === undefined
  )
    return generateApplication(tree, app);
  if (e2eProject !== 'separate')
    throw new Error(
      'Use --e2eProject=separate with --e2eDirectory, --e2eCi or --e2eTestRunner.'
    );
  if (
    app.spec === false ||
    app.minimal ||
    (app.language && app.language !== 'ts')
  )
    throw new Error(
      '--e2eProject=separate requires a full TypeScript app with specs. Omit --no-spec and --minimal.'
    );

  const { root, name } = applicationLocation(app);
  return stageTree(tree, async (staged) => {
    const install = await generateApplication(staged, app);
    configureE2eProject(
      staged,
      { project: name, e2eDirectory, e2eTestRunner, e2eCi },
      root
    );
    return install;
  });
}

async function generateApplication(
  tree: Tree,
  options: ApplicationGeneratorSchema
) {
  const {
    typescriptProject,
    linter,
    oxlintSharedConfig,
    unitTestRunner,
    vitestSharedConfig,
    ...native
  } = options;
  if (
    typescriptProject !== undefined &&
    !['standalone', 'solution'].includes(typescriptProject)
  )
    throw new Error(
      'Choose --typescriptProject=standalone or --typescriptProject=solution.'
    );
  if (linter !== undefined && !['native', 'eslint', 'oxlint'].includes(linter))
    throw new Error(
      'Choose --linter=eslint, --linter=oxlint or --linter=native.'
    );
  if (oxlintSharedConfig !== undefined && linter === undefined)
    throw new Error('--oxlintSharedConfig requires --linter=oxlint.');
  if (unitTestRunner && !['native', 'vitest'].includes(unitTestRunner))
    throw new Error(
      'Choose --unitTestRunner=vitest or --unitTestRunner=native.'
    );
  if (vitestSharedConfig && unitTestRunner === undefined)
    throw new Error(
      '--vitestSharedConfig requires explicit Nx Vitest selection.'
    );
  if (typescriptProject === 'standalone') {
    const { root } = applicationLocation(native);
    const file = root + '/project.json';
    if (
      tree.isFile(file) &&
      readJson(tree, file).metadata?.['@anarchitects/nest']
        ?.typescriptProject === 'solution'
    )
      throw new Error(
        `Changing ${root} to standalone requires an explicit rollback of the app configuration and root solution membership.`
      );
  }
  if (
    typescriptProject !== 'solution' &&
    linter !== 'eslint' &&
    linter !== 'oxlint' &&
    unitTestRunner !== 'vitest'
  )
    return generateNative(tree, native);
  const { root, name } = applicationLocation(native);
  const oxlint =
    linter === 'oxlint'
      ? planApplicationOxlint(tree, root, name, options)
      : undefined;
  const enrollment =
    typescriptProject === 'solution'
      ? planSolutionEnrollment(tree, root, name, options)
      : undefined;
  const vitest =
    unitTestRunner === 'vitest'
      ? await planApplicationVitest(tree, root, name, options)
      : undefined;
  if (oxlint?.existing) {
    logger.info(`Preserved existing shared Oxlint app at ${root}.`);
    return;
  }
  if (enrollment?.existing) {
    logger.info(
      `Preserved existing TypeScript solution app at ${root}. Run nx sync:check to verify workspace references.`
    );
    return;
  }
  if (unitTestRunner === 'vitest' && !vitest) {
    logger.info(
      'Nx Vitest is already configured for ' +
        name +
        '. Existing app files were preserved.'
    );
    return;
  }
  const eslint =
    linter === 'eslint'
      ? await planApplicationEslint(tree, root, native)
      : undefined;
  await stageTree(tree, async (staged) => {
    await generateNative(staged, { ...native, skipInstall: true });
    if (oxlint) oxlint.apply(staged);
    if (linter === 'eslint') {
      prepareEslintManifest(staged, root);
      if (eslint) await eslint(staged, name);
      logger.info(
        `Use nx run ${name}:${applicationLintTarget(
          staged,
          root
        )} to lint this application with the workspace ESLint policy.`
      );
    }
    if (vitest) {
      const target = await vitest(staged);
      logger.info(
        `Use nx run ${name}:${target} to test this application with Nx Vitest.`
      );
    }
    if (enrollment) enrollApplication(staged, root, enrollment.target, name);
  });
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
