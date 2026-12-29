import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { CompilePlan } from './local-policy';

// Only the offline index and downloaded archives are shared. Each invocation
// gets its own Cargo locks and unpacked sources, even on a cache hit.
export function registryEnvironment(
  env: NodeJS.ProcessEnv & { CARGO_HOME: string },
  scratch: string
) {
  const base = realpathSync(scratch);
  const home = join(base, 'cargo-home');
  const registry = join(home, 'registry');
  mkdirSync(registry, { recursive: true });
  for (const dir of ['index', 'cache']) {
    const source = realpathSync(join(env.CARGO_HOME, 'registry', dir));
    symlinkSync(
      source,
      join(registry, dir),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
  }
  return {
    ...env,
    CARGO_HOME: home,
    CARGO_ENCODED_RUSTFLAGS: '--remap-path-prefix=' + base + '=/cargo-work',
  };
}

export interface ReviewedCrate {
  id: string;
  checksum: string;
  features: string[];
  executables: string[];
}

// This portable selection is deliberately distinct from the machine-local
// task key. Changing source files should invalidate the build without making
// consumers re-review unchanged third-party code.
export function verifySelection(
  plan: CompilePlan,
  crates: ReviewedCrate[],
  manifests: string[],
  buildScript?: string
) {
  if (!crates.length)
    throw new Error(
      'No crates.io dependencies selected. Remove localCache to build fresh.'
    );
  crates.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const selection = [
    plan.profile,
    plan.options,
    'addon' in plan ? plan.addon : 'rlib',
    manifests.sort(),
    buildScript,
    crates,
  ];
  const actual = createHash('sha256')
    .update(JSON.stringify(selection))
    .digest('hex');
  if (actual === plan.reviewedRegistry) return;
  const executable = crates
    .filter((c) => c.executables.length)
    .map((c) => c.id);
  if (buildScript) executable.push('local build.rs (' + buildScript + ')');
  throw new Error(
    'Review the frozen crates.io selection before enabling local caching. ' +
      'Build scripts and proc macros: ' +
      (executable.join(', ') || 'none') +
      '. reviewedRegistry: ' +
      actual +
      '. Remove localCache to build fresh.'
  );
}
