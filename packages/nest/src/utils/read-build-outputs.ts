// SPDX-License-Identifier: MIT
import { readJsonFile, type ProjectConfiguration } from '@nx/devkit';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import * as ts from 'typescript';
import {
  normalizeBuildOutput,
  selectTsConfigPath,
  workspaceFileInput,
  type NestCliConfig,
} from './build-outputs';

export interface NestBuildOutputs {
  outputs: string[];
  configInputs: string[];
  hashDependencyDeclarations?: boolean;
  /** Compiler-generated input to exclude from the build that produces it. */
  buildInfoFile?: string;
  /** Optional builders and installed TypeScript configs can load additional packages. */
  hashAllExternalDependencies?: boolean;
}

/** Read configuration only: no CLI execution, compiler emit, or filesystem writes. */
export function readBuildOutputs(
  workspaceRoot: string,
  projectRoot: string,
  {
    nativeProjectName,
    projectType,
  }: {
    nativeProjectName?: string;
    projectType?: ProjectConfiguration['projectType'];
  } = {}
): NestBuildOutputs {
  const {
    realWorkspaceRoot,
    absoluteRoot,
    nestConfig,
    configFiles,
    parsed,
    builder,
    standalone,
    canonicalWorkspacePath,
  } = readNestCompiler(workspaceRoot, projectRoot, nativeProjectName);
  const independentApp =
    standalone && projectType !== 'library' && nestConfig.type !== 'library';
  const outDir = canonicalWorkspacePath(parsed?.options.outDir);
  const buildInfoFile =
    parsed && standalone && builder === 'tsc'
      ? canonicalWorkspacePath(
          ts.getTsBuildInfoEmitOutputFilePath(parsed.options)
        )
      : undefined;

  const tsOutput = normalizeBuildOutput(realWorkspaceRoot, projectRoot, outDir);
  const outputs =
    independentApp && outDir && (builder === 'webpack' || builder === 'rspack')
      ? bundleOutputs(absoluteRoot, builder, nestConfig, outDir, tsOutput)
      : [tsOutput];
  let buildInfoOutput: string | undefined;
  if (
    buildInfoFile &&
    !configFiles.has(buildInfoFile) &&
    ownsCompilerFile(absoluteRoot, buildInfoFile)
  ) {
    buildInfoOutput = normalizeBuildOutput(
      realWorkspaceRoot,
      projectRoot,
      buildInfoFile
    );
    if (!isDescendant(resolve(absoluteRoot, outDir ?? 'dist'), buildInfoFile)) {
      outputs.push(buildInfoOutput);
    }
  }
  const hashAllExternalDependencies =
    builder !== 'tsc' ||
    [...configFiles].some((path) => path.split(sep).includes('node_modules'));
  return {
    outputs,
    ...(independentApp &&
      builder === 'tsc' && {
        hashDependencyDeclarations: true,
      }),
    ...(buildInfoOutput && { buildInfoFile: buildInfoOutput }),
    ...(hashAllExternalDependencies && { hashAllExternalDependencies }),
    configInputs: [...configFiles]
      .filter(
        (path) =>
          !relative(realWorkspaceRoot, path).split(sep).includes('node_modules')
      )
      .sort()
      .map((path) => workspaceFileInput(realWorkspaceRoot, path)),
  };
}

function bundleOutputs(
  root: string,
  builder: 'webpack' | 'rspack',
  { compilerOptions }: NestCliConfig,
  outDir: string,
  tsOutput: string
): string[] {
  const dist = '{projectRoot}/dist';
  const configured = compilerOptions?.builder;
  // Keep the existing fallback for custom bundlers. Never load a consumer's
  // executable configuration during project graph construction.
  if (
    tsOutput === dist ||
    (builder === 'webpack' && compilerOptions?.webpackConfigPath) ||
    (typeof configured === 'object' &&
      configured?.type === builder &&
      configured.options?.configPath) ||
    existsSync(join(root, builder + '.config.js'))
  ) {
    return [tsOutput];
  }

  // Nest's default bundles go to dist. Its asset copier uses the TS outDir
  // unless the asset has its own destination.
  const assets = compilerOptions?.assets;
  if (!Array.isArray(assets) || tsOutput.startsWith(dist + '/')) return [dist];
  const copiesToOutDir = assets.some((asset) => {
    if (typeof asset === 'string' || !asset?.outDir) return true;
    const destination = resolve(root, asset.outDir);
    return destination === outDir || isDescendant(outDir, destination);
  });
  if (!copiesToOutDir) return [dist];
  return isDescendant(outDir, join(root, 'dist'))
    ? [tsOutput]
    : [dist, tsOutput];
}

/** Resolve the same compiler options for inference and independent write checks. */
export function readNestCompiler(
  workspaceRoot: string,
  projectRoot: string,
  nativeProjectName?: string
) {
  // TypeScript resolves package-based extends through real paths. Use the same
  // workspace identity even when the checkout itself is reached via a symlink.
  const realWorkspaceRoot = realpathSync(workspaceRoot);
  const absoluteRoot = resolve(realWorkspaceRoot, projectRoot);
  const nestConfig = readJsonFile<NestCliConfig>(
    join(absoluteRoot, 'nest-cli.json')
  );
  const compilerOptions = {
    ...nestConfig.compilerOptions,
    ...(nativeProjectName &&
      nestConfig.projects?.[nativeProjectName]?.compilerOptions),
  };
  const configPath = resolve(
    absoluteRoot,
    selectTsConfigPath(
      { compilerOptions },
      existsSync(join(absoluteRoot, 'tsconfig.build.json'))
    )
  );
  const configFiles = new Set<string>();
  let parsed: ts.ParsedCommandLine | undefined;
  const lexicalRoot = resolve(workspaceRoot);
  function canonicalWorkspacePath(path: string | undefined) {
    if (!path) return undefined;
    path = resolve(path);
    if (path === lexicalRoot) return realWorkspaceRoot;
    if (path.startsWith(lexicalRoot + sep))
      return join(realWorkspaceRoot, path.slice(lexicalRoot.length + 1));
    return path;
  }

  const configured = compilerOptions.builder ?? 'tsc';
  const builder = compilerOptions.webpack
    ? 'webpack'
    : typeof configured === 'string'
    ? configured
    : configured.type;
  const standalone =
    !nativeProjectName &&
    !nestConfig.monorepo &&
    !Object.keys(nestConfig.projects ?? {}).length;

  if (existsSync(configPath)) {
    parsed = ts.getParsedCommandLineOfConfigFile(
      configPath,
      {},
      {
        ...ts.sys,
        // Only compiler options are needed, so do not scan the project's source tree.
        readDirectory: () => [],
        readFile: (path) => {
          const contents = ts.sys.readFile(path);
          if (contents !== undefined) configFiles.add(resolve(path));
          return contents;
        },
        onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
          throw configError(configPath, [diagnostic]);
        },
      }
    );
    // Empty files/include lists are expected in solution configs and during setup.
    const errors =
      parsed?.errors.filter(({ code }) => code !== 18002 && code !== 18003) ??
      [];
    if (errors.length) throw configError(configPath, errors);
  }
  return {
    realWorkspaceRoot,
    absoluteRoot,
    nestConfig,
    configPath,
    configFiles,
    parsed,
    builder,
    standalone,
    canonicalWorkspacePath,
  };
}

function isDescendant(directory: string, file: string): boolean {
  const path = relative(directory, file);
  return (
    !!path && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
  );
}

/** Nx restores these paths. Claim only literal files owned by this project. */
function ownsCompilerFile(project: string, file: string): boolean {
  if (!isDescendant(project, file) || realpathSync(project) !== project)
    return false;
  const path = relative(project, file);
  if (/[?*{}[\]()!]/.test(path)) return false;
  const manifests = ['project.json', 'package.json', 'nest-cli.json'];
  if (manifests.includes(basename(file))) return false;
  let current = project;
  for (const part of path.split(sep)) {
    if (['.git', '.nx', '.yarn', 'node_modules'].includes(part)) return false;
    current = join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (!stat) continue;
    if (stat.isSymbolicLink()) return false;
    if (relative(current, file) === '') return stat.isFile();
    if (
      !stat.isDirectory() ||
      manifests.some((name) => existsSync(join(current, name)))
    )
      return false;
  }
  return true;
}

function configError(
  path: string,
  diagnostics: readonly ts.Diagnostic[]
): Error {
  return new Error(
    `Cannot resolve Nest TypeScript configuration ${path}: ${diagnostics
      .map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')
      )
      .join('\n')}`
  );
}
