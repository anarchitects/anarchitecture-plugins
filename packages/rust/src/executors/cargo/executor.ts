import type { ExecutorContext } from '@nx/devkit';
import { cargoCommand, type CargoOptions } from '../../utils/command';
import { runCargo } from '../../utils/run-cargo';
import { staging } from '../../utils/stage';

export default async function cargo(
  options: CargoOptions,
  context: ExecutorContext
) {
  const command = cargoCommand(options, context);
  return {
    success: await runCargo(command, staging(command, options, context.root)),
  };
}
