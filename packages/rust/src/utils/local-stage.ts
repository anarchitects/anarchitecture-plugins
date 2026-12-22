import {
  constants,
  copyFileSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { digest, nativeInputs, type LocalPlan } from './native-inputs';
import { reserveOutput, sourceFile } from './native-stage';
import { checkDestination } from './outputs';
import { artifactNames, receipt } from './native';

function artifacts(root: string, dir: string, plan: LocalPlan) {
  return artifactNames(plan).map((name, i) => {
    const bytes = readFileSync(sourceFile(root, join(dir, name)));
    // Thin little-endian Mach-O, CPU_TYPE_ARM64, MH_DYLIB.
    if (
      !i &&
      (bytes.length < 32 ||
        bytes.readUInt32LE(0) !== 0xfeedfacf ||
        bytes.readUInt32LE(4) !== 0x0100000c ||
        bytes.readUInt32LE(12) !== 6)
    )
      throw new Error('Expected a macOS ARM64 dynamic library: ' + name);
    if (
      i &&
      !bytes.equals(
        readFileSync(sourceFile(root, join(root, plan.declarations[i - 1])))
      )
    )
      throw new Error('Changed native declaration: ' + name);
    return digest(bytes);
  });
}

export function selectBuild(root: string, plan: LocalPlan) {
  const inputs = nativeInputs(root, plan);
  return (pending: string) => {
    if (nativeInputs(root, plan) !== inputs)
      throw new Error(
        'Native inputs changed during compilation. Rebuild before staging.'
      );
    writeFileSync(
      join(pending, receipt),
      digest(JSON.stringify([inputs, artifacts(root, pending, plan)])),
      { flag: 'wx' }
    );
  };
}

function selected(root: string, plan: LocalPlan) {
  const dir = join(root, plan.outputPath);
  const marker = sourceFile(root, join(dir, receipt));
  const files = artifacts(root, dir, plan);
  const key = digest(JSON.stringify([nativeInputs(root, plan), files]));
  if (readFileSync(marker, 'utf8') !== key)
    throw new Error(
      'Changed native inputs or snapshot. Run ' +
        plan.build +
        ' again before staging.'
    );
  return files;
}

// The uncached prerequisite checks the live inputs before Nx can restore
// the copy. Only the literal files and the local execution controls key it.
export function checkSnapshot(root: string, plan: LocalPlan) {
  const output = join(root, plan.stage.outputPath);
  for (const name of artifactNames(plan))
    checkDestination(root, join(output, name));
  if (
    lstatSync(output, { throwIfNoEntry: false }) &&
    readdirSync(output).some((file) => !artifactNames(plan).includes(file))
  )
    throw new Error(
      'Unexpected files in ' +
        output +
        '. Choose a dedicated staging directory.'
    );
  if (
    lstatSync(join(dirname(output), '.nx-rust-' + basename(output)), {
      throwIfNoEntry: false,
    })
  )
    throw new Error('Another writer or interrupted build at ' + output);
  try {
    selected(root, plan);
  } catch (error) {
    invalidateReplay(root, output, plan);
    throw error;
  }
}

function invalidateReplay(root: string, output: string, plan: LocalPlan) {
  if (lstatSync(output, { throwIfNoEntry: false }))
    reserveOutput(root, output, artifactNames(plan)).cleanup();
}

export function stageFiles(root: string, plan: LocalPlan, copy: boolean) {
  const output = join(root, plan.stage.outputPath);
  const filesToCopy = artifactNames(plan);
  const writer = copy ? reserveOutput(root, output, filesToCopy) : undefined;
  try {
    const files = selected(root, plan);
    if (writer)
      for (const file of filesToCopy)
        copyFileSync(
          join(root, plan.outputPath, file),
          join(writer.pending, file),
          constants.COPYFILE_EXCL
        );
    const dir = writer?.pending ?? output;
    if (
      readdirSync(dir).length !== files.length ||
      artifacts(root, dir, plan).some((hash, i) => hash !== files[i])
    )
      throw new Error(
        'Native staging digest mismatch. Rebuild with the local cache disabled.'
      );
    writer?.commit();
  } catch (error) {
    if (!writer) invalidateReplay(root, output, plan);
    throw error;
  } finally {
    writer?.cleanup();
  }
}
