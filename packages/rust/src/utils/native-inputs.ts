import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { homedir, release } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { parse } from 'smol-toml';
import { buildEnvironment, toolchainKey } from './fingerprint';
import { packageIdentity, type NativePlan } from './native';
import { verifySelection, type ReviewedCrate } from './registry';
import type { CompilePlan, WasmCachePlan } from './local-policy';
import { inside } from './options';
import { checkDestination } from './outputs';

export type LocalPlan = NativePlan & {
  stage: NonNullable<NativePlan['stage']>;
};

export function digest(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex');
}

export function localEnvironment(
  cwd: string,
  mode: 'native' | 'wasm' | 'staged' = 'native'
) {
  if (
    process.env.NX_NO_CLOUD !== 'true' ||
    process.env.NX_DISABLE_REMOTE_CACHE !== 'true' ||
    process.env.NX_DAEMON !== 'false'
  )
    throw new Error(
      'Local binding cache requires NX_NO_CLOUD=true, NX_DISABLE_REMOTE_CACHE=true and NX_DAEMON=false.'
    );
  // Debug WASM can embed registry source paths. Keep the compiler's
  // spelling of CARGO_HOME, even across a /var -> /private/var alias.
  const path = process.env.CARGO_HOME || join(homedir(), '.cargo');
  const home = mode === 'native' ? realpathSync(path) : resolve(cwd, path);
  for (const file of ['config', 'config.toml'])
    if (existsSync(join(home, file)))
      throw new Error(
        'Use a provisioned CARGO_HOME without Cargo configuration for local binding caching.'
      );
  return { ...buildEnvironment(cwd, mode === 'staged'), CARGO_HOME: home };
}

// Resolve the actual Cargo selection, including build scripts and proc
// macros. A lockfile alone cannot detect edits in unpacked dependency trees.
function* closure(
  manifest: string,
  cwd: string,
  plan: LocalPlan | WasmCachePlan | CompilePlan,
  env: NodeJS.ProcessEnv
) {
  const { features, noDefaultFeatures, target } = plan.options;
  const raw = execFileSync(
    'cargo',
    [
      'metadata',
      '--frozen',
      '--format-version',
      '1',
      '--manifest-path',
      manifest,
      // WASM also runs host-side build dependencies and proc macros.
      // Include both platforms in the frozen resolution.
      ...('stage' in plan || 'sharedInputs' in plan
        ? [
            '--filter-platform',
            target ?? ('stage' in plan ? plan.stage.host : plan.host),
          ]
        : []),
      ...(noDefaultFeatures ? ['--no-default-features'] : []),
      ...features.map((f) => '--features=' + f),
    ],
    { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60000 }
  );
  const data: {
    packages: {
      id: string;
      name: string;
      version: string;
      source: string | null;
      manifest_path: string;
      targets: {
        name: string;
        kind: string[];
        src_path: string;
        crate_types: string[];
      }[];
    }[];
    resolve: {
      root: string;
      nodes: { id: string; dependencies: string[]; features: string[] }[];
    };
  } = JSON.parse(raw);
  if (packageIdentity(data.resolve.root) !== plan.packageId)
    throw new Error('Stale binding package identity. Refresh the Nx graph.');
  const ids = new Set([data.resolve.root]);
  const nodes = new Map(data.resolve.nodes.map((node) => [node.id, node]));
  const packages = new Map(data.packages.map((pkg) => [pkg.id, pkg]));
  for (const id of ids) {
    const node = nodes.get(id);
    const pkg = packages.get(id);
    if (!node || !pkg)
      throw new Error('Incomplete Cargo dependency resolution.');
    for (const dep of node.dependencies) ids.add(dep);
    yield { pkg, node };
  }
}

export function nativeInputs(root: string, plan: LocalPlan) {
  const cwd = dirname(join(root, plan.stage.workspaceManifest));
  return bindingInputs(root, plan, localEnvironment(cwd));
}

export function bindingInputs(
  root: string,
  plan: LocalPlan | WasmCachePlan | CompilePlan,
  env: ReturnType<typeof localEnvironment>,
  isolated?: ReturnType<typeof localEnvironment>
) {
  const stage = 'stage' in plan ? plan.stage : plan;
  const cwd = dirname(join(root, stage.workspaceManifest));
  const hash = createHash('sha256');
  const add = (value: unknown) => hash.update(JSON.stringify(value) + '\n');
  add([
    plan,
    process.versions.modules,
    process.versions.napi,
    release(),
    env,
    toolchainKey(cwd, env, stage.host),
  ]);
  function file(path: string) {
    checkDestination(root, path);
    const bytes = readFileSync(path);
    add([path, digest(bytes)]);
    return bytes;
  }
  const manifests = [digest(file(join(root, stage.workspaceManifest)))];
  const crates: ReviewedCrate[] = [];
  let buildScript: string | undefined;
  if ('addon' in plan && !('stage' in plan))
    for (const path of [plan.packageJson, ...plan.declarations])
      file(resolve(root, path));
  const lock = parse(file(join(cwd, 'Cargo.lock')).toString()) as {
    package?: {
      name: string;
      version: string;
      source?: string;
      checksum?: string;
    }[];
  };
  if (!Array.isArray(lock.package))
    throw new Error('Expected Cargo.lock package checksums.');
  if ('sharedInputs' in plan)
    for (const path of plan.sharedInputs) file(resolve(root, path));
  if ('stage' in plan)
    for (const path of [
      plan.stage.packageJson,
      ...plan.declarations,
      ...plan.stage.sharedInputs,
    ])
      file(resolve(root, path));
  for (const name of [
    'rust-toolchain',
    'rust-toolchain.toml',
    '.cargo/config',
    '.cargo/config.toml',
  ]) {
    if (existsSync(join(cwd, name))) file(join(cwd, name));
  }

  const excluded = ['target', 'dist', '.git', '.nx', 'node_modules'];
  function tree(dir: string, local: boolean, top = true) {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    )) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        // Nested modules such as src/target are still Rust source.
        if (
          local &&
          excluded.includes(entry.name) &&
          (top || !('sharedInputs' in plan))
        )
          continue;
        tree(path, local, false);
      } else if (entry.isFile()) add([path, digest(readFileSync(path))]);
      else
        throw new Error(
          'Unsupported link or special file in binding inputs: ' + path
        );
    }
  }
  for (const { pkg, node } of closure(
    join(root, stage.manifest),
    cwd,
    plan,
    isolated ?? env
  )) {
    const dir = realpathSync(dirname(pkg.manifest_path));
    if (pkg.source === null) {
      add([node, pkg.targets]);
      if (!('stage' in plan)) {
        for (const target of pkg.targets) {
          if (
            !target.kind.some((k) => k === 'custom-build' || k === 'proc-macro')
          )
            continue;
          if (
            isolated &&
            'addon' in plan &&
            target.kind.includes('custom-build') &&
            packageIdentity(pkg.id) === plan.packageId &&
            target.src_path === join(dir, 'build.rs')
          ) {
            buildScript = digest(file(target.src_path));
            continue;
          }
          throw new Error(
            ('sharedInputs' in plan ? 'localCache' : 'WASM localCache') +
              ' does not support local build scripts or proc macros.'
          );
        }
      }
      if (
        !inside(root, dir) ||
        dir === root ||
        pkg.targets.some(
          (t) =>
            !inside(dir, t.src_path) ||
            relative(dir, t.src_path)
              .split(sep)
              .some((part) => excluded.includes(part))
        )
      )
        throw new Error(
          'Local binding cache needs local crates in dedicated Nx workspace subdirectories.'
        );
      if (isolated) manifests.push(digest(file(pkg.manifest_path)));
    } else {
      if (!isolated && 'sharedInputs' in plan)
        throw new Error(
          'stageBuilds localCache requires local dependencies or reviewedRegistry. Remove localCache for ' +
            pkg.name +
            '.'
        );
      const registry = join(
        realpathSync((isolated ?? env).CARGO_HOME),
        'registry'
      );
      const archive = join(
        registry,
        'cache',
        basename(dirname(dir)),
        pkg.name + '-' + pkg.version + '.crate'
      );
      const entry = lock.package.find(
        (item) =>
          item.name === pkg.name &&
          item.version === pkg.version &&
          item.source === pkg.source
      );
      if (
        pkg.source !==
          'registry+https://github.com/rust-lang/crates.io-index' ||
        !inside(join(registry, 'src'), dir) ||
        !entry?.checksum ||
        digest(readFileSync(archive)) !== entry.checksum
      )
        throw new Error(
          'Local binding cache requires verified, locked crates.io archives: ' +
            pkg.name
        );
      if (isolated) {
        // The freshly extracted, verified archive is the input. Its random
        // directory is private to this operation and cannot key a cache hit.
        crates.push({
          id: pkg.name + '@' + pkg.version,
          checksum: entry.checksum,
          features: [...node.features].sort(),
          executables: pkg.targets
            .flatMap((t) => t.kind)
            .filter((k) => k === 'custom-build' || k === 'proc-macro')
            .sort(),
        });
        add(node);
        continue;
      }
      add([node, pkg.targets]);
    }
    tree(dir, pkg.source === null);
  }
  if (isolated && 'sharedInputs' in plan)
    verifySelection(plan, crates, manifests, buildScript);
  return hash.digest('hex');
}
