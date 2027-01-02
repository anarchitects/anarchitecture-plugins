import { realpathSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve, sep } from 'node:path';
import type { CargoOptions } from './command';

export const name = '@anarchitects/nx-rust';

export const defaults = {
  build: 'cargo-build',
  buildRelease: 'cargo-build-release',
  check: 'cargo-check',
  test: 'cargo-test',
  lint: 'cargo-lint',
  format: 'cargo-format',
};

export type Action = keyof typeof defaults;
type TargetNames = Partial<Record<Action, string | false>>;

export const nodeDefaults = {
  build: 'node-build',
  test: 'node-test',
  prepare: 'node-prepare',
};

export const wasmDefaults = {
  build: 'wasm-build',
  test: 'wasm-test',
  prepare: 'wasm-prepare',
};

export type BindingTasks = Partial<
  Record<keyof typeof nodeDefaults, string | false>
> & {
  /** Existing target that produces the files for assembly. */
  producer?: string;
};

export type PythonTasks = BindingTasks & {
  /** Defaults to the binding. Use the distribution's Nx name for a separate producer. */
  producerProject?: string;
};

interface LocalCache {
  sharedInputs?: string[];
  /** Review the selected crates.io dependencies before caching compilation. */
  reviewedRegistry?: string;
}

export interface NativeOptions extends CargoOptions {
  localCache?: LocalCache & { reviewedRegistry: string };
  /** Dedicated directory relative to the Nx workspace. */
  outputPath: string;
  addon: string;
  declarations?: string[];
  profile?: 'dev' | 'release';
  /** Replay one selected native build into a second, dedicated directory. */
  localStage?: {
    outputPath: string;
    sharedInputs?: string[];
    targetName?: string;
  };
}

export interface BindingOptions {
  packageJson: string;
  semanticManifest?: string;
}

export interface StagedBuild extends CargoOptions {
  /** Verify and restore this profile from the local Nx cache. */
  localCache?: LocalCache;
  /** Dedicated directory relative to the Nx workspace. */
  outputPath: string;
  artifacts: { name: string; kind: 'bin' | 'example' | 'rlib' | 'cdylib' }[];
}

export interface RustMemberOptions {
  enabled?: boolean;
  projectName?: string;
  targetNames?: TargetNames;
  /** Map a private PyO3 member to an existing Python project. */
  python?:
    | false
    | {
        pyproject: string;
        semanticManifest?: string;
        /** Additional Nx projects that consume this distribution. */
        consumers?: string[];
        /** Schedule an existing wheel target on the binding or its distribution. */
        tasks?: false | PythonTasks;
      };
  /** Map this private binding to its distribution. Both paths are Nx-root-relative. */
  nodeApi?:
    | false
    | (BindingOptions & {
        tasks?: BindingTasks;
        native?: NativeOptions;
      });
  /** Describe a private browser binding. Discovery does not stage files. */
  wasm?:
    | false
    | (BindingOptions & {
        outputPath: string;
        tool?: 'wasm-bindgen';
        rustTarget?: 'wasm32-unknown-unknown';
        /** Schedule existing targets or customize the inferred execution targets. */
        tasks?: BindingTasks | false;
        /** Opt in to Cargo and wasm-bindgen web output. */
        execution?: Pick<CargoOptions, 'features' | 'noDefaultFeatures'> & {
          profile?: 'dev' | 'release';
          localCache?: boolean;
        };
      });
  /** Opt in to one fixed, locally cacheable build selection per profile. */
  cacheBuilds?: CargoOptions;
  /** Stage selected native artifacts per profile. Builds run fresh by default. */
  stageBuilds?: Partial<Record<'dev' | 'release', StagedBuild>>;
}

export interface RustPluginOptions {
  workspaceManifests?: string[];
  /** Ignore caller rustc flags and wrappers during Cargo discovery only. */
  isolateDiscovery?: boolean;
  members?: Record<string, RustMemberOptions>;
  targetNames?: TargetNames;
}

function validateCache(cache: LocalCache, context: string) {
  fields(cache, context, ['sharedInputs', 'reviewedRegistry']);
  const review = cache.reviewedRegistry;
  if (
    review !== undefined &&
    (typeof review !== 'string' || !/^(?:inspect|[a-f0-9]{64})$/.test(review))
  )
    throw new Error(
      context +
        '.reviewedRegistry must be "inspect" or the reviewed SHA-256 digest.'
    );
}

function fields(value: unknown, context: string, allowed?: string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${context} must be an object`);
  }
  if (allowed) {
    for (const key of Object.keys(value)) {
      if (!allowed.includes(key))
        throw new Error(
          `Unknown option ${context}.${key}. Expected one of ${allowed.join(
            ', '
          )}`
        );
    }
  }
}

function validateName(value: unknown, context: string) {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`${context} must be a nonempty name`);
}

function validateBindingTasks(
  context: string,
  tasks: BindingTasks,
  python = false
) {
  fields(tasks, context + '.tasks', [
    ...Object.keys(nodeDefaults),
    'producer',
    ...(python ? ['producerProject'] : []),
  ]);
  for (const [key, value] of Object.entries(tasks)) {
    if (key === 'producerProject') {
      validateName(value, context + '.tasks.producerProject');
      if (!tasks.producer || /[\s:*?!^,[\]{}()]/.test(String(value)))
        throw new Error(
          `${context}.tasks.producerProject needs a literal Nx project name and producer.`
        );
      continue;
    }
    if (key !== 'producer' && value === false) continue;
    validateName(value, context + '.tasks.' + key);
    if (value === '__proto__' || /[\s:*?!^,]/.test(String(value))) {
      throw new Error(`${context}.tasks.${key} requires a literal target name`);
    }
  }
}

function validateTargets(
  context: string,
  targets: TargetNames,
  parent: TargetNames = {}
) {
  fields(targets, context, Object.keys(defaults));
  const names = new Set<string>();
  for (const [action, target] of Object.entries({
    ...defaults,
    ...parent,
    ...targets,
  })) {
    if (target === false) continue;
    validateName(target, `${context}.${action}`);
    if (target === '__proto__')
      throw new Error(`${context}.${action} must use a different target name`);
    if (names.has(target))
      throw new Error(
        `${context} maps multiple actions to ${target}. Choose distinct target names.`
      );
    names.add(target);
  }
}

// Nx graph identities and filesets use forward slashes even on Windows.
export function nxRelative(root: string, file: string) {
  return relative(root, file).split(sep).join('/');
}

export function inside(root: string, path: string): boolean {
  const part = relative(root, path);
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part);
}

export function manifestPath(
  root: string,
  file: string,
  filename: 'Cargo.toml' | 'package.json' | 'pyproject.toml' = 'Cargo.toml'
): string {
  validateName(file, 'Manifest path');
  if (
    isAbsolute(file) ||
    basename(file) !== filename ||
    !inside(root, resolve(root, file))
  ) {
    throw new Error(`${file}: use an Nx-root-relative path to ${filename}`);
  }
  let path: string;
  try {
    path = realpathSync(resolve(root, file));
  } catch (error) {
    throw new Error(
      `${file}: cannot resolve ${
        filename === 'Cargo.toml' ? 'Cargo manifest' : filename
      } (${error}). Check the path relative to the Nx root.`
    );
  }
  if (!inside(root, path) || basename(path) !== filename) {
    throw new Error(
      `${file} resolves to ${path}. Select a ${filename} inside the Nx root.`
    );
  }
  return path;
}

export function selectors(
  root: string,
  files: readonly string[],
  options: RustPluginOptions
) {
  fields(options, 'nx-rust', [
    'workspaceManifests',
    'isolateDiscovery',
    'members',
    'targetNames',
  ]);
  if (
    options.isolateDiscovery !== undefined &&
    typeof options.isolateDiscovery !== 'boolean'
  )
    throw new Error('nx-rust.isolateDiscovery must be a boolean');
  const { workspaceManifests, members = {}, targetNames = {} } = options;
  validateTargets('targetNames', targetNames);
  const candidates = new Map<string, string>();
  for (const file of [...files].sort()) {
    const path = manifestPath(root, file);
    if (!candidates.has(path)) candidates.set(path, file);
  }
  function selected(file: string) {
    const path = manifestPath(root, file);
    if (!candidates.has(path))
      throw new Error(
        `${file} is excluded. Check the Nx include and exclude filters.`
      );
    return path;
  }

  const roots = new Set<string>();
  if (workspaceManifests !== undefined) {
    if (!Array.isArray(workspaceManifests) || !workspaceManifests.length) {
      throw new Error(
        'Provide a nonempty workspaceManifests array or omit it for automatic discovery.'
      );
    }
    for (const file of workspaceManifests) {
      const path = selected(file);
      if (roots.has(path))
        throw new Error(`${file}: remove the duplicate workspace selector`);
      roots.add(path);
    }
  }

  fields(members, 'members');
  const overrides = new Map<string, RustMemberOptions>();
  for (const [file, member] of Object.entries(members)) {
    const path = selected(file);
    if (overrides.has(path))
      throw new Error(`${file}: remove the duplicate member selector`);
    fields(member, file, [
      'projectName',
      'enabled',
      'targetNames',
      'cacheBuilds',
      'stageBuilds',
      'nodeApi',
      'wasm',
      'python',
    ]);
    if (member.python !== undefined && member.python !== false) {
      const context = file + ' python';
      fields(member.python, context, [
        'pyproject',
        'semanticManifest',
        'consumers',
        'tasks',
      ]);
      const { pyproject, semanticManifest, consumers, tasks } = member.python;
      if (tasks !== undefined && tasks !== false)
        validateBindingTasks(context, tasks, true);
      validateName(pyproject, context + '.pyproject');
      if (semanticManifest !== undefined)
        validateName(semanticManifest, context + '.semanticManifest');
      if (consumers !== undefined) {
        if (
          !Array.isArray(consumers) ||
          new Set(consumers).size !== consumers.length
        )
          throw new Error(
            context + '.consumers requires distinct Nx project names'
          );
        for (const consumer of consumers)
          validateName(consumer, context + '.consumers');
      }
    }
    if (member.wasm !== undefined && member.wasm !== false) {
      const context = file + ' wasm';
      fields(member.wasm, context, [
        'packageJson',
        'semanticManifest',
        'outputPath',
        'tool',
        'rustTarget',
        'tasks',
        'execution',
      ]);
      const { packageJson, semanticManifest, outputPath, tool, rustTarget } =
        member.wasm;
      validateName(packageJson, context + '.packageJson');
      if (semanticManifest !== undefined)
        validateName(semanticManifest, context + '.semanticManifest');
      validateName(outputPath, context + '.outputPath');
      if (member.wasm.tasks !== undefined && member.wasm.tasks !== false)
        validateBindingTasks(context, member.wasm.tasks);
      if (member.wasm.execution !== undefined) {
        if (
          member.wasm.execution?.localCache !== undefined &&
          typeof member.wasm.execution.localCache !== 'boolean'
        )
          throw new Error(context + '.execution.localCache must be boolean.');
        fields(member.wasm.execution, context + '.execution', [
          'localCache',
          'profile',
          'features',
          'noDefaultFeatures',
        ]);
        if (member.wasm.tasks === false)
          throw new Error(`${context}.execution requires enabled WASM tasks.`);
      }
      if (tool !== undefined && tool !== 'wasm-bindgen')
        throw new Error(`${context}.tool must be wasm-bindgen.`);
      if (rustTarget !== undefined && rustTarget !== 'wasm32-unknown-unknown')
        throw new Error(
          `${context}.rustTarget must be wasm32-unknown-unknown.`
        );
    }
    if (member.nodeApi !== undefined && member.nodeApi !== false) {
      const context = file + ' nodeApi';
      fields(member.nodeApi, context, [
        'packageJson',
        'semanticManifest',
        'tasks',
        'native',
      ]);
      if (member.nodeApi.native !== undefined) {
        fields(member.nodeApi.native, context + '.native', [
          'outputPath',
          'addon',
          'declarations',
          'localStage',
          'localCache',
          'profile',
          'features',
          'noDefaultFeatures',
          'target',
        ]);
        const stage = member.nodeApi.native.localStage;
        const cache = member.nodeApi.native.localCache;
        if (cache !== undefined) {
          validateCache(cache, context + '.native.localCache');
          if (
            !cache.reviewedRegistry ||
            stage ||
            member.nodeApi.native.profile !== 'release'
          )
            throw new Error(
              context +
                '.native.localCache requires reviewedRegistry, profile release and no localStage.'
            );
        }
        if (stage !== undefined)
          fields(stage, context + '.native.localStage', [
            'outputPath',
            'sharedInputs',
            'targetName',
          ]);
      }
      validateName(member.nodeApi.packageJson, context + '.packageJson');
      if (member.nodeApi.tasks !== undefined)
        validateBindingTasks(context, member.nodeApi.tasks);
      if (member.nodeApi.semanticManifest !== undefined)
        validateName(
          member.nodeApi.semanticManifest,
          context + '.semanticManifest'
        );
    }
    if (member.stageBuilds !== undefined) {
      if (member.cacheBuilds !== undefined)
        throw new Error(`${file}: choose either stageBuilds or cacheBuilds.`);
      fields(member.stageBuilds, file + ' stageBuilds', ['dev', 'release']);
      if (!Object.keys(member.stageBuilds).length)
        throw new Error(`${file}: stageBuilds requires dev or release.`);
      for (const [profile, build] of Object.entries(member.stageBuilds)) {
        const context = file + ' stageBuilds.' + profile;
        fields(build, context, [
          'outputPath',
          'artifacts',
          'localCache',
          'features',
          'noDefaultFeatures',
          'target',
        ]);
        if (build.localCache !== undefined) {
          validateCache(build.localCache, context + '.localCache');
          if (
            build.localCache.reviewedRegistry &&
            (profile !== 'release' ||
              build.artifacts?.length !== 1 ||
              build.artifacts[0]?.kind !== 'rlib')
          )
            throw new Error(
              context +
                '.localCache.reviewedRegistry requires a single release rlib.'
            );
        }
        if (!Array.isArray(build.artifacts) || !build.artifacts.length)
          throw new Error(context + ' requires a nonempty artifacts list.');
        for (const artifact of build.artifacts) {
          fields(artifact, context + '.artifacts', ['name', 'kind']);
          if (!['bin', 'example', 'rlib', 'cdylib'].includes(artifact.kind))
            throw new Error(
              context + ' requires bin, example, rlib or cdylib kinds.'
            );
        }
      }
    }
    if (member.cacheBuilds !== undefined)
      fields(member.cacheBuilds, file + ' cacheBuilds', [
        'features',
        'noDefaultFeatures',
        'target',
      ]);
    if (member.enabled !== undefined && typeof member.enabled !== 'boolean')
      throw new Error(`${file}: enabled must be a boolean`);
    if (member.projectName !== undefined)
      validateName(member.projectName, `${file} projectName`);
    if (member.targetNames !== undefined)
      validateTargets(`${file} targetNames`, member.targetNames, targetNames);
    overrides.set(path, member);
  }
  return { candidates, roots, overrides };
}
