import type { ExecutorContext } from '@nx/devkit';
import { realpathSync } from 'node:fs';
import { checkSnapshot, stageFiles } from '../../utils/local-stage';
import type { LocalPlan } from '../../utils/native-inputs';

export default async function stage(
  options: Record<string, never>,
  context: ExecutorContext
) {
  const { projectName, targetName, projectGraph } = context;
  const plan: LocalPlan | undefined = projectName
    ? projectGraph.nodes[projectName]?.data.metadata?.nxRust?.nodeTasks?.native
    : undefined;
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
  if (targetName === target + '-check') checkSnapshot(root, plan);
  else stageFiles(root, plan, targetName !== target);
  return { success: true };
}
