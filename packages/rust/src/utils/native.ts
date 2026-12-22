import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { nativeTarget, validateBuildOptions } from './command';
import type { NativeOptions } from './options';

// Cargo IDs are opaque and can contain absolute machine paths. Compare the
// exact resolved ID without putting those paths in the Nx project graph.
export function packageIdentity(id: string) {
  return createHash('sha256').update(id).digest('hex');
}

export function nativePlan(
  config: NativeOptions,
  build: string,
  project: string,
  id: string,
  test: string | false = false
) {
  const { outputPath, addon, declarations = [], profile = 'dev' } = config;
  validateNativePaths(project, outputPath, addon, declarations);
  if (profile !== 'dev' && profile !== 'release')
    throw new Error('nodeApi.native.profile must be dev or release.');
  return {
    build,
    test,
    outputPath,
    addon,
    declarations,
    packageId: packageIdentity(id),
    options: validateBuildOptions({
      ...config,
      target: config.target ?? nativeTarget,
    }),
  };
}

export type NativePlan = ReturnType<typeof nativePlan>;

export function validateNativePaths(
  project: string,
  output: string,
  addon: string,
  declarations: string[]
) {
  // Literal paths only. Nx interprets globs and substitution tokens in outputs.
  const literal = (value: string) =>
    typeof value === 'string' &&
    value.split('/').every((part) => /^[\w@][\w .@+-]*$/.test(part));
  if (
    !literal(output) ||
    !(
      output.startsWith('dist/') ||
      output.startsWith(join(project, 'dist') + '/')
    )
  )
    throw new Error(
      'nodeApi.native.outputPath must be a dedicated subdirectory of workspace or binding dist, relative to the Nx root.'
    );
  if (!literal(addon) || basename(addon) !== addon || !addon.endsWith('.node'))
    throw new Error('nodeApi.native.addon must be a single .node filename.');
  if (
    !Array.isArray(declarations) ||
    declarations.some(
      (file) =>
        !literal(file) ||
        !/\.d\.[cm]?ts$/.test(file) ||
        file.split('/').some((part) => part.toLowerCase() === 'dist')
    )
  )
    throw new Error(
      'nodeApi.native.declarations must list workspace-relative source declaration files outside dist.'
    );
  const names = declarations.map((file) => basename(file).toLowerCase());
  if (new Set(names).size !== names.length)
    throw new Error(
      'Node-API declarations need distinct destination filenames.'
    );
}
