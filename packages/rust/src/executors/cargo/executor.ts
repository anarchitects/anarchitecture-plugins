import type { ExecutorContext } from '@nx/devkit';
import { cargoCommand, type CargoOptions } from '../../utils/command';
import { runCargo } from '../../utils/run-cargo';

export default async function cargo(
  options: CargoOptions,
  context: ExecutorContext
) {
  const { args, cwd, member } = cargoCommand(options, context);
  return { success: await runCargo(args, cwd, member) };
}
