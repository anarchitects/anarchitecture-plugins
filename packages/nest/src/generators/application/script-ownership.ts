// SPDX-License-Identifier: MIT
import { readJson, type NxJsonConfiguration, type Tree } from '@nx/devkit';
import type { AdditiveTransform } from '../../generation-adapter/additive-transform';
import { nestLifecycleTargets } from '../../utils/plugin-registration';

export function planApplicationScriptOwnership(
  tree: Tree,
  root: string,
  plugins: NonNullable<NxJsonConfiguration['plugins']>,
  fresh: boolean
): ((guard: AdditiveTransform) => void) | undefined {
  const targets = nestLifecycleTargets(plugins, root);
  if (!targets.size) return;

  const manifestPath = `${root}/package.json`;
  const projectPath = `${root}/project.json`;
  const priorNx = tree.exists(manifestPath)
    ? readJson(tree, manifestPath).nx
    : undefined;
  const projectTargets = tree.exists(projectPath)
    ? readJson(tree, projectPath).targets
    : undefined;
  for (const name of targets.keys()) {
    for (const target of [projectTargets?.[name], priorNx?.targets?.[name]]) {
      if (
        typeof target === 'string' ||
        target?.executor ||
        target?.command ||
        target?.options?.command ||
        target?.options?.commands
      ) {
        throw new Error(
          `Nx target "${name}" at ${root} already has an explicit owner. Choose distinct inferred names or an empty destination.`
        );
      }
    }
  }

  // Repeats verify the previous overlay. A legacy app keeps ordinary Nx script discovery.
  if (!fresh && priorNx?.includedScripts === undefined) return;
  return (guard) => {
    const { scripts } = guard.readJson<{ scripts: Record<string, string> }>(
      manifestPath
    );
    const names = Object.keys(scripts);
    const includedScripts = names.filter((name) => {
      const lifecycle = targets.get(name);
      if (!lifecycle) return true;
      if (name !== lifecycle || scripts[name] !== `nest ${lifecycle}`) {
        throw new Error(
          `Nx target "${name}" at ${root} conflicts with the generated script "${scripts[name]}". Configure distinct Nest target names.`
        );
      }
      return false;
    });
    if (
      priorNx?.includedScripts !== undefined &&
      JSON.stringify(priorNx.includedScripts) !==
        JSON.stringify(includedScripts)
    ) {
      throw new Error(
        `Conflicting nx.includedScripts in ${manifestPath}. Preserve the existing script selection or generate in an empty destination.`
      );
    }
    if (includedScripts.length < names.length)
      guard.addJsonProperties(manifestPath, { nx: { includedScripts } });
  };
}
