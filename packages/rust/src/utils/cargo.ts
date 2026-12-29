import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join } from 'node:path';

export interface CargoPackage {
  id: string;
  name: string;
  version: string;
  manifest_path: string;
  source: string | null;
  targets?: unknown;
  publish?: unknown;
}

export interface CargoMember extends CargoPackage {
  defaultMember: boolean;
  dependencies: (CargoPackage & {
    devOnly: boolean;
    normal: boolean;
    normalTargets: (string | null)[];
    dependencyName: string;
    alias?: string;
  })[];
}

const compilerOverrides = new Set([
  'RUSTFLAGS',
  'CARGO_ENCODED_RUSTFLAGS',
  'RUSTC_WRAPPER',
  'RUSTC_WORKSPACE_WRAPPER',
]);

export function discoveryEnvironment(isolate = false): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CARGO_NET_OFFLINE: 'true',
    RUSTUP_AUTO_INSTALL: '0',
  };
  if (isolate) {
    // Windows environment keys are case-insensitive, including in child processes.
    for (const key of Object.keys(env)) {
      const name = process.platform === 'win32' ? key.toUpperCase() : key;
      if (compilerOverrides.has(name)) delete env[key];
    }
  }
  return env;
}

function cargo(
  manifest: string,
  env: NodeJS.ProcessEnv,
  command: string,
  ...args: string[]
): string {
  const result = spawnSync(
    'cargo',
    [command, '--frozen', '--manifest-path', manifest, ...args],
    {
      cwd: dirname(manifest),
      encoding: 'utf8',
      env,
      timeout: 60_000,
      maxBuffer: 64 * 1024 * 1024,
    }
  );
  if (result.error || result.status !== 0) {
    const cause =
      result.error?.message ||
      result.stderr.trim() ||
      result.signal ||
      `exit ${result.status}`;
    throw new Error(
      `${manifest}: cargo ${command} failed (${cause}). Check Cargo and rustc on PATH, fix the manifest, and provision dependencies and an up-to-date Cargo.lock separately.`
    );
  }
  return result.stdout.trim();
}

export function locateWorkspace(
  manifest: string,
  env: NodeJS.ProcessEnv
): string {
  const path = cargo(
    manifest,
    env,
    'locate-project',
    '--workspace',
    '--message-format',
    'plain'
  );
  if (
    !isAbsolute(path) ||
    basename(path) !== 'Cargo.toml' ||
    !existsSync(path)
  ) {
    throw new Error(
      `${manifest}: invalid Cargo workspace path "${path}". Check cargo locate-project --workspace.`
    );
  }
  return realpathSync(path);
}

function check(condition: unknown, detail: string): asserts condition {
  if (!condition) throw new Error(detail);
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function supportedCondition(entry: unknown) {
  return (
    object(entry) &&
    (entry.kind === null || entry.kind === 'build' || entry.kind === 'dev') &&
    (entry.target === null || nonempty(entry.target))
  );
}

// Join opaque package IDs before projecting paths. Names and aliases are not IDs.
function parseWorkspace(data: unknown, manifest: string): CargoMember[] {
  check(
    object(data) && data.version === 1,
    'expected metadata format version 1'
  );
  check(
    nonempty(data.workspace_root) &&
      isAbsolute(data.workspace_root) &&
      realpathSync(join(data.workspace_root, 'Cargo.toml')) === manifest,
    'unexpected workspace root'
  );
  check(Array.isArray(data.packages), 'missing packages');
  const packages = new Map<string, CargoPackage>();
  const paths = new Map<string, string>();
  type LocalDependency = { path: string; alias?: string };
  const declaredPaths = new Map<string, LocalDependency[]>();
  for (const pkg of data.packages) {
    check(
      object(pkg) &&
        nonempty(pkg.id) &&
        nonempty(pkg.name) &&
        nonempty(pkg.version) &&
        Array.isArray(pkg.dependencies) &&
        nonempty(pkg.manifest_path) &&
        isAbsolute(pkg.manifest_path) &&
        basename(pkg.manifest_path) === 'Cargo.toml' &&
        (pkg.source === null || nonempty(pkg.source)),
      'invalid package'
    );
    const path =
      pkg.source === null ? realpathSync(pkg.manifest_path) : pkg.manifest_path;
    check(
      !packages.has(pkg.id),
      `duplicate package ID ${pkg.id} at ${
        packages.get(pkg.id)?.manifest_path
      } and ${path}`
    );
    if (pkg.source === null) {
      check(
        !paths.has(path),
        `${path} claimed by both ${paths.get(path)} and ${
          pkg.id
        }. Use distinct crate roots`
      );
      paths.set(path, pkg.id);
      const local: LocalDependency[] = [];
      for (const dep of pkg.dependencies) {
        check(object(dep), `invalid dependency in ${path}`);
        if (dep.path === undefined && nonempty(dep.source)) continue;
        check(
          nonempty(dep.path) && isAbsolute(dep.path),
          `invalid dependency path in ${path}`
        );
        local.push({
          path: dep.path,
          alias:
            dep.kind === null && nonempty(dep.rename) ? dep.rename : undefined,
        });
      }
      declaredPaths.set(pkg.id, local);
    }
    packages.set(pkg.id, {
      id: pkg.id,
      name: pkg.name,
      version: pkg.version,
      manifest_path: path,
      source: pkg.source,
      targets: pkg.targets,
      publish: pkg.publish,
    });
  }

  const members = new Set<string>();
  check(
    Array.isArray(data.workspace_members) && data.workspace_members.length,
    'missing workspace members'
  );
  for (const id of data.workspace_members) {
    check(
      packages.get(id)?.source === null && !members.has(id),
      'unknown or duplicate workspace member'
    );
    members.add(id);
  }
  check(
    Array.isArray(data.workspace_default_members) &&
      data.workspace_default_members.every((id) => members.has(id)),
    'invalid default members'
  );

  const defaults = new Set(data.workspace_default_members);
  const dependencies = new Map<string, CargoMember['dependencies']>();
  check(
    object(data.resolve) && Array.isArray(data.resolve.nodes),
    'missing dependency resolution'
  );
  for (const node of data.resolve.nodes) {
    check(
      object(node) &&
        nonempty(node.id) &&
        packages.has(node.id) &&
        !dependencies.has(node.id) &&
        Array.isArray(node.deps),
      'invalid resolution node'
    );
    const resolved: CargoMember['dependencies'] = node.deps.map((dep) => {
      const pkg = object(dep) && nonempty(dep.pkg) && packages.get(dep.pkg);
      check(pkg, `unresolved dependency of ${node.id}`);
      check(
        nonempty(dep.name) &&
          Array.isArray(dep.dep_kinds) &&
          dep.dep_kinds.length &&
          dep.dep_kinds.every(supportedCondition),
        `missing or unsupported dependency conditions for ${node.id} -> ${pkg.id}`
      );
      const normalTargets = dep.dep_kinds
        .filter((condition) => condition.kind === null)
        .map((condition) => condition.target);
      return {
        ...pkg,
        dependencyName: dep.name,
        normal: normalTargets.length > 0,
        normalTargets,
        devOnly: dep.dep_kinds.every((condition) => condition.kind === 'dev'),
      };
    });
    const ids = new Set(resolved.map((pkg) => pkg.id));
    check(
      Array.isArray(node.dependencies) &&
        node.dependencies.every((id) => ids.has(id)) &&
        new Set(node.dependencies).size === ids.size,
      `inconsistent dependency IDs for ${node.id}`
    );
    if (members.has(node.id)) {
      for (const declaration of declaredPaths.get(node.id) ?? []) {
        const path = realpathSync(join(declaration.path, 'Cargo.toml'));
        const id = paths.get(path);
        check(
          id && ids.has(id),
          `${node.id} has unresolved local dependency ${path}`
        );
        // Cargo normalizes hyphens in resolve.nodes[].deps[].name. Keep
        // the original manifest spelling too, including inherited aliases.
        const alias = declaration.alias;
        if (alias) {
          const edge = resolved.find(
            (dep) =>
              dep.id === id &&
              dep.normal &&
              dep.dependencyName === alias.replaceAll('-', '_')
          );
          if (edge) edge.alias = alias;
        }
      }
    }
    dependencies.set(node.id, resolved);
  }
  check(dependencies.size === packages.size, 'incomplete resolution');
  return [...members].map((id) => {
    const pkg = packages.get(id);
    const deps = dependencies.get(id);
    check(pkg && deps, 'missing member resolution');
    return { ...pkg, defaultMember: defaults.has(id), dependencies: deps };
  });
}

export function readWorkspace(
  manifest: string,
  env: NodeJS.ProcessEnv
): CargoMember[] {
  if (!existsSync(join(dirname(manifest), 'Cargo.lock'))) {
    throw new Error(
      `${manifest}: missing Cargo.lock. Generate the workspace lockfile separately before discovery.`
    );
  }
  const output = cargo(
    manifest,
    env,
    'metadata',
    '--format-version',
    '1',
    '--all-features'
  );
  try {
    return parseWorkspace(JSON.parse(output), manifest);
  } catch (error) {
    throw new Error(
      `${manifest}: invalid Cargo metadata (${error}). Check cargo metadata --frozen --format-version 1 --all-features with the supported toolchain.`
    );
  }
}
