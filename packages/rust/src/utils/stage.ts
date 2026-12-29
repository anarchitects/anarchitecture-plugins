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
  validateBuildOptions,
  type CargoOptions,
  type cargoCommand,
} from './command';
import { compilerArtifacts } from './artifacts';
import { cacheableHost } from './host';
import { buildEnvironment } from './fingerprint';
import { checkDestination } from './outputs';

export function staging(
  command: ReturnType<typeof cargoCommand>,
  options: CargoOptions,
  workspaceRoot: string
) {
  const { selection, action, cwd, member, host } = command;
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
  if (!cacheableHost(host))
    console.warn(
      `nx-rust: running ${member} fresh. Local cache restoration is unverified for ${host}.`
    );
  const root = realpathSync(workspaceRoot);
  const output = join(dirname(member), buildDirectory(action, options, host));
  const records = compilerArtifacts(
    member,
    selection.packageId,
    host,
    selection.artifacts
  );
  const files = selection.artifacts.map((a) => a.file);
  return {
    env: cacheableHost(host) ? buildEnvironment(cwd) : undefined,
    message: records.message,
    publish(scratch: string) {
      const paths = new Map<string, string>();
      for (const file of files) {
        const path = records.selected(scratch, action === 'buildRelease', file);
        checkDestination(scratch, path);
        paths.set(file, path);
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
        for (const [file, path] of paths) copyFileSync(path, join(temp, file));
        for (const file of files)
          renameSync(join(temp, file), join(output, file));
      } finally {
        rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
      }
    },
  };
}
