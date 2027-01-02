import { ExecutorContext } from '@nx/devkit';

import { runGovernanceExecutor } from '../shared.js';
import { HealthExecutorOptions } from '../types.js';

export default async function repoHealthExecutor(
  options: HealthExecutorOptions,
  context: ExecutorContext
): Promise<{ success: boolean }> {
  return runGovernanceExecutor(options, context, 'health');
}
