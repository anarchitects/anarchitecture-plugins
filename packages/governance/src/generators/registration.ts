import { updateJson, type Tree } from '@nx/devkit';
import type { GovernanceExtensionRegistration } from '../extensions/config.js';
import {
  resolveGovernanceRegistration,
  type GovernanceNxJson,
} from '../nx-host/extensions/config.js';

export function updateRegistration(
  tree: Tree,
  edit?: (extensions: GovernanceExtensionRegistration[]) => void
): void {
  updateJson<GovernanceNxJson>(tree, 'nx.json', (json) => {
    const { plugins, index, entry, options, extensions } =
      resolveGovernanceRegistration(json);
    edit?.(extensions);
    const next = [...plugins];
    next[index < 0 ? next.length : index] = {
      ...entry,
      options: { ...options, extensions },
    };
    const updated = { ...json, plugins: next };
    delete updated.governance;
    return updated;
  });
}
