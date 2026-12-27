import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { receipt } from './native';
import { bindingInputs, digest, localEnvironment } from './native-inputs';
import { reserveOutput, sourceFile } from './native-stage';
import type { WasmCachePlan } from './wasm-policy';

export function wasmFiles(library: string) {
  const binary = library + '_bg.wasm';
  return [binary, library + '.js', library + '.d.ts', binary + '.d.ts'];
}

export function generator(cwd: string) {
  const tool = process.env.WASM_BINDGEN ?? 'wasm-bindgen';
  return resolve(
    cwd,
    execFileSync('/usr/bin/which', [tool], { cwd, encoding: 'utf8' }).trim()
  );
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
  const libraries = readdirSync(dir)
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

const inputFile = 'key.txt';

export function checkWasmInputs(root: string, plan: WasmCachePlan) {
  const output = join(root, plan.outputPath);
  const names = wasmFiles(plan.library);
  const writer = reserveOutput(root, output + '-inputs', [inputFile]);
  try {
    // Refuse unknown files before allowing Nx to restore a whole directory.
    reserveOutput(root, output, names).cleanup();
    reserveOutput(root, output + '-generated', [...names, receipt]).cleanup();
    writeFileSync(join(writer.pending, inputFile), key(root, plan), {
      flag: 'wx',
    });
    writer.commit();
  } finally {
    writer.cleanup();
  }
}

// Re-read the live selection after compilation and again on a cache hit.
// Only the four Web files are copied across the public staging boundary.
export function wasmReceipt(
  root: string,
  plan: WasmCachePlan,
  dir: string,
  destination?: string
) {
  const expected = sourceFile(
    root,
    join(root, plan.outputPath + '-inputs', inputFile),
    'WASM input digest'
  );
  const current = key(root, plan);
  if (readFileSync(expected, 'utf8') !== current)
    throw new Error(
      'WASM inputs changed during the build. Retry without localCache.'
    );
  const hashes = wasmFiles(plan.library).map((name) => {
    const bytes = readFileSync(
      sourceFile(root, join(dir, name), 'WASM output')
    );
    if (destination)
      writeFileSync(join(destination, name), bytes, { flag: 'wx' });
    return digest(bytes);
  });
  return digest(JSON.stringify([current, hashes]));
}

export function stageWasm(root: string, plan: WasmCachePlan) {
  const output = join(root, plan.outputPath);
  const generated = output + '-generated';
  const names = wasmFiles(plan.library);
  const writer = reserveOutput(root, output, names);
  try {
    const marker = sourceFile(root, join(generated, receipt), 'WASM receipt');
    if (
      readdirSync(generated).length !== names.length + 1 ||
      readFileSync(marker, 'utf8') !==
        wasmReceipt(root, plan, generated, writer.pending)
    )
      throw new Error('WASM digest mismatch. Rebuild without localCache.');
    writer.commit();
  } finally {
    writer.cleanup();
  }
}
