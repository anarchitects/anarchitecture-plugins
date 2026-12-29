import type { TargetConfiguration } from '@nx/devkit';
import { createHash } from 'node:crypto';
import { dirname, join, posix } from 'node:path';
import type { CargoMember } from './cargo';
import { validateBuildOptions, type CargoOptions } from './command';
import { inside, name, type Action } from './options';
import { artifactName, cacheableHost, rustHost, type Host } from './host';
import { packageIdentity } from './native';
import type { Artifact } from './artifacts';

export interface BuildSelection {
  host: Host;
  packageId: string;
  artifacts: Artifact[];
  options: CargoOptions;
}

// Cargo can run build scripts and proc macros even in a dependency. Only
// admit a closed set of local crates, including optional and dev edges.
export function buildSelection(
  member: CargoMember,
  workspace: ReadonlyMap<string, CargoMember>,
  options: CargoOptions,
  cwd: string
): BuildSelection {
  validateBuildOptions(options);
  const host = rustHost(cwd, options.target);
  const artifacts: Artifact[] = [];
  const pending = new Set([member]);
  for (const pkg of pending) {
    const failure = (reason: string) =>
      new Error(
        `${pkg.manifest_path}: ${reason}. Remove cacheBuilds from ${member.name} or use an explicit build.`
      );
    for (const dep of pkg.dependencies) {
      const local = workspace.get(dep.id);
      if (!local)
        throw failure('Caching requires inferred workspace-only dependencies');
      pending.add(local);
    }
    if (!Array.isArray(pkg.targets) || !pkg.targets.length)
      throw failure('Missing Cargo targets');
    for (const target of pkg.targets) {
      const kind = target.kind?.[0];
      if (['example', 'test', 'bench'].includes(kind)) continue;
      const root = dirname(pkg.manifest_path);
      if (
        typeof target.src_path !== 'string' ||
        !inside(root, target.src_path) ||
        ['dist', 'target'].some((dir) =>
          inside(join(root, dir), target.src_path)
        )
      )
        throw failure(
          'Cached target sources must belong to the crate outside dist and target'
        );
      if (
        !['bin', 'lib', 'rlib'].includes(kind) ||
        target.crate_types?.length !== 1 ||
        !['bin', 'lib', 'rlib'].includes(target.crate_types[0]) ||
        typeof target.name !== 'string' ||
        !/^[a-zA-Z0-9_-]+$/.test(target.name) ||
        target['required-features']?.length
      ) {
        throw failure(
          'Only unconditional binaries and Rust libraries can be cached'
        );
      }
      if (member === pkg)
        artifacts.push({
          name: target.name,
          kind: target.crate_types[0],
          file: artifactName(host, target.name, kind === 'bin' ? 'bin' : 'lib'),
        });
    }
  }
  const files = artifacts.map((a) => a.file);
  if (
    !files.length ||
    new Set(files.map((f) => f.toLowerCase())).size !== files.length
  )
    throw new Error(
      `${member.name}: expected distinct Cargo artifacts for cacheBuilds.`
    );
  return {
    artifacts: artifacts.sort((a, b) => a.file.localeCompare(b.file)),
    host,
    packageId: packageIdentity(member.id),
    options,
  };
}

export function buildDirectory(
  action: Action,
  options: CargoOptions,
  host: Host
) {
  const { features, noDefaultFeatures } = validateBuildOptions(options);
  const variant =
    !features.length && !noDefaultFeatures
      ? 'default'
      : createHash('sha256')
          .update(JSON.stringify([features, noDefaultFeatures]))
          .digest('hex');
  return posix.join(
    'dist/nx-rust',
    host,
    action === 'build' ? 'dev' : 'release',
    variant
  );
}

export function cachePolicy(
  selection: BuildSelection,
  action: Action,
  workspaceManifest: string
): Required<
  Pick<
    TargetConfiguration<CargoOptions>,
    'inputs' | 'outputs' | 'options' | 'cache'
  >
> {
  const { artifacts, options, host } = selection;
  const directory = buildDirectory(action, options, host);
  const cache = cacheableHost(host);
  const workspace = posix.dirname(workspaceManifest);
  const encoded = Buffer.from(workspace).toString('base64url');
  const inputs: TargetConfiguration['inputs'] = [
    '{workspaceRoot}/nx.json',
    ...['Cargo.toml', 'Cargo.lock', '.cargo/config*', 'rust-toolchain*'].map(
      (file) => ({
        fileset: '{workspaceRoot}/' + posix.join(workspace, file),
        includeIgnored: true,
      })
    ),
    // Nx assigns nested projects their own files. Do not rely on a consumer's
    // "default" input, which can omit Rust sources and transitive dependencies.
    ...[false, true].flatMap((dependencies) =>
      [
        '{projectRoot}/**/*',
        '!{projectRoot}/dist/**/*',
        '!{projectRoot}/target/**/*',
      ].map((fileset) => ({
        fileset,
        includeIgnored: true,
        ...(dependencies ? { dependencies: true as const } : {}),
      }))
    ),
  ];
  if (cache)
    inputs.push({
      runtime: `node -e "console.log(require('${name}/fingerprint').fingerprint('${encoded}',false,'${host}'))"`,
    });
  return {
    inputs,
    outputs: artifacts.map(
      ({ file }) => '{projectRoot}/' + posix.join(directory, file)
    ),
    options,
    cache,
  };
}
