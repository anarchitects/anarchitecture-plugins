import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { cargoCommand } from './command';
import type { staging } from './stage';

export async function runCargo(
  { args, cwd, member }: ReturnType<typeof cargoCommand>,
  stage: ReturnType<typeof staging>
) {
  const scratch = mkdtempSync(join(tmpdir(), 'nx-rust-task-'));
  const task = `${member}: cargo ${args[0]}`;
  try {
    const child = spawn('cargo', args, {
      cwd,
      stdio: 'inherit',
      env: {
        ...(stage
          ? { ...stage.env, CARGO_HOME: join(scratch, 'home') }
          : process.env),
        RUSTUP_AUTO_INSTALL: '0',
        CARGO_NET_OFFLINE: 'true',
        CARGO_TARGET_DIR: scratch,
        CARGO_BUILD_TARGET_DIR: scratch,
        CARGO_BUILD_BUILD_DIR: scratch,
      },
    });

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
    rmSync(scratch, { recursive: true, force: true });
  }
}
