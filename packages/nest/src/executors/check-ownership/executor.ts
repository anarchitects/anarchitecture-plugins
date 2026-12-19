// SPDX-License-Identifier: MIT
import { logger, type ExecutorContext } from '@nx/devkit';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeOwnership } from '../../utils/ownership/analysis';
import { PlanError } from '../../utils/ownership/plan';
import { compatibleCheck } from '../../utils/ownership/check-target';

export default async function checkOwnership(
  options: { taskGraph?: string },
  context: ExecutorContext
) {
  const strict = Object.hasOwn(options, 'taskGraph');
  try {
    const target = context.target;
    if (!target || target.cache !== false || !compatibleCheck(target)) {
      logger.error(
        'Configure the ownership target with cache false and no outputs, dependencies, continuous execution or persistent options.'
      );
      return { success: false };
    }
    let plan: unknown;
    if (strict) {
      if (!options.taskGraph?.trim()) throw new Error();
      const file = resolve(context.root, options.taskGraph);
      if (!statSync(file).isFile()) throw new Error();
      plan = JSON.parse(readFileSync(file, 'utf8'));
    }
    const result = await analyzeOwnership(context, plan);
    logger.info(
      strict ? 'Nest ownership plan' : 'Nest ownership inventory (advisory)'
    );
    for (const message of result.messages) logger.info(message);
    return { success: result.success };
  } catch (error) {
    // Errors from JSON, Nx and the filesystem can include arguments or secrets.
    if (error instanceof PlanError) logger.error(error.message);
    logger.error(
      strict
        ? 'Cannot verify the workspace or task graph. Export a fresh, complete --graph=stdout plan without overrides and check the file path.'
        : 'Cannot resolve the Nest workspace. Check the project graph, plugin registrations and compiler configurations.'
    );
    return { success: false };
  }
}
