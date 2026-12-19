// SPDX-License-Identifier: MIT
import type { TargetConfiguration } from '@nx/devkit';

export const checkTarget = {
  executor: '@anarchitects/nest:check-ownership',
  cache: false,
};

export function compatibleCheck(target: TargetConfiguration) {
  return (
    (!target.executor || target.executor === checkTarget.executor) &&
    !target.command &&
    !target.continuous &&
    !target.cache &&
    !target.outputs?.length &&
    !target.dependsOn?.length &&
    !target.syncGenerators?.length &&
    !target.defaultConfiguration &&
    !Object.keys(target.options ?? {}).length &&
    !Object.keys(target.configurations ?? {}).length
  );
}
