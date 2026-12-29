import { basename, isAbsolute, join, relative } from 'node:path';
import { packageIdentity } from './native';
import type { Host } from './host';

export interface Artifact {
  file: string;
  name: string;
  kind: 'bin' | 'lib' | 'rlib' | 'cdylib' | 'example';
}

// Cargo can emit dependencies, build scripts and auxiliary files in the same
// stream. The requested profile's isolated directory is authoritative even
// when dev and release share the same optimization and debug settings.
export function compilerArtifacts(
  member: string,
  packageId: string,
  host: Host | 'wasm32-unknown-unknown',
  expected: Artifact[],
  requireKind = false
) {
  const reported = new Map<string, string[]>();
  const matches = (file: unknown, path: string) =>
    typeof file === 'string' && isAbsolute(file) && !relative(path, file);
  return {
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
        !matches(record.manifest_path, member) ||
        typeof record.package_id !== 'string' ||
        packageIdentity(record.package_id) !== packageId ||
        record.profile?.test !== false ||
        !Array.isArray(record.target?.crate_types) ||
        !Array.isArray(record.filenames)
      )
        return;
      for (const { name, kind, file } of expected) {
        if (
          record.target.name !== name ||
          (requireKind &&
            (!Array.isArray(record.target.kind) ||
              !record.target.kind.includes(kind))) ||
          !record.target.crate_types.includes(kind === 'example' ? 'bin' : kind)
        )
          continue;
        for (const path of record.filenames) {
          if (typeof path !== 'string' || basename(path) !== file) continue;
          if (
            (kind === 'bin' || kind === 'example') &&
            !matches(record.executable, path)
          )
            continue;
          const values = reported.get(file) ?? [];
          values.push(path);
          reported.set(file, values);
        }
      }
    },
    selected(scratch: string, release: boolean, file: string) {
      const example = expected.some(
        (a) => a.file === file && a.kind === 'example'
      );
      const path = join(
        scratch,
        host,
        release ? 'release' : 'debug',
        example ? 'examples' : '',
        file
      );
      const candidates = reported.get(file);
      if (candidates?.length !== 1 || !matches(candidates[0], path))
        throw new Error(
          `${member}: expected exactly one matching Cargo artifact for ${file} at ${path}. Check the target and profile.`
        );
      return path;
    },
  };
}
