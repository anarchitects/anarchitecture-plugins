import { readJsonFile, type CreateNodes } from '@nx/devkit';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { discover } from './discovery';
import type { RustPluginOptions } from './options';

export type { RustMemberOptions, RustPluginOptions } from './options';

export const name = '@anarchitects/nx-rust';

function explicitName(directory: string) {
  const project = join(directory, 'project.json');
  const pkg = join(directory, 'package.json');
  const projectName = existsSync(project)
    ? readJsonFile(project).name
    : undefined;
  const packageJson = existsSync(pkg) ? readJsonFile(pkg) : undefined;
  return projectName ?? packageJson?.nx?.name ?? packageJson?.name;
}

export const createNodes: CreateNodes<RustPluginOptions> = [
  '**/Cargo.toml',
  (files, options = {}, { workspaceRoot }) => {
    const names = new Map<string, string>();
    return discover(workspaceRoot, files, options).map(
      ({ file, root, projectName, cargo }) => {
        const owner = explicitName(join(workspaceRoot, root));
        if (owner && projectName && owner !== projectName) {
          throw new Error(
            `${file}: configured project ${projectName} conflicts with explicit owner ${owner}. Update the member mapping.`
          );
        }
        const name = owner ?? projectName ?? `rust-${cargo.packageName}`;
        if (names.has(name))
          throw new Error(
            `${file} and ${names.get(
              name
            )} both claim ${name}. Assign unique project names.`
          );
        names.set(name, file);
        return [
          file,
          { projects: { [root]: { name, metadata: { cargo } } } },
        ] as const;
      }
    );
  },
];

export const createNodesV2 = createNodes;
