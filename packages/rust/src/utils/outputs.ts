import type {
  CreateDependenciesContext,
  TargetConfiguration,
} from '@nx/devkit';
import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { stageTargets } from './native';
import { cachePolicy } from './cache';
import { inside, type Action } from './options';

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

function* outputRoots(
  root: string,
  project: string,
  name: string,
  task: TargetConfiguration
) {
  for (const claim of task.outputs ?? []) {
    if (claim.startsWith('!')) continue;
    const variants = claim.includes('{options.')
      ? [{}, ...Object.values(task.configurations ?? {})]
      : [{}];
    for (const variant of variants) {
      const options = { ...task.options, ...variant };
      const expanded = claim
        .replace(/\{options\.(\w+)\}/g, (token, k) => options[k] ?? token)
        .replaceAll('{workspaceRoot}', () => root)
        .replaceAll('{projectRoot}', () => join(root, project))
        .replaceAll('{projectName}', () => name);
      const prefix = expanded.split(/[?*[{]/, 1)[0];
      const path = resolve(
        root,
        prefix === expanded || prefix.endsWith('/') ? prefix : dirname(prefix)
      );
      yield { claim, path };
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
        task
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
  return (source: string, target: string, action: Action) => {
    const project = projects[source];
    const resolved = project.targets?.[target];
    const metadata = project.metadata;
    const native = metadata?.nxRust?.nodeTasks?.native;
    if (native?.build === target) {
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
        if (
          !task ||
          task.executor !== policy.executor ||
          task.cache !== policy.cache ||
          !isDeepStrictEqual(task.inputs, policy.inputs) ||
          !isDeepStrictEqual(task.outputs, policy.outputs) ||
          !isDeepStrictEqual(task.dependsOn ?? [], policy.dependsOn ?? []) ||
          Object.keys(task.options ?? {}).length ||
          Object.keys(task.configurations ?? {}).length
        )
          throw new Error(
            source +
              ':' +
              key +
              ' requires the fixed localStage policy. Check targetDefaults and competing plugins.'
          );
        if (policy.cache) {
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
  };
}
