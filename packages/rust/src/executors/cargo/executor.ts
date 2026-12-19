import type { ExecutorContext } from '@nx/devkit';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Action } from '../../utils/options';

interface CargoOptions {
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

export default async function cargo(
  options: CargoOptions,
  context: ExecutorContext
) {
  const { projectName, targetName, projectGraph, root } = context;
  const metadata =
    projectName && projectGraph.nodes[projectName]?.data.metadata;
  const action: Action | undefined =
    metadata && targetName ? metadata.nxRust?.actions?.[targetName] : undefined;
  if (
    !metadata ||
    !action ||
    !Object.hasOwn(commands, action) ||
    !metadata.cargo
  )
    throw new Error(
      'Use an inferred nx-rust target to select the Cargo package and action.'
    );

  const { workspaceManifest, packageName } = metadata.cargo;
  const manifest = join(root, workspaceManifest);
  const args = [
    ...commands[action],
    '--manifest-path',
    manifest,
    '--package',
    packageName,
  ];
  if (action === 'format') {
    if (
      options.features ||
      options.noDefaultFeatures !== undefined ||
      options.target
    )
      throw new Error(
        'cargo fmt --check does not accept feature or target options.'
      );
  } else {
    args.push('--frozen', '--target', options.target ?? 'host-tuple');
    if (options.noDefaultFeatures) args.push('--no-default-features');
    for (const feature of options.features ?? [])
      args.push('--features=' + feature);
  }

  // This preview has no replayable outputs. Never expose Cargo scratch to Nx.
  const scratch = mkdtempSync(join(tmpdir(), 'nx-rust-task-'));
  try {
    const result = spawnSync('cargo', args, {
      cwd: dirname(manifest),
      stdio: 'inherit',
      env: {
        ...process.env,
        RUSTUP_AUTO_INSTALL: '0',
        CARGO_NET_OFFLINE: 'true',
        CARGO_TARGET_DIR: scratch,
      },
    });
    if (result.error) throw result.error;
    return { success: result.status === 0 };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
