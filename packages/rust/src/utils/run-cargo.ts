import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { cargoCommand } from './command';
import { selectBuild } from './local-stage';
import { localEnvironment } from './native-inputs';
import { nativeStage } from './native-stage';
import {
  compileEnvironment,
  stagedCache,
  stageArtifacts,
} from './staged-build';
import { wasmStage } from './wasm-stage';
import type { staging } from './stage';

export async function runCargo(
  {
    args,
    cwd,
    member,
    native,
    staged,
    wasm,
    library,
    host,
    root,
    action,
  }: ReturnType<typeof cargoCommand>,
  stage: ReturnType<typeof staging>
) {
  const scratch = mkdtempSync(join(tmpdir(), 'nx-rust-task-'));
  const task = `${member}: cargo ${args[0]}`;
  let addon: ReturnType<typeof nativeStage> | undefined;
  let mapped: ReturnType<typeof stageArtifacts> | undefined;
  let web: ReturnType<typeof wasmStage> | undefined;
  try {
    if (wasm) web = wasmStage(root, cwd, member, wasm);
    if (staged)
      mapped = stageArtifacts(root, member, staged, action === 'buildRelease');
    if (native && library && action !== 'test')
      addon = nativeStage(root, member, library, native, host);
    const addonPlan = addon && native?.cache;
    const cache =
      addonPlan ?? (staged && 'sharedInputs' in staged ? staged : undefined);
    const snapshot = addonPlan
      ? (dir: string) => stagedCache(root, addonPlan).seal(dir, scratch)
      : addon && native?.stage
      ? selectBuild(root, { ...native, stage: native.stage })
      : undefined;
    const artifacts = addon ?? mapped ?? stage ?? web;
    let child: ChildProcess = spawn('cargo', args, {
      cwd,
      windowsHide: true,
      stdio: artifacts ? ['inherit', 'pipe', 'inherit'] : 'inherit',
      env: {
        ...(stage?.env
          ? { ...stage.env, CARGO_HOME: join(scratch, 'home') }
          : cache
          ? compileEnvironment(root, cwd, cache, scratch)
          : snapshot
          ? localEnvironment(cwd)
          : web?.env ?? process.env),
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
    if (artifacts && child.stdout) {
      createInterface({ input: child.stdout }).on('line', artifacts.message);
    }

    // A worker can be signalled independently of Cargo. Wait for Cargo before
    // removing its scratch, even when it handles the signal and exits zero.
    let interrupted: NodeJS.Signals | undefined;
    function interrupt(signal: NodeJS.Signals) {
      if (interrupted) return;
      interrupted = signal;
      // On Windows killing Cargo alone can leave compiler children holding
      // the scratch directory open. Target only this live process tree.
      if (platform() === 'win32') {
        if (child.exitCode !== null || !child.pid) return;
        if (process.env.SystemRoot) {
          const stop = spawnSync(
            join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
            ['/PID', String(child.pid), '/T', '/F'],
            { windowsHide: true, timeout: 5000, stdio: 'ignore' }
          );
          if (stop.status === 0) return;
        }
        child.kill('SIGTERM');
        return;
      }
      child.kill(signal);
    }
    const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    if (platform() === 'win32') signals.push('SIGBREAK');
    for (const signal of signals) process.on(signal, interrupt);
    try {
      const [code, signal] = await once(child, 'close');
      if (!interrupted && !signal && code === 0) {
        if (web) {
          child = web.generate(scratch, action === 'buildRelease');
          const [status, reason] = await once(child, 'close');
          if (interrupted || reason || status !== 0) {
            console.error(
              `${member}: wasm-bindgen failed (${
                interrupted ?? reason ?? 'exit ' + status
              }).`
            );
            return false;
          }
          web.publish();
        }
        addon?.publish(scratch, action === 'buildRelease', snapshot);
        stage?.publish(scratch);
        mapped?.publish(scratch);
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
      web?.cleanup();
      mapped?.cleanup();
      addon?.cleanup();
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
