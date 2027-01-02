import { ExecutorContext } from '@nx/devkit';

import { HealthExecutorOptions } from './types.js';
import { runGovernance } from '../plugin/run-governance.js';

export async function runGovernanceExecutor(
  options: HealthExecutorOptions,
  context: ExecutorContext,
  reportType: 'health' | 'boundaries' | 'ownership' | 'architecture'
): Promise<{ success: boolean }> {
  if (
    options.nativeConformance &&
    (reportType !== 'health' || context.target?.cache !== false)
  ) {
    throw new Error(
      'Use nativeConformance on an explicit repo-health target with cache: false.'
    );
  }
  const result = await runGovernance({
    ...(options.nativeConformance && { nativeConformance: true }),
    profile: options.profile,
    output: options.output,
    failOnViolation: options.failOnViolation,
    conformanceJson: options.conformanceJson,
    reportType,
  });

  return { success: result.success };
}
