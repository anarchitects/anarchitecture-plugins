import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { cargoCommand } from './command';
import { selectBuild } from './local-stage';
import { localEnvironment } from './native-inputs';
import { nativeStage } from './native-stage';
import type { staging } from './stage';

export async function runCargo(
  {
    args,
    cwd,
    member,
    native,
    library,
    root,
    action,
  }: ReturnType<typeof cargoCommand>,
  stage: ReturnType<typeof staging>
) {
  const scratch = mkdtempSync(join(tmpdir(), 'nx-rust-task-'));
  const task = `${member}: cargo ${args[0]}`;
  let addon: ReturnType<typeof nativeStage> | undefined;
  try {
    if (native && library && action !== 'test')
      addon = nativeStage(root, member, library, native);
    const snapshot =
      addon && native?.stage
        ? selectBuild(root, { ...native, stage: native.stage })
        : undefined;
    const child = spawn('cargo', args, {
      cwd,
      stdio: addon ? ['inherit', 'pipe', 'inherit'] : 'inherit',
      env: {
        ...(stage
          ? { ...stage.env, CARGO_HOME: join(scratch, 'home') }
          : snapshot
          ? localEnvironment(cwd)
          : process.env),
        // This path stages project-owned declarations. Do not write to a
        // surrounding NAPI-RS CLI invocation's declaration scratch area.
        ...(native && {
          NAPI_TYPE_DEF_TMP_FOLDER: undefined,
          TYPE_DEF_TMP_PATH: undefined,
        }),
        RUSTUP_AUTO_INSTALL: '0',
        CARGO_NET_OFFLINE: 'true',
        CARGO_TARGET_DIR: scratch,
        CARGO_BUILD_TARGET_DIR: scratch,
        CARGO_BUILD_BUILD_DIR: scratch,
      },
    });
    if (addon && child.stdout) {
      createInterface({ input: child.stdout }).on('line', addon.message);
    }

    // A worker can be signalled independently of Cargo. Wait for Cargo before
    // removing its scratch, even when it handles the signal and exits zero.
    let interrupted: NodeJS.Signals | undefined;
    function interrupt(signal: NodeJS.Signals) {
      interrupted = signal;
      child.kill(signal);
    }
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    for (const signal of signals) process.on(signal, interrupt);
    try {
      const [code, signal] = await once(child, 'close');
      if (!interrupted && !signal && code === 0) {
        addon?.publish(scratch, action === 'buildRelease', snapshot);
        stage?.publish(scratch);
        return true;
      }
      console.error(
        `${task} failed (${interrupted ?? signal ?? 'exit ' + code}).`
      );
      return false;
    } finally {
      for (const signal of signals) process.off(signal, interrupt);
    }
  } catch (error) {
    throw new Error(
      `${task} could not run (${error}). Check the workspace and Cargo on PATH.`,
      { cause: error }
    );
  } finally {
    try {
      addon?.cleanup();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}
