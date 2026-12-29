import type { AddonCachePlan } from './local-policy';
import { cacheableHost, rustHost } from './host';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { validateBuildOptions } from './command';
import type { TargetConfiguration } from '@nx/devkit';
import { name, type NativeOptions } from './options';

const { basename, join } = posix;

// Cargo IDs are opaque and can contain absolute machine paths. Compare the
// exact resolved ID without putting those paths in the Nx project graph.
export function packageIdentity(id: string) {
  return createHash('sha256').update(id).digest('hex');
}

export function nativePlan(
  config: NativeOptions,
  build: string,
  project: string,
  id: string,
  cwd: string,
  test: string | false = false,
  workspaceManifest = 'Cargo.toml',
  packageJson = 'package.json'
) {
  const { outputPath, addon, declarations = [], profile = 'dev' } = config;
  validateNativePaths(project, outputPath, addon, declarations);
  if (profile !== 'dev' && profile !== 'release')
    throw new Error('nodeApi.native.profile must be dev or release.');
  const stage = config.localStage;
  const { targetName = 'node-stage', sharedInputs = [] } = stage ?? {};
  if (stage) {
    validateNativePaths(project, stage.outputPath, addon, declarations);
    validateSharedInputs(sharedInputs, 'localStage');
    if (typeof targetName !== 'string' || !/^[a-zA-Z][\w-]*$/.test(targetName))
      throw new Error('Use a literal localStage.targetName.');
  }
  return {
    ...(stage && {
      stage: {
        host: rustHost(cwd, config.target),
        targetName,
        sharedInputs,
        outputPath: stage.outputPath,
        workspaceManifest,
        manifest: join(project, 'Cargo.toml'),
        packageJson,
        profile,
      } as const,
    }),
    build,
    test,
    outputPath,
    addon,
    declarations,
    packageId: packageIdentity(id),
    options: validateBuildOptions(config),
  };
}

export type NativePlan = ReturnType<typeof nativePlan> & {
  cache?: AddonCachePlan;
};

export function validateSharedInputs(sharedInputs: string[], option: string) {
  if (
    !Array.isArray(sharedInputs) ||
    sharedInputs.some(
      (file) =>
        !literal(file) ||
        file
          .split('/')
          .some((part) => ['dist', 'target'].includes(part.toLowerCase()))
    )
  )
    throw new Error(
      option +
        '.sharedInputs requires workspace-relative files outside dist and target.'
    );
}

export function validateOutputPath(
  project: string,
  output: string,
  option: string
) {
  if (
    !literal(output) ||
    !(
      output.startsWith('dist/') ||
      output.startsWith(join(project, 'dist') + '/')
    )
  )
    throw new Error(
      `${option} must be a dedicated subdirectory of workspace or binding dist, relative to the Nx root.`
    );
}

export function validateNativePaths(
  project: string,
  output: string,
  addon: string,
  declarations: string[]
) {
  validateOutputPath(project, output, 'nodeApi.native.outputPath');
  if (!literal(addon) || basename(addon) !== addon || !addon.endsWith('.node'))
    throw new Error('nodeApi.native.addon must be a single .node filename.');
  if (
    !Array.isArray(declarations) ||
    declarations.some(
      (file) =>
        !literal(file) ||
        !/\.d\.[cm]?ts$/.test(file) ||
        file.split('/').some((part) => part.toLowerCase() === 'dist')
    )
  )
    throw new Error(
      'nodeApi.native.declarations must list workspace-relative source declaration files outside dist.'
    );
  const names = declarations.map((file) => basename(file).toLowerCase());
  if (new Set(names).size !== names.length)
    throw new Error(
      'Node-API declarations need distinct destination filenames.'
    );
}

// Literal paths only. Nx interprets globs and substitution tokens in outputs.
const literal = (value: string) =>
  typeof value === 'string' &&
  value
    .split('/')
    .every(
      (part) =>
        /^[\w@][\w .@+-]*$/.test(part) &&
        (process.platform !== 'win32' ||
          (!/[. ]$/.test(part) &&
            !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))
    );

export const receipt = '.nx-rust.sha256';

export function artifactNames(plan: NativePlan) {
  return [plan.addon, ...plan.declarations.map((file) => basename(file))];
}

// A cache hit skips the executor. Keep verification in the public target,
// and give only its copy dependency ownership of the restored directory.
export function stageTargets(
  plan: NativePlan
): Record<string, TargetConfiguration> {
  if (!plan.stage) return {};
  const { targetName, outputPath } = plan.stage;
  const executor = name + ':stage';
  const copy = targetName + '-copy';
  const check = targetName + '-check';
  const names = artifactNames(plan);
  return {
    [check]: { executor, cache: false, inputs: [], outputs: [] },
    [copy]: {
      dependsOn: [check],
      executor,
      cache: cacheableHost(plan.stage.host),
      outputs: names.map((file) => '{workspaceRoot}/' + join(outputPath, file)),
      inputs: [
        ...[...names, receipt].map((file) => ({
          fileset: '{workspaceRoot}/' + join(plan.outputPath, file),
          includeIgnored: true,
        })),
        { env: 'NX_NO_CLOUD' },
        { env: 'NX_DISABLE_REMOTE_CACHE' },
        { env: 'NX_DAEMON' },
      ],
    },
    [targetName]: {
      executor,
      cache: false,
      inputs: [],
      outputs: [],
      dependsOn: [copy],
      metadata: {
        technologies: ['rust', 'node'],
        description:
          'Stage a selected local addon and verify the restored files.',
      },
    },
  };
}
