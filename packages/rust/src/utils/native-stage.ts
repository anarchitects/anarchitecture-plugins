import {
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  unlinkSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import {
  packageIdentity,
  validateNativePaths,
  type NativePlan,
} from './native';
import { checkDestination } from './outputs';
import { nativeTarget } from './command';

function sourceFile(root: string, path: string) {
  checkDestination(root, path);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat?.isFile() || !stat.size)
    throw new Error(`Missing or empty native input: ${path}`);
  return path;
}

// One dedicated directory per producer. The sibling directory is both a
// writer lock and a same-volume staging area. Only publish a complete set.
export function nativeStage(
  root: string,
  member: string,
  library: string,
  plan: NativePlan
) {
  const { outputPath, addon, declarations } = plan;
  validateNativePaths(
    relative(root, dirname(member)) || '.',
    outputPath,
    addon,
    declarations
  );
  const output = join(root, outputPath);
  const pending = join(dirname(output), '.nx-rust-' + basename(output));
  const names = [addon, ...declarations.map((file) => basename(file))];
  checkDestination(root, join(output, addon));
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
        `Native staging directory changed during the build: ${pending}`
      );
  }
  let published = false;
  function cleanup() {
    if (published) return;
    checkReservation();
    rmSync(pending, { recursive: true, force: true });
  }
  try {
    // Invalidate only the configured output set. Never recursively delete an
    // existing directory or follow links supplied by a workspace.
    if (lstatSync(output, { throwIfNoEntry: false })) {
      const entries = readdirSync(output);
      for (const file of entries) {
        if (!names.includes(file) || !lstatSync(join(output, file)).isFile())
          throw new Error(
            `Unexpected file in ${output}: ${file}. Select a dedicated native output directory.`
          );
      }
      for (const file of entries) unlinkSync(join(output, file));
      rmdirSync(output);
    }
    for (const file of declarations) sourceFile(root, join(root, file));
  } catch (error) {
    cleanup();
    throw error;
  }

  const candidates: string[] = [];
  return {
    cleanup,
    message(line: string) {
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        console.error(line);
        return;
      }
      if (
        record?.reason !== 'compiler-artifact' ||
        record.manifest_path !== member ||
        typeof record.package_id !== 'string' ||
        packageIdentity(record.package_id) !== plan.packageId ||
        record.target?.name !== library ||
        record.profile?.test ||
        !Array.isArray(record.target.crate_types) ||
        !record.target.crate_types.includes('cdylib') ||
        !Array.isArray(record.filenames)
      )
        return;
      for (const file of record.filenames) {
        if (
          typeof file === 'string' &&
          basename(file) === `lib${library}.dylib`
        )
          candidates.push(file);
      }
    },
    publish(scratch: string, release: boolean) {
      const selected = join(
        scratch,
        nativeTarget,
        release ? 'release' : 'debug',
        `lib${library}.dylib`
      );
      if (candidates.length !== 1 || candidates[0] !== selected)
        throw new Error(
          `${member}: expected exactly one Cargo cdylib artifact for ${library} at ${selected}, received ${candidates.length}. Check the target and profile.`
        );
      checkDestination(root, join(output, addon));
      checkReservation();
      if (readdirSync(pending).length)
        throw new Error(
          `Unexpected files in native staging directory ${pending}`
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
      renameSync(pending, output);
      published = true;
    },
  };
}
