import type { TargetConfiguration } from '@nx/devkit';
import type { validateBuildOptions } from './command';
import { name } from './options';

export interface WasmCachePlan {
  build: string;
  library: string;
  target: 'wasm32-unknown-unknown';
  packageId: string;
  version: string;
  profile: string;
  options: ReturnType<typeof validateBuildOptions>;
  workspaceManifest: string;
  manifest: string;
  outputPath: string;
  dependencies: TargetConfiguration['dependsOn'];
}

// A cache hit skips the executor. Compute live inputs before lookup and
// verify the result in the public build before any consumer can use it.
export function wasmCacheTargets(
  plan: WasmCachePlan
): Record<string, TargetConfiguration> {
  const { build, outputPath, dependencies, options } = plan;
  const check = build + '-check';
  const generate = build + '-generate';
  const output = '{workspaceRoot}/' + outputPath;
  const stage = { executor: name + ':stage', inputs: [], cache: false };
  return {
    [check]: {
      ...stage,
      dependsOn: dependencies,
      outputs: [output + '-inputs'],
    },
    [generate]: {
      executor: name + ':cargo',
      cache: true,
      dependsOn: [check],
      options,
      inputs: [
        { dependentTasksOutputFiles: '**/*' },
        { env: 'NX_NO_CLOUD' },
        { env: 'NX_DISABLE_REMOTE_CACHE' },
        { env: 'NX_DAEMON' },
      ],
      outputs: [output + '-generated'],
    },
    [build]: { ...stage, dependsOn: [generate], outputs: [output] },
  };
}
