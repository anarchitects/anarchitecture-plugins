import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parse } from 'smol-toml';
import { discoveryEnvironment, locateWorkspace, readWorkspace } from './cargo';
import { buildSelection } from './cache';
import {
  defaults,
  nxRelative,
  inside,
  selectors,
  type RustPluginOptions,
} from './options';

function exclusions(manifest: string): string[] {
  let workspace;
  try {
    workspace = parse(readFileSync(manifest, 'utf8')).workspace;
  } catch (error) {
    throw new Error(
      `${manifest}: cannot read workspace exclusions (${error}). Check the workspace TOML.`
    );
  }
  if (
    !workspace ||
    typeof workspace !== 'object' ||
    !('exclude' in workspace) ||
    !Array.isArray(workspace.exclude)
  )
    return [];
  return workspace.exclude.map((path) =>
    resolve(dirname(manifest), String(path))
  );
}

export function discover(
  root: string,
  files: readonly string[],
  options: RustPluginOptions
) {
  const { candidates, roots, overrides } = selectors(root, files, options);
  const env = discoveryEnvironment(options.isolateDiscovery);
  // One invocation owns one snapshot. Never retain resolution across graph rebuilds.
  const visited = new Set<string>();
  const members = new Set<string>();
  const excluded: string[] = [];
  const projects = [];

  // Visit parents before nested candidates so Cargo, not directory layout,
  // determines membership. An explicit list also isolates unrelated workspaces.
  const seeds = roots.size
    ? [...roots]
    : [...candidates.keys()].sort((a, b) => a.length - b.length);
  for (const seed of seeds) {
    if (
      !roots.size &&
      (members.has(seed) || excluded.some((dir) => inside(dir, seed)))
    )
      continue;
    const manifest = locateWorkspace(seed, env);
    if (!inside(root, manifest)) {
      throw new Error(
        `${seed}: workspace ${manifest} is outside the Nx root. Adjust the registration filters.`
      );
    }
    if (roots.size && seed !== manifest) {
      throw new Error(
        `${seed} is a member. Select the workspace root ${manifest} instead.`
      );
    }
    if (visited.has(manifest))
      throw new Error(
        `${seed} is not a member of ${manifest}. Fix workspace membership or exclude it.`
      );
    visited.add(manifest);
    const workspace = readWorkspace(manifest, env);
    // A filtered member can have an explicit Nx owner without exposing its
    // transitive Cargo graph. Do not rely on that graph for cache inputs.
    const inferred = new Map(
      workspace
        .filter(
          (pkg) =>
            candidates.has(pkg.manifest_path) &&
            overrides.get(pkg.manifest_path)?.enabled !== false
        )
        .map((pkg) => [pkg.id, pkg])
    );
    if (!roots.size) excluded.push(...exclusions(manifest));
    for (const pkg of workspace) {
      const path = pkg.manifest_path;
      if (members.has(path) || !inside(root, path)) {
        throw new Error(
          `${manifest}: duplicate or out-of-root member ${path}. Check workspace membership.`
        );
      }
      members.add(path);
      const file = candidates.get(path);
      const member = overrides.get(path);
      if (!file || member?.enabled === false) continue;
      const local = pkg.dependencies.filter((dep) => dep.source === null);
      const dependencies = (includeDev: boolean) =>
        [
          ...new Set(
            local
              .filter((dep) => includeDev || !dep.devOnly)
              .map((dep) => nxRelative(root, dep.manifest_path))
          ),
        ].sort();
      const external = pkg.dependencies
        .filter((dep) => dep.source !== null)
        .map((dep) => `${dep.name}@${dep.version}`);
      projects.push({
        file,
        root: nxRelative(root, dirname(path)) || '.',
        projectName: member?.projectName,
        cwd: dirname(manifest),
        staging: member?.stageBuilds && {
          pkg,
          profiles: member.stageBuilds,
        },
        nodeApi: member?.nodeApi ? { pkg, options: member.nodeApi } : undefined,
        python: member?.python
          ? { pkg, options: member.python, inferred }
          : undefined,
        wasm: member?.wasm ? { pkg, options: member.wasm } : undefined,
        selection:
          member?.cacheBuilds &&
          buildSelection(pkg, inferred, member.cacheBuilds, dirname(manifest)),
        targetNames: {
          ...defaults,
          ...options.targetNames,
          ...member?.targetNames,
        },
        buildDependencies: dependencies(false),
        cargo: {
          packageName: pkg.name,
          packageVersion: pkg.version,
          workspaceManifest: nxRelative(root, manifest),
          defaultMember: pkg.defaultMember,
          localDependencies: dependencies(true),
          externalDependencies: [...new Set(external)].sort(),
        },
      });
    }
    if (seed !== manifest && !members.has(seed)) {
      throw new Error(
        `${seed}: missing from ${manifest}. Check Cargo workspace membership.`
      );
    }
  }
  for (const path of overrides.keys()) {
    if (!members.has(path))
      throw new Error(
        `${path}: no selected Cargo member. Update the members mapping.`
      );
  }
  return projects;
}
