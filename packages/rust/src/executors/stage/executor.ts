import type { ExecutorContext } from '@nx/devkit';
import { realpathSync } from 'node:fs';
import { checkSnapshot, stageFiles } from '../../utils/local-stage';
import { checkWasmInputs, stageWasm } from '../../utils/wasm-cache';
import {
  canRestore,
  type AddonCachePlan,
  type WasmCachePlan,
} from '../../utils/local-policy';
import { cacheableHost, type Host } from '../../utils/host';
import { stagedCache, type StagePlan } from '../../utils/staged-build';
import type { LocalPlan } from '../../utils/native-inputs';

export default async function stage(
  options: Record<string, never>,
  context: ExecutorContext
) {
  const { projectName, targetName, projectGraph } = context;
  const metadata = projectName
    ? projectGraph.nodes[projectName]?.data.metadata?.nxRust
    : undefined;
  function fresh(host: Host) {
    console.warn(
      `nx-rust: running ${projectName}:${targetName} fresh. Local cache restoration is unverified for this profile on ${host}.`
    );
  }
  const builds: Record<string, StagePlan> = metadata?.staged ?? {};
  const addon: AddonCachePlan | undefined = metadata?.nodeTasks?.native?.cache;
  for (const build of [...Object.values(builds), addon]) {
    if (
      build &&
      'sharedInputs' in build &&
      !Object.keys(options).length &&
      (targetName === build.build || targetName === build.build + '-check')
    ) {
      const cache = stagedCache(realpathSync(context.root), build);
      if (targetName === build.build) cache.publish();
      else {
        if (!canRestore(build)) fresh(build.host);
        cache.check();
      }
      return { success: true };
    }
  }
  const web: WasmCachePlan | undefined = metadata?.wasmTasks?.execution?.cache;
  if (
    web &&
    !Object.keys(options).length &&
    (targetName === web.build || targetName === web.build + '-check')
  ) {
    const root = realpathSync(context.root);
    if (targetName === web.build) stageWasm(root, web);
    else {
      if (!canRestore(web)) fresh(web.host);
      checkWasmInputs(root, web);
    }
    return { success: true };
  }
  const plan: LocalPlan | undefined = metadata?.nodeTasks?.native;
  const target = plan?.stage?.targetName;
  if (
    !plan ||
    !target ||
    Object.keys(options).length ||
    (targetName !== target &&
      targetName !== target + '-copy' &&
      targetName !== target + '-check')
  )
    throw new Error('Use an inferred localStage target without overrides.');
  const root = realpathSync(context.root);
  if (targetName === target + '-check') {
    if (!cacheableHost(plan.stage.host)) fresh(plan.stage.host);
    checkSnapshot(root, plan);
  } else stageFiles(root, plan, targetName !== target);
  return { success: true };
}
