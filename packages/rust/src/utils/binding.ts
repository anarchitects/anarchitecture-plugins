import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CargoMember } from './cargo';
import type { discover } from './discovery';
import { validateOutputPath } from './native';
import { nxRelative, inside, manifestPath } from './options';
import { pythonMetadata } from './python';
import type { Owner } from './targets';

type Member = ReturnType<typeof discover>[number];

export function bindingMetadata(
  root: string,
  member: Member,
  ownerAt: (path: string) => Owner | undefined
) {
  const nodeApi = member.nodeApi
    ? resolveBinding(root, member.nodeApi, ownerAt, 'nodeApi')
    : undefined;
  const wasm = member.wasm
    ? resolveWasm(root, member, member.wasm, ownerAt)
    : undefined;
  if (nodeApi && wasm && member.nodeApi) {
    if (
      nodeApi.semantic.manifest !== wasm.semantic.manifest ||
      nodeApi.distribution.packageJson !== wasm.distribution.packageJson
    ) {
      throw new Error(
        `${member.file}: nodeApi and wasm must resolve to the same semanticManifest and packageJson. Align the owners or use separate members.`
      );
    }
    checkSharedDependencies(
      member.nodeApi.pkg,
      join(root, wasm.semantic.manifest),
      member.file
    );
    const native = member.nodeApi.options.native;
    const webPath = wasm.outputPath.normalize().toLowerCase();
    for (const output of [native?.outputPath, native?.localStage?.outputPath]) {
      if (typeof output !== 'string') continue;
      const nativePath = output.normalize().toLowerCase();
      if (inside(nativePath, webPath) || inside(webPath, nativePath))
        throw new Error(
          `${member.file}: nodeApi output ${output} overlaps wasm.outputPath ${wasm.outputPath}. Choose disjoint directories.`
        );
    }
  }
  const python = member.python
    ? pythonMetadata(
        root,
        member.python,
        ownerAt,
        bindingTarget(member.python.pkg, member.file, 'python', 'pyo3')
      )
    : undefined;
  return {
    ...(nodeApi && { nodeApi }),
    ...(wasm && { wasm }),
    ...(python && { python }),
  };
}

function resolveWasm(
  root: string,
  member: Member,
  binding: NonNullable<Member['wasm']>,
  ownerAt: (path: string) => Owner | undefined
) {
  const {
    outputPath,
    tool = 'wasm-bindgen',
    rustTarget = 'wasm32-unknown-unknown',
  } = binding.options;
  validateOutputPath(member.root, outputPath, 'wasm.outputPath');
  // The directory need not exist yet. Never follow a link out of the workspace.
  let directory = root;
  for (const part of outputPath.split('/')) {
    directory = join(directory, part);
    const stat = lstatSync(directory, { throwIfNoEntry: false });
    if (!stat) break;
    if (!stat.isDirectory())
      throw new Error(
        `${member.file}: wasm.outputPath crosses a file or symlink at ${directory}.`
      );
  }
  return {
    ...resolveBinding(root, binding, ownerAt, 'wasm'),
    tool,
    rustTarget,
    outputPath,
  };
}

// Cargo's unfiltered resolve graph contains both runtimes. Only accept the
// complementary conditions we can verify without probing a host toolchain.
function checkSharedDependencies(
  pkg: CargoMember,
  semantic: string,
  file: string
) {
  const web = 'cfg(target_arch = "wasm32")';
  const native = 'cfg(not(target_arch = "wasm32"))';
  for (const dep of pkg.dependencies) {
    if (!dep.normal) continue;
    const targets = dep.normalTargets;
    if (
      dep.manifest_path === semantic &&
      !targets.includes(null) &&
      !(targets.includes(web) && targets.includes(native))
    )
      throw new Error(
        `${file}: the shared semantic dependency ${dep.name} must be available to both native and wasm32 builds.`
      );
    const expected =
      dep.name === 'wasm-bindgen'
        ? web
        : dep.name === 'napi' || dep.name === 'napi-derive'
        ? native
        : undefined;
    if (expected && targets.some((target) => target !== expected))
      throw new Error(
        `${file}: declare ${dep.name} only under [target.'${expected}'.dependencies] for a shared binding or use separate members.`
      );
  }
}

function bindingTarget(
  pkg: CargoMember,
  file: string,
  kind: string,
  dependency: string
) {
  const targets = Array.isArray(pkg.targets)
    ? pkg.targets.filter(
        (target) =>
          Array.isArray(target?.kind) &&
          target.kind.includes('cdylib') &&
          Array.isArray(target.crate_types) &&
          target.crate_types.includes('cdylib')
      )
    : [];
  const target: unknown = targets[0]?.name;
  if (
    !Array.isArray(pkg.publish) ||
    pkg.publish.length !== 0 ||
    targets.length !== 1 ||
    typeof target !== 'string' ||
    !target.trim() ||
    !pkg.dependencies.some((dep) => dep.normal && dep.name === dependency)
  ) {
    throw new Error(
      `${file}: ${kind} requires publish = false, one cdylib library and a direct normal ${dependency} dependency. Check the binding manifest or remove ${kind}.`
    );
  }

  return target;
}

// Use the member snapshot after all Nx names are known. A dependency's
// resolved import name can differ from both its Cargo and Nx package names.
function resolveBinding(
  root: string,
  { pkg, options }: NonNullable<Member['nodeApi' | 'wasm']>,
  ownerAt: (path: string) => Owner | undefined,
  kind: 'nodeApi' | 'wasm'
) {
  const dependency = kind === 'nodeApi' ? 'napi' : 'wasm-bindgen';
  const file = nxRelative(root, pkg.manifest_path);
  const target = bindingTarget(pkg, file, kind, dependency);
  const local = pkg.dependencies.filter(
    (dep) => dep.normal && dep.source === null && dep.name !== dependency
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
      `${file}: select one direct local normal dependency inside the Nx root with ${kind}.semanticManifest (received ${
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
