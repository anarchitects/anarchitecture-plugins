import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { executable } from './native-tools';
import { localArtifacts } from './local-artifacts';
import { bindingInputs, digest, localEnvironment } from './native-inputs';
import type { WasmCachePlan } from './local-policy';

export function wasmFiles(library: string) {
  const binary = library + '_bg.wasm';
  return [binary, library + '.js', library + '.d.ts', binary + '.d.ts'];
}

export function generator(cwd: string) {
  const tool = process.env.WASM_BINDGEN ?? 'wasm-bindgen';
  return executable(cwd, tool);
}

function key(root: string, plan: WasmCachePlan) {
  const cwd = dirname(join(root, plan.workspaceManifest));
  const env = localEnvironment(cwd, 'wasm');
  const tool = generator(cwd);
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 15000,
    }).trim();
  const version = run(tool, '--version');
  if (version !== 'wasm-bindgen ' + plan.version)
    throw new Error(
      'Expected wasm-bindgen ' + plan.version + ', received ' + version
    );
  const dir = run('rustc', '--print', 'target-libdir', '--target', plan.target);
  // Some Rust distributions also install a self-contained/ subtree.
  const libraries = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => statSync(join(dir, name)).isFile())
    .sort()
    .map((name) => [name, digest(readFileSync(join(dir, name)))]);
  if (!libraries.length)
    throw new Error('Missing target libraries for ' + plan.target);
  return digest(
    JSON.stringify([
      bindingInputs(root, plan, env),
      tool,
      version,
      digest(readFileSync(tool)),
      dir,
      libraries,
    ])
  );
}

function webCache(root: string, plan: WasmCachePlan) {
  return localArtifacts(
    root,
    plan.outputPath,
    '-generated',
    'WASM',
    wasmFiles(plan.library),
    () => key(root, plan)
  );
}

export function checkWasmInputs(root: string, plan: WasmCachePlan) {
  webCache(root, plan).check();
}

export function wasmReceipt(root: string, plan: WasmCachePlan, dir: string) {
  return webCache(root, plan).signature(dir);
}

export function stageWasm(root: string, plan: WasmCachePlan) {
  webCache(root, plan).publish();
}
