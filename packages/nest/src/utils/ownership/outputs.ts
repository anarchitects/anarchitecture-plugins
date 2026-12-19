// SPDX-License-Identifier: MIT
import { lstatSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { getTsBuildInfoEmitOutputFilePath } from 'typescript';
import { readNestCompiler } from '../read-build-outputs';

export function literalPath(root: string, path: string) {
  let current = root;
  for (const segment of path.split('/')) {
    if (
      !/^[\w@.-]+$/.test(segment) ||
      segment.endsWith('.') ||
      ['node_modules', '.git', '.nx', '.yarn'].includes(segment.toLowerCase())
    )
      return false;
    current = join(current, segment);
    if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink())
      return false;
  }
  return true;
}

function contains(parent: string, path: string) {
  return parent === path || path.startsWith(parent + '/');
}

interface CompilerSettings {
  plugins?: unknown[];
  assets?: (string | { outDir?: string; watchAssets?: boolean })[];
  includeLibraryAssets?: string[];
  watchAssets?: boolean;
  deleteOutDir?: boolean;
}

/** Include cleanup and incremental state even when inference cannot cache it. */
export function compilerWrites(root: string, owner: string, member?: string) {
  const {
    nestConfig,
    parsed,
    absoluteRoot,
    realWorkspaceRoot,
    configPath,
    canonicalWorkspacePath,
  } = readNestCompiler(root, owner, member);
  const settings = {
    ...nestConfig.compilerOptions,
    ...(member && nestConfig.projects?.[member]?.compilerOptions),
  };
  const options = parsed?.options;
  const builder = settings.builder;
  const extra = settings as CompilerSettings;
  const workspacePath = (path: string) =>
    relative(realWorkspaceRoot, canonicalWorkspacePath(path) ?? path)
      .split(sep)
      .join('/');
  if (
    !options?.outDir ||
    (member && !/^[\w@][\w@.-]*$/.test(member)) ||
    // Nest's configuration lookup indexes projects by the omitted app name.
    (!member && nestConfig.projects?.['undefined']) ||
    options.noEmit ||
    options.outFile ||
    !literalPath(realWorkspaceRoot, workspacePath(configPath)) ||
    settings.webpack ||
    (typeof builder === 'object' ? builder.type : builder ?? 'tsc') !== 'tsc' ||
    extra.plugins?.length ||
    extra.includeLibraryAssets?.length ||
    extra.watchAssets
  )
    throw new Error('Unverified TypeScript builder');
  const files = [options.outDir];
  if (options.declarationDir) files.push(options.declarationDir);
  const info =
    getTsBuildInfoEmitOutputFilePath(options) ??
    (extra.deleteOutDir && options.tsBuildInfoFile);
  if (info) files.push(info);
  for (const asset of extra.assets ?? []) {
    if (typeof asset === 'string') continue;
    if (asset.watchAssets) throw new Error('Continuous asset copy');
    if (asset.outDir) files.push(resolve(absoluteRoot, asset.outDir));
  }
  return [...new Set(files.map(workspacePath))];
}

export function covered(writes: string[], outputs: string[]) {
  return writes.every((path) => outputs.some((out) => contains(out, path)));
}

export function conflicts(writers: Map<string, string[]>) {
  const ids = [...writers.keys()].sort();
  const findings = new Set<string>();
  for (const [index, a] of ids.entries()) {
    for (const b of ids.slice(index + 1)) {
      for (const left of writers.get(a) ?? []) {
        for (const right of writers.get(b) ?? []) {
          const shared = contains(left, right)
            ? right
            : contains(right, left)
            ? left
            : undefined;
          if (shared)
            findings.add(
              `${a} and ${b} overlap at ${shared}. Select one writer (prefer the named member for all-member builds) or separate outputs and recheck prerequisites.`
            );
          else if (
            contains(left.toLowerCase(), right.toLowerCase()) ||
            contains(right.toLowerCase(), left.toLowerCase())
          )
            findings.add(
              `${a} and ${b} may alias by case. Verify distinct output paths.`
            );
        }
      }
    }
  }
  return [...findings].sort();
}
