import type { TargetConfiguration } from '@nx/devkit';
import type { validateBuildOptions } from './command';
import type { CachedBuild } from './staged-build';
import { name } from './options';
import { cacheableHost, type Host } from './host';

export interface CachePlan {
  host: Host;
  build: string;
  packageId: string;
  profile: string;
  options: ReturnType<typeof validateBuildOptions>;
  workspaceManifest: string;
  manifest: string;
  outputPath: string;
  dependencies: TargetConfiguration['dependsOn'];
}

export interface AddonCachePlan extends CachePlan {
  sharedInputs: string[];
  reviewedRegistry: string;
  addon: string;
  declarations: string[];
  packageJson: string;
}

export type CompilePlan = CachedBuild | AddonCachePlan;

export interface WasmCachePlan extends CachePlan {
  library: string;
  target: 'wasm32-unknown-unknown';
  version: string;
}

export function canRestore(plan: WasmCachePlan | CompilePlan) {
  return cacheableHost(
    plan.host,
    'target' in plan ? 'wasm' : plan.reviewedRegistry ? 'registry' : 'native'
  );
}

// A cache hit skips the executor. Compute live inputs before lookup and
// verify the result in the public build before any consumer can use it.
export function localCacheTargets(
  plan: WasmCachePlan | CompilePlan
): Record<string, TargetConfiguration> {
  const { build, outputPath, dependencies, options } = plan;
  const staged = 'sharedInputs' in plan;
  const check = build + '-check';
  const generate = build + (staged ? '-compile' : '-generate');
  const output = '{workspaceRoot}/' + outputPath;
  const stage = {
    executor: name + ':stage',
    inputs: ('addon' in plan
      ? [...plan.sharedInputs, ...plan.declarations, plan.packageJson]
      : staged
      ? plan.sharedInputs
      : []
    ).map((file) => '{workspaceRoot}/' + file),
    cache: false,
  };
  return {
    [check]: {
      ...stage,
      dependsOn: dependencies,
      outputs: [output + '-inputs'],
    },
    [generate]: {
      executor: name + ':cargo',
      cache: canRestore(plan),
      dependsOn: [check],
      options,
      inputs: [
        { dependentTasksOutputFiles: '**/*' },
        { env: 'NX_NO_CLOUD' },
        { env: 'NX_DISABLE_REMOTE_CACHE' },
        { env: 'NX_DAEMON' },
      ],
      outputs: [output + (staged ? '-compiled' : '-generated')],
    },
    [build]: { ...stage, dependsOn: [generate], outputs: [output] },
  };
}
