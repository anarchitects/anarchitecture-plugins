import type { ExecutorContext } from '@nx/devkit';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';
import { nativeTarget, rustHost, checkNodeHost, hosts } from './host';
import type { BuildSelection } from './cache';
import type { StagePlan } from './staged-build';
import { manifestPath, type Action } from './options';
import type { NativePlan } from './native';
import type { WasmBuild } from './wasm-stage';

export interface CargoOptions {
  features?: string[];
  noDefaultFeatures?: boolean;
  target?: string;
}

const commands: Record<Action, string[]> = {
  build: ['build', '--profile', 'dev'],
  buildRelease: ['build', '--profile', 'release'],
  test: ['test', '--profile', 'test'],
  check: ['check'],
  lint: ['clippy'],
  format: ['fmt', '--check'],
};

export function validateBuildOptions(options: CargoOptions) {
  const { features = [], noDefaultFeatures, target } = options;
  if (noDefaultFeatures !== undefined && typeof noDefaultFeatures !== 'boolean')
    throw new Error('Provide noDefaultFeatures as a boolean.');
  if (target !== undefined) nativeTarget(target);
  if (
    !Array.isArray(features) ||
    features.some((f) => typeof f !== 'string' || !f.trim())
  )
    throw new Error('Provide features as a list of nonempty strings.');
  return {
    features,
    noDefaultFeatures: noDefaultFeatures ?? false,
    ...(target !== undefined && { target }),
  };
}

export function cargoCommand(options: CargoOptions, context: ExecutorContext) {
  const { projectName, targetName, projectGraph } = context;
  const project = projectName
    ? projectGraph.nodes[projectName]?.data
    : undefined;
  const owner = project?.metadata?.nxRust;
  const cargo = project?.metadata?.cargo;
  const action: Action | undefined = targetName && owner?.actions?.[targetName];
  if (
    !project ||
    !owner ||
    owner.project !== projectName ||
    owner.root !== project.root ||
    !action ||
    !Object.hasOwn(commands, action) ||
    !cargo
  )
    throw new Error(
      'Use an inferred nx-rust target to select the Cargo package and action.'
    );

  const root = realpathSync(context.root);
  const cwd = dirname(manifestPath(root, cargo.workspaceManifest));
  const member = manifestPath(root, join(project.root, 'Cargo.toml'));
  const { packageName, packageVersion } = cargo;
  // A stale or merged metadata entry must never redirect -p to a sibling.
  const pkg = parse(readFileSync(member, 'utf8')).package;
  if (
    !pkg ||
    typeof pkg !== 'object' ||
    !('name' in pkg) ||
    !packageName ||
    pkg.name !== packageName ||
    !packageVersion
  ) {
    throw new Error(
      `${member}: Cargo identity mismatch for ${projectName}. Refresh the Nx graph and check metadata.cargo.`
    );
  }

  const execution = owner.wasmTasks?.execution;
  let wasm: WasmBuild | undefined;
  if (execution?.build === targetName) {
    const binding = owner.wasm;
    if (
      !binding ||
      binding.tool !== 'wasm-bindgen' ||
      binding.rustTarget !== 'wasm32-unknown-unknown' ||
      owner.selection ||
      action !== (execution.profile === 'release' ? 'buildRelease' : 'build') ||
      !isDeepStrictEqual(validateBuildOptions(options), execution.options)
    ) {
      throw new Error(
        `${member}: use the configured wasm.execution build without target or feature overrides.`
      );
    }
    wasm = {
      library: binding.target,
      target: binding.rustTarget,
      outputPath: execution.cache
        ? binding.outputPath + '-generated'
        : binding.outputPath,
      ...(execution.cache && { cache: execution.cache }),
      version: execution.version,
      packageId: execution.packageId,
    };
  }
  const host = rustHost(cwd, options.target);
  const args = [...commands[action], '--manifest-path', member, '--package'];
  if (action === 'format') {
    if (Object.keys(options).length)
      throw new Error('cargo fmt --check does not accept task options.');
    // cargo-fmt accepts a member name, not a versioned package specification.
    args.push(packageName);
  } else {
    for (const key of Object.keys(options)) {
      if (!['features', 'noDefaultFeatures', 'target'].includes(key))
        throw new Error(
          `Unsupported Cargo task option "${key}". Use an explicit target for custom commands.`
        );
    }
    const { features, noDefaultFeatures } = validateBuildOptions(options);
    args.push(
      `${packageName}@${packageVersion}`,
      '--frozen',
      '--target',
      wasm?.target ?? host
    );
    if (noDefaultFeatures) args.push('--no-default-features');
    for (const feature of features) args.push('--features=' + feature);
  }
  const selection: BuildSelection | undefined =
    action === 'build' || action === 'buildRelease'
      ? owner.selection
      : undefined;
  const plan: NativePlan | undefined = owner.nodeTasks?.native;
  const native =
    plan && (plan.build === targetName || plan.test === targetName)
      ? plan
      : undefined;
  if (native) checkNodeHost(host);
  const staged: StagePlan | undefined =
    targetName && owner.staged && Object.hasOwn(owner.staged, targetName)
      ? owner.staged[targetName]
      : undefined;
  if (staged) {
    if (
      args[0] !== 'build' ||
      selection ||
      native ||
      wasm ||
      ('sharedInputs' in staged &&
        action !== (staged.profile === 'release' ? 'buildRelease' : 'build')) ||
      staged.host !== host ||
      !isDeepStrictEqual(validateBuildOptions(options), staged.options)
    )
      throw new Error(
        `${member}: use the configured stageBuilds host and features without overrides. Refresh the Nx graph.`
      );
    if (staged.artifacts.some((a) => a.kind !== 'example' && a.kind !== 'bin'))
      args.push('--lib');
    for (const { kind, name } of staged.artifacts) {
      if (kind === 'example' || kind === 'bin') args.push('--' + kind, name);
    }
    args.push('--message-format=json-render-diagnostics');
  }
  if (selection) {
    if (selection.host !== host)
      throw new Error(
        'Rust host changed. Refresh the Nx graph before staging.'
      );
    args.push('--message-format=json-render-diagnostics');
  }
  if (wasm) args.push('--lib', '--message-format=json-render-diagnostics');
  if (native && native.build === targetName) {
    if (selection || !owner.nodeApi?.target || args[0] !== 'build')
      throw new Error(
        `${member}: invalid native build metadata. Refresh the Nx graph.`
      );
    if (
      (native.stage || native.cache) &&
      !isDeepStrictEqual(validateBuildOptions(options), native.options)
    )
      throw new Error(
        'localStage or localCache requires the configured native build options without overrides.'
      );
    args.push('--lib', '--message-format=json-render-diagnostics');
    if (hosts[host][0] === 'darwin') {
      // Otherwise ld records the random Cargo output path in LC_ID_DYLIB.
      // cargo rustc limits the linker argument to this library.
      args[0] = 'rustc';
      args.push('--', `-Clink-arg=-Wl,-install_name,@rpath/${native.addon}`);
    }
  }
  return {
    cwd,
    host,
    member,
    args,
    action,
    selection,
    staged,
    native,
    wasm,
    root,
    library: owner.nodeApi?.target as string | undefined,
  } as const;
}
