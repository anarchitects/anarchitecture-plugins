import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  realpathSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { buildDirectory } from './cache';
import {
  nativeTarget,
  validateBuildOptions,
  type CargoOptions,
  type cargoCommand,
} from './command';
import { buildEnvironment } from './fingerprint';
import { checkDestination } from './outputs';

export function staging(
  command: ReturnType<typeof cargoCommand>,
  options: CargoOptions,
  workspaceRoot: string
) {
  const { selection, action, cwd, member } = command;
  if (!selection) return;
  if (
    !isDeepStrictEqual(
      validateBuildOptions(options),
      validateBuildOptions(selection.options)
    )
  )
    throw new Error(
      `${member}: configure the fixed build options in cacheBuilds or use an uncached build.`
    );
  const root = realpathSync(workspaceRoot);
  const output = join(dirname(member), buildDirectory(action, options));
  const env = buildEnvironment(cwd);
  return {
    env,
    publish(scratch: string) {
      const compiled = join(
        scratch,
        nativeTarget,
        action === 'build' ? 'debug' : 'release'
      );
      for (const file of selection.files) {
        const path = join(compiled, file);
        const stat = lstatSync(path, { throwIfNoEntry: false });
        if (!stat?.isFile() || !stat.size)
          throw new Error(`Missing Cargo artifact: ${file}`);
        checkDestination(root, join(output, file));
      }
      // Copy completely before replacing any existing artifact. Scratch can
      // live on a different volume, so do the final rename beside the output.
      mkdirSync(output, { recursive: true });
      const temp = mkdtempSync(join(output, '.stage-'));
      try {
        for (const file of selection.files)
          copyFileSync(join(compiled, file), join(temp, file));
        for (const file of selection.files)
          renameSync(join(temp, file), join(output, file));
      } finally {
        rmSync(temp, { recursive: true, force: true });
      }
    },
  };
}
