import { existsSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { discover } from './discovery';
import { nxRelative, inside, manifestPath } from './options';
import type { Owner } from './targets';

type Binding = NonNullable<ReturnType<typeof discover>[number]['binding']>;

// Use the member snapshot after all Nx names are known. A dependency's
// resolved import name can differ from both its Cargo and Nx package names.
export function nodeApiMetadata(
  root: string,
  { pkg, options }: Binding,
  ownerAt: (path: string) => Owner | undefined
) {
  const file = nxRelative(root, pkg.manifest_path);
  const targets = Array.isArray(pkg.targets)
    ? pkg.targets.filter(
        (target) =>
          Array.isArray(target?.kind) &&
          target.kind.includes('cdylib') &&
          Array.isArray(target.crate_types) &&
          target.crate_types.includes('cdylib')
      )
    : [];
  const normal = pkg.dependencies.filter((dep) => dep.normal);
  const target: unknown = targets[0]?.name;
  if (
    !Array.isArray(pkg.publish) ||
    pkg.publish.length !== 0 ||
    targets.length !== 1 ||
    typeof target !== 'string' ||
    !target.trim() ||
    !normal.some((dep) => dep.name === 'napi')
  ) {
    throw new Error(
      `${file}: nodeApi requires publish = false, one cdylib library and a direct normal napi dependency. Check the binding manifest or remove nodeApi.`
    );
  }

  const local = normal.filter(
    (dep) => dep.source === null && dep.name !== 'napi'
  );
  const selected =
    options.semanticManifest && manifestPath(root, options.semanticManifest);
  const matches = selected
    ? local.filter((dep) => dep.manifest_path === selected)
    : local;
  if (matches.length !== 1 || !inside(root, matches[0].manifest_path)) {
    const choices = local
      .map((dep) => nxRelative(root, dep.manifest_path))
      .sort();
    throw new Error(
      `${file}: select one direct local normal dependency inside the Nx root with nodeApi.semanticManifest (received ${
        options.semanticManifest ?? 'no selection'
      }, candidates: ${choices.join(', ') || 'none'}).`
    );
  }
  const [semantic] = matches;
  const manifest = nxRelative(root, semantic.manifest_path);
  const crate = ownerAt(dirname(manifest));
  if (!crate) {
    throw new Error(
      `${file}: include ${manifest} or declare its explicit Nx project.`
    );
  }

  const packageJson = nxRelative(
    root,
    manifestPath(root, options.packageJson, 'package.json')
  );
  const directory = dirname(packageJson);
  const config = join(root, directory, 'project.json');
  if (existsSync(config) && !inside(root, realpathSync(config))) {
    throw new Error(
      `${file}: ${config} points outside the Nx root. Use a project inside the workspace.`
    );
  }
  const distribution = ownerAt(directory);
  if (
    typeof distribution?.packageName !== 'string' ||
    !distribution.packageName.trim()
  ) {
    throw new Error(`${file}: declare the npm package name in ${packageJson}.`);
  }
  if (
    typeof distribution.project !== 'string' ||
    !distribution.project.trim() ||
    distribution.project === ownerAt(dirname(file))?.project ||
    (distribution.project === crate.project && directory !== dirname(manifest))
  ) {
    throw new Error(
      `${file}: ${packageJson} claims ${distribution.project}. Give the distribution a distinct Nx project name and keep the binding at its own root.`
    );
  }
  return {
    target,
    semantic: {
      manifest,
      packageName: semantic.name,
      dependencyName: semantic.dependencyName,
      ...(semantic.alias && { alias: semantic.alias }),
      project: crate.project,
    },
    distribution: {
      packageJson,
      packageName: distribution.packageName,
      project: distribution.project,
    },
  };
}
