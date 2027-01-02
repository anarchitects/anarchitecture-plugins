import type { StagePlan } from './staged-build';
import type {
  CreateDependenciesContext,
  TargetConfiguration,
} from '@nx/devkit';
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  localCacheTargets,
  type CompilePlan,
  type WasmCachePlan,
} from './local-policy';
import { stageTargets } from './native';
import { cachePolicy } from './cache';
import { inside, name, type Action } from './options';

export function checkDestination(root: string, destination: string) {
  if (!inside(root, destination) || !relative(root, destination))
    throw new Error(`Invalid nx-rust output ${destination}`);
  for (let path = destination; relative(root, path); path = dirname(path)) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (path === destination ? !stat.isFile() : !stat.isDirectory()))
      throw new Error(
        `Unexpected file type or symlink at ${path}. Use a dedicated nx-rust output path.`
      );
  }
}

// Resolve existing directory links even if the final file is still absent.
function physicalPath(path: string): string {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat) return realpathSync(path);
  if (dirname(path) === path) return path;
  return join(physicalPath(dirname(path)), basename(path));
}

// Nx reads nested options, but Vitest targets can store the entire dotted
// name as a literal key. Keep the static prefix when the two disagree.
function outputOption(options: Record<string, unknown>, key: string) {
  const literal = Object.hasOwn(options, key) ? options[key] : undefined;
  let value: unknown = options;
  for (const part of key.split('.')) {
    if (!value || typeof value !== 'object' || !Object.hasOwn(value, part)) {
      value = literal;
      break;
    }
    value = (value as Record<string, unknown>)[part];
  }
  if (literal !== undefined && literal !== value) return undefined;
  return typeof value === 'string' && value.trim() ? value : undefined;
}

// Nx's optional report template (for example ESLint) has two flat
// alternatives relative to the command's cwd. An unset report contributes
// no output to restore. Keep unknown expressions and invalid values broad.
function reportOutput(claim: string, options: Record<string, unknown>) {
  const keys =
    /^\{options\.([\w-]+) \?\? \.\}\/\{options\.([\w-]+) \?\? options\.([\w-]+)\}$/.exec(
      claim
    );
  if (!keys) return claim;
  const read = (key: string) => {
    const value = Object.hasOwn(options, key) ? options[key] : undefined;
    return value === '' ? undefined : value;
  };
  const cwd = read(keys[1]) ?? '.';
  const file = read(keys[2]) ?? read(keys[3]);
  if (file == null) return undefined;
  if (
    typeof cwd !== 'string' ||
    typeof file !== 'string' ||
    !cwd.trim() ||
    !file.trim() ||
    /[{}]/.test(cwd + file)
  )
    return claim;
  return cwd + '/' + file;
}

function* outputRoots(
  root: string,
  project: string,
  name: string,
  task: TargetConfiguration,
  omitUnsetReports = false
) {
  for (const claim of task.outputs ?? []) {
    if (claim.startsWith('!')) continue;
    const variants = claim.includes('{options.')
      ? [{}, ...Object.values(task.configurations ?? {})]
      : [{}];
    for (const variant of variants) {
      const options = { ...task.options, ...variant };
      const output = omitUnsetReports ? reportOutput(claim, options) : claim;
      if (output === undefined) continue;
      const expanded = output
        .replace(
          /\{options\.(\w+(?:\.\w+)*)\}/g,
          (token, key) => outputOption(options, key) ?? token
        )
        .replaceAll('{workspaceRoot}', () => root)
        .replaceAll('{projectRoot}', () => join(root, project))
        .replaceAll('{projectName}', () => name);
      const prefix = expanded.split(/[?*[{]/, 1)[0];
      const path = resolve(
        root,
        prefix === expanded || prefix.endsWith('/') ? prefix : dirname(prefix)
      );
      yield { claim, path, literal: prefix === expanded };
    }
  }
}

// Compare static prefixes, including directory and glob claims by other
// projects. Nx can restore files without calling the executor.
function claimsFor(context: CreateDependenciesContext) {
  const root = realpathSync(context.workspaceRoot);
  const claims = [];
  for (const [other, owner] of Object.entries(context.projects)) {
    for (const [key, task] of Object.entries(owner.targets ?? {})) {
      for (const { claim, path } of outputRoots(
        root,
        owner.root,
        other,
        task,
        true
      )) {
        claims.push({
          other,
          key,
          claim,
          base: physicalPath(path).normalize().toLowerCase(),
        });
      }
    }
  }
  return claims;
}

function changedPolicy(
  actual: TargetConfiguration | undefined,
  policy: TargetConfiguration
) {
  return (
    !actual ||
    actual.executor !== policy.executor ||
    actual.cache !== policy.cache ||
    !isDeepStrictEqual(actual.inputs, policy.inputs) ||
    !isDeepStrictEqual(actual.outputs, policy.outputs) ||
    !isDeepStrictEqual(actual.dependsOn ?? [], policy.dependsOn ?? []) ||
    !isDeepStrictEqual(actual.options ?? {}, policy.options ?? {}) ||
    Object.keys(actual.configurations ?? {}).length
  );
}

export function outputValidator(context: CreateDependenciesContext) {
  const { projects } = context;
  const root = realpathSync(context.workspaceRoot);
  let claims: ReturnType<typeof claimsFor> | undefined;
  function checkClaim(source: string, target: string, path: string) {
    claims ??= claimsFor(context);
    const canonical = path.normalize().toLowerCase();
    for (const { other, key, claim, base } of claims) {
      if (other === source && key === target) continue;
      if (inside(base, canonical) || inside(canonical, base))
        throw new Error(
          `${source}:${target} output ${relative(
            root,
            path
          )} overlaps ${other}:${key} (${claim}). Assign disjoint outputs or disable staging.`
        );
    }
  }
  function checkLocalCache(source: string, plan: WasmCachePlan | CompilePlan) {
    const project = projects[source];
    for (const [key, policy] of Object.entries(localCacheTargets(plan))) {
      const actual = project.targets?.[key];
      if (changedPolicy(actual, policy))
        throw new Error(
          source +
            ':' +
            key +
            ' requires the fixed ' +
            ('addon' in plan
              ? 'nodeApi.native'
              : 'sharedInputs' in plan
              ? 'stageBuilds'
              : 'WASM') +
            ' localCache policy. Check targetDefaults and competing plugins.'
        );
      for (const { path } of outputRoots(root, project.root, source, policy)) {
        checkDestination(root, join(path, 'file'));
        checkClaim(source, key, path);
      }
    }
  }
  function checkWheel(source: string, target: string) {
    const project = projects[source];
    const task = project.targets?.[target];
    const outputs = task && [...outputRoots(root, project.root, source, task)];
    if (
      !task ||
      (!task.executor && !task.command) ||
      task.continuous ||
      task.executor === 'nx:noop' ||
      task.executor === `${name}:cargo` ||
      task.outputs?.length !== 1 ||
      outputs?.length !== 1 ||
      !outputs[0].literal
    ) {
      throw new Error(
        `${source}:${target} must be a wheel producer with one declared output directory. Check python.tasks.producer.`
      );
    }
    const directory = outputs[0].path;
    if (
      Object.values(projects).some(({ root: path }) =>
        inside(directory, resolve(root, path))
      )
    )
      throw new Error(
        `${source}:${target} wheel output contains a project root. Use a dedicated directory.`
      );
    checkDestination(root, join(directory, 'file'));
    checkClaim(source, target, directory);
  }
  function checkWasm(source: string, target: string, outputPath: string) {
    const project = projects[source];
    const task = project.targets?.[target];
    const directory = resolve(root, outputPath);
    const plan: WasmCachePlan | undefined =
      project.metadata?.nxRust?.wasmTasks?.execution?.cache;
    if (plan) {
      if (plan.build !== target || plan.outputPath !== outputPath)
        throw new Error('Inconsistent WASM cache ownership.');
      checkLocalCache(source, plan);
      return;
    }
    if (
      !task ||
      task.cache ||
      (!task.executor && !task.command) ||
      (task.executor === `${name}:cargo` &&
        project.metadata?.nxRust?.wasmTasks?.execution?.build !== target) ||
      task.executor === 'nx:noop' ||
      task.outputs?.length !== 1 ||
      task.outputs[0].startsWith('!') ||
      [...outputRoots(root, project.root, source, task)].some(
        ({ path, literal }) => !literal || path !== directory
      )
    ) {
      throw new Error(
        `${source}:${target} must be an uncached producer with a single output at ${outputPath}. Check wasm.tasks.producer and wasm.outputPath.`
      );
    }
    checkClaim(source, target, directory);
  }
  function checkOutputs(source: string, target: string, action: Action) {
    const project = projects[source];
    const resolved = project.targets?.[target];
    const metadata = project.metadata;
    const staged = metadata?.nxRust?.staged;
    if (staged && Object.hasOwn(staged, target)) {
      const plan: StagePlan = staged[target];
      if ('sharedInputs' in plan) {
        if (target !== plan.build + '-compile')
          throw new Error('Inconsistent stageBuilds cache ownership.');
        return checkLocalCache(source, plan);
      }
      if (
        resolved?.cache !== false ||
        !isDeepStrictEqual(resolved.outputs, [
          '{workspaceRoot}/' + plan.outputPath,
        ]) ||
        !isDeepStrictEqual(resolved.options, plan.options) ||
        Object.keys(resolved.configurations ?? {}).length
      )
        throw new Error(
          `${source}:${target} requires fixed stageBuilds options, declared outputs and cache: false. Check targetDefaults.`
        );
      const directory = resolve(root, plan.outputPath);
      checkDestination(root, join(directory, plan.artifacts[0].file));
      checkClaim(source, target, directory);
      return;
    }
    const native = metadata?.nxRust?.nodeTasks?.native;
    if (native?.build === target) {
      if (native.cache) {
        if (target !== native.cache.build + '-compile')
          throw new Error('Inconsistent native cache ownership.');
        return checkLocalCache(source, native.cache);
      }
      if (
        resolved?.cache ||
        !isDeepStrictEqual(resolved?.outputs, [
          '{workspaceRoot}/' + native.outputPath,
        ])
      ) {
        throw new Error(
          `${source}:${target} requires the declared native output directory and cache: false. Narrow targetDefaults.`
        );
      }
      const directory = resolve(root, native.outputPath);
      checkDestination(root, join(directory, native.addon));
      checkClaim(source, target, directory);
      for (const [key, policy] of Object.entries(stageTargets(native))) {
        const task = project.targets?.[key];
        if (changedPolicy(task, policy))
          throw new Error(
            source +
              ':' +
              key +
              ' requires the fixed localStage policy. Check targetDefaults and competing plugins.'
          );
        if (policy.outputs?.length) {
          const output = resolve(root, native.stage.outputPath);
          checkDestination(root, join(output, native.addon));
          checkClaim(source, key, output);
        }
      }
      return;
    }
    if (!metadata?.nxRust?.selection)
      throw new Error('Missing cacheBuilds metadata');
    const policy = cachePolicy(
      metadata.nxRust.selection,
      action,
      metadata.cargo.workspaceManifest
    );
    if (
      !resolved ||
      resolved.cache !== policy.cache ||
      !isDeepStrictEqual(resolved.inputs, policy.inputs) ||
      !isDeepStrictEqual(resolved.outputs, policy.outputs) ||
      !isDeepStrictEqual(resolved.options ?? {}, policy.options) ||
      Object.keys(resolved.configurations ?? {}).length
    ) {
      throw new Error(
        `${source}:${target}: cacheBuilds requires fixed inputs, outputs and options. Narrow targetDefaults or define an explicit target.`
      );
    }
    for (const output of policy.outputs) {
      const path = resolve(
        root,
        output.replace('{projectRoot}', () => project.root)
      );
      checkDestination(root, path);
      checkClaim(source, target, path);
    }
  }
  return { checkOutputs, checkWasm, checkWheel };
}
