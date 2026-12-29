import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  artifactNames,
  receipt,
  validateNativePaths,
  type NativePlan,
} from './native';
import { compilerArtifacts } from './artifacts';
import { nxRelative } from './options';
import { checkDestination } from './outputs';
import { artifactName, checkAddon, type Host } from './host';

export function sourceFile(root: string, path: string, label = 'native input') {
  checkDestination(root, path);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size)
    throw new Error(`Missing or empty ${label}: ${path}`);
  return path;
}

// One dedicated directory per producer. The sibling directory is both a
// writer lock and a same-volume staging area. Only publish a complete set.
export function nativeStage(
  root: string,
  member: string,
  library: string,
  plan: NativePlan,
  host: Host
) {
  const { outputPath, addon, declarations } = plan;
  validateNativePaths(
    nxRelative(root, dirname(member)) || '.',
    outputPath,
    addon,
    declarations
  );
  const output = join(root, outputPath + (plan.cache ? '-compiled' : ''));
  const names = artifactNames(plan);
  if (plan.stage || plan.cache) names.push(receipt);
  const { pending, cleanup, commit, checkReservation } = reserveOutput(
    root,
    output,
    names
  );
  try {
    // A replacement snapshot invalidates any previous replay, including
    // when Cargo fails. Never touch another binding or an unowned file.
    if (plan.stage) {
      const replay = join(root, plan.stage.outputPath);
      validateNativePaths(
        nxRelative(root, dirname(member)) || '.',
        plan.stage.outputPath,
        addon,
        declarations
      );
      if (lstatSync(replay, { throwIfNoEntry: false }))
        reserveOutput(root, replay, artifactNames(plan)).cleanup();
    }
    for (const file of declarations) sourceFile(root, join(root, file));
  } catch (error) {
    cleanup();
    throw error;
  }

  const filename = artifactName(host, library, 'cdylib');
  const records = compilerArtifacts(member, plan.packageId, host, [
    { file: filename, kind: 'cdylib', name: library },
  ]);
  return {
    cleanup,
    message: records.message,
    publish(
      scratch: string,
      release: boolean,
      seal?: (pending: string) => void
    ) {
      const selected = records.selected(scratch, release, filename);
      checkReservation();
      if (readdirSync(pending).length)
        throw new Error(
          'Unexpected files in native staging directory ' + pending
        );
      copyFileSync(
        sourceFile(scratch, selected),
        join(pending, addon),
        constants.COPYFILE_EXCL
      );
      for (const file of declarations) {
        copyFileSync(
          sourceFile(root, join(root, file)),
          join(pending, basename(file)),
          constants.COPYFILE_EXCL
        );
      }
      checkAddon(readFileSync(join(pending, addon)), host);
      seal?.(pending);
      commit();
    },
  };
}

export function reserveOutput(root: string, output: string, names: string[]) {
  const pending = join(dirname(output), '.nx-rust-' + basename(output));

  checkDestination(root, join(output, names[0]));
  mkdirSync(dirname(output), { recursive: true });
  try {
    mkdirSync(pending);
  } catch (cause) {
    throw new Error(
      `Cannot reserve ${pending}. Check for another writer or an interrupted build.`,
      { cause }
    );
  }
  const reservation = lstatSync(pending);
  function checkReservation() {
    const current = lstatSync(pending);
    if (
      !current.isDirectory() ||
      current.ino !== reservation.ino ||
      current.dev !== reservation.dev
    )
      throw new Error(
        `Binding staging directory changed during the build: ${pending}`
      );
  }
  let published = false;
  function cleanup() {
    if (published) return;
    checkReservation();
    rmSync(pending, { recursive: true, force: true, maxRetries: 3 });
  }
  try {
    // Invalidate only the configured output set. Never recursively delete an
    // existing directory or follow links supplied by a workspace.
    if (lstatSync(output, { throwIfNoEntry: false })) {
      const entries = readdirSync(output);
      for (const file of entries) {
        if (!names.includes(file) || !lstatSync(join(output, file)).isFile())
          throw new Error(
            `Unexpected file in ${output}: ${file}. Select a dedicated binding output directory.`
          );
      }
      for (const file of entries) unlinkSync(join(output, file));
      rmdirSync(output);
    }
  } catch (error) {
    cleanup();
    if (
      error instanceof Error &&
      'code' in error &&
      ['EPERM', 'EBUSY', 'EACCES'].includes(String(error.code))
    )
      throw new Error(
        `Cannot replace ${output}. Close processes using the binding files and retry.`,
        { cause: error }
      );
    throw error;
  }
  return {
    pending,
    cleanup,
    checkReservation,
    commit() {
      checkDestination(root, join(output, names[0]));
      checkReservation();
      const entries = readdirSync(pending);
      if (
        entries.length !== names.length ||
        entries.some(
          (file) =>
            !names.includes(file) || !lstatSync(join(pending, file)).isFile()
        )
      )
        throw new Error(
          `Unexpected files in binding staging directory ${pending}`
        );
      renameSync(pending, output);
      published = true;
    },
  };
}
