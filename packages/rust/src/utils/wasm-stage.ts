import { execFileSync, spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compilerArtifacts } from './artifacts';
import { localEnvironment } from './native-inputs';
import { generator, wasmFiles, wasmReceipt } from './wasm-cache';
import type { WasmCachePlan } from './local-policy';
import { receipt, validateOutputPath } from './native';
import { reserveOutput, sourceFile } from './native-stage';
import { nxRelative } from './options';

// Node exposes this global even when the host tsconfig excludes DOM types.
declare const WebAssembly: { validate(bytes: Uint8Array): boolean };

export interface WasmBuild {
  cache?: WasmCachePlan;
  library: string;
  target: 'wasm32-unknown-unknown';
  outputPath: string;
  version: string;
  packageId: string;
}

export function wasmStage(
  root: string,
  cwd: string,
  member: string,
  plan: WasmBuild
) {
  const { library, target, version, outputPath, packageId } = plan;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(library))
    throw new Error(`${member}: expected a literal WASM library name.`);
  validateOutputPath(
    nxRelative(root, dirname(member)) || '.',
    outputPath,
    'wasm.outputPath'
  );
  const input = library + '.wasm';
  const names = wasmFiles(library);
  const [binary, glue, ...declarations] = names;
  const records = compilerArtifacts(member, packageId, target, [
    { file: input, name: library, kind: 'cdylib' },
  ]);
  const tool = plan.cache
    ? generator(cwd)
    : process.env.WASM_BINDGEN ?? 'wasm-bindgen';
  const env = plan.cache
    ? localEnvironment(cwd, 'wasm')
    : {
        ...process.env,
        RUSTUP_AUTO_INSTALL: '0',
        CARGO_NET_OFFLINE: 'true',
      };
  // Invalidate only the previous owned files, even if the CLI has disappeared.
  const stage = reserveOutput(
    root,
    join(root, outputPath),
    plan.cache ? [...names, receipt] : names
  );
  try {
    const installed = execFileSync(tool, ['--version'], {
      cwd,
      env,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
    }).trim();
    if (installed !== 'wasm-bindgen ' + version)
      throw new Error(`Received ${installed}.`);
  } catch (cause) {
    stage.cleanup();
    throw new Error(
      `${member}: expected wasm-bindgen ${version} on PATH or via WASM_BINDGEN. ${cause}`,
      { cause }
    );
  }
  return {
    env,
    message: records.message,
    cleanup: stage.cleanup,
    generate(scratch: string, release: boolean) {
      const artifact = sourceFile(
        scratch,
        records.selected(scratch, release, input),
        'WASM artifact'
      );
      stage.checkReservation();
      if (readdirSync(stage.pending).length)
        throw new Error('WASM staging directory is no longer empty.');
      return spawn(
        tool,
        [
          artifact,
          '--target',
          'web',
          '--out-name',
          library,
          '--out-dir',
          stage.pending,
        ],
        { cwd, env, windowsHide: true, stdio: 'inherit' }
      );
    },
    publish() {
      stage.checkReservation();
      for (const name of names)
        sourceFile(
          stage.pending,
          join(stage.pending, name),
          'wasm-bindgen output'
        );
      if (!WebAssembly.validate(readFileSync(join(stage.pending, binary))))
        throw new Error(`${member}: invalid WebAssembly module ${binary}.`);
      // Check the web output contract without importing project code.
      const text = (file: string) =>
        readFileSync(join(stage.pending, file), 'utf8');
      if (!text(glue).includes(binary))
        throw new Error(
          `${member}: invalid web glue, expected a reference to ${binary}.`
        );
      for (const file of declarations) {
        if (!/\bexport\s/.test(text(file)))
          throw new Error(`${member}: invalid web declarations in ${file}.`);
      }
      if (plan.cache)
        writeFileSync(
          join(stage.pending, receipt),
          wasmReceipt(root, plan.cache, stage.pending),
          { flag: 'wx' }
        );
      stage.commit();
    },
  };
}
