// SPDX-License-Identifier: MIT
import { readJsonFile, type ExecutorContext } from '@nx/devkit';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  ciFile,
  ciInputs,
  ciPrefix,
  ciSpecs,
  readCiInputs,
} from '../../utils/http-ci';
import { satisfies } from 'semver';
import {
  bootstrapFile,
  runnerRanges,
  runHttpSuite,
  type Runner,
} from '../../utils/http-e2e';
import { installedNestPackageResolver } from '../../utils/installed-nest-package';
import { nestLifecycleTargets } from '../../utils/plugin-registration';
import { readNestCompiler } from '../../utils/read-build-outputs';

interface Options {
  project: string;
  runner: Runner;
  startupTimeout: number;
}

export default async function e2e(
  { project, runner, startupTimeout }: Options,
  context: ExecutorContext
) {
  const projects = context.projectsConfigurations.projects;
  const app = projects[project];
  if (!app || !context.projectName || !context.targetName)
    throw new Error('Run the generated HTTP E2E project through Nx.');
  const suite = projects[context.projectName];
  const target = suite.targets?.[context.targetName];
  const directory = resolve(context.root, suite.root);
  const split = context.targetName.startsWith(ciPrefix);
  let ci;
  if (split) {
    const spec = context.targetName.slice(ciPrefix.length);
    const env = readCiInputs(readJsonFile(join(directory, ciFile)));
    if (
      !ciSpecs(directory).includes(spec) ||
      !isDeepStrictEqual(target?.inputs, ciInputs(env)) ||
      target?.outputs?.length ||
      suite.targets?.e2e?.cache !== false
    )
      throw new Error('Check the inferred HTTP e2e-ci spec and cache inputs.');
    ci = { spec, env };
  }
  const dependency = target?.dependsOn?.[0];
  const lifecycle = nestLifecycleTargets(
    context.nxJsonConfiguration.plugins ?? [],
    app.root
  );
  if (
    target?.cache !== split ||
    target.continuous ||
    target.options?.project !== project ||
    target.options?.runner !== runner ||
    lifecycle.size !== 2 ||
    target.dependsOn?.length !== 1 ||
    !dependency ||
    typeof dependency === 'string' ||
    !Array.isArray(dependency.projects) ||
    dependency.projects.length !== 1 ||
    dependency.projects[0] !== project ||
    lifecycle.get(dependency.target) !== 'build'
  )
    throw new Error(
      'Check the uncached HTTP E2E target and its Nest build prerequisite.'
    );
  for (const [name, command] of lifecycle) {
    const task = app.targets?.[name];
    if (
      (task?.executor && task.executor !== 'nx:run-commands') ||
      (task?.command ?? task?.options?.command) !== 'nest ' + command ||
      task?.options?.cwd !== app.root ||
      (split &&
        command === 'build' &&
        (!task.cache || !task.outputs?.length)) ||
      (command === 'start' && (!task.continuous || task.cache))
    )
      throw new Error(
        `Expected the native Nest ${command} target at ${project}:${name}.`
      );
  }

  const {
    absoluteRoot,
    standalone,
    nestConfig,
    parsed,
    builder,
    canonicalWorkspacePath,
  } = readNestCompiler(context.root, app.root);
  // TypeScript uses forward slashes even on Windows. Match build inference
  // before checking that the compiled entry belongs to this application.
  const outDir =
    builder === 'webpack' || builder === 'rspack'
      ? join(absoluteRoot, 'dist')
      : canonicalWorkspacePath(parsed?.options.outDir);
  if (!standalone || !outDir)
    throw new Error(
      'HTTP E2E requires an independent app with a local build output.'
    );
  const installed = installedNestPackageResolver(context.root)(
    join(app.root, 'package.json'),
    runner
  );
  if (!installed || !satisfies(installed.version, runnerRanges[runner]))
    throw new Error(
      `Install ${runner} ${runnerRanges[runner]} in the app or workspace.`
    );
  const { bin } = readJsonFile(installed.path);
  const success = await runHttpSuite({
    entry: bootstrapFile(absoluteRoot, outDir, nestConfig.entryFile ?? 'main'),
    appRoot: absoluteRoot,
    directory,
    ci,
    bin: resolve(
      dirname(installed.path),
      typeof bin === 'string' ? bin : bin[runner]
    ),
    runner,
    startupTimeout,
  });
  return { success };
}
