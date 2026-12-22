import type { ExecutorContext } from '@nx/devkit';
import { readFileSync, realpathSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'smol-toml';
import type { BuildSelection } from './cache';
import { manifestPath, type Action } from './options';
import type { NativePlan } from './native';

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

export const nativeTarget = 'aarch64-apple-darwin';

export function validateBuildOptions(options: CargoOptions) {
  const { features = [], noDefaultFeatures, target } = options;
  if (noDefaultFeatures !== undefined && typeof noDefaultFeatures !== 'boolean')
    throw new Error('Provide noDefaultFeatures as a boolean.');
  if (target !== undefined && target !== nativeTarget)
    throw new Error(`Only the native target ${nativeTarget} is supported.`);
  if (
    !Array.isArray(features) ||
    features.some((f) => typeof f !== 'string' || !f.trim())
  )
    throw new Error('Provide features as a list of nonempty strings.');
  return {
    features,
    noDefaultFeatures: noDefaultFeatures ?? false,
    target: target ?? 'host-tuple',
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

  if (platform() !== 'darwin' || arch() !== 'arm64') {
    throw new Error(
      `Unsupported nx-rust host ${platform()} ${arch()}. Run on macOS ARM64 or use an explicit native target.`
    );
  }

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
    const { features, noDefaultFeatures, target } =
      validateBuildOptions(options);
    args.push(
      `${packageName}@${packageVersion}`,
      '--frozen',
      '--target',
      target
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
  if (native && native.build === targetName) {
    if (selection || !owner.nodeApi?.target || args[0] !== 'build')
      throw new Error(
        `${member}: invalid native build metadata. Refresh the Nx graph.`
      );
    if (
      native.stage &&
      !isDeepStrictEqual(validateBuildOptions(options), native.options)
    )
      throw new Error(
        'localStage requires the configured native build options without overrides.'
      );
    args.push('--lib', '--message-format=json-render-diagnostics');
  }
  return {
    cwd,
    member,
    args,
    action,
    selection,
    native,
    root,
    library: owner.nodeApi?.target as string | undefined,
  };
}
