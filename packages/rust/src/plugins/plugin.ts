import {
  readJsonFile,
  type CreateNodes,
  type CreateDependencies,
} from '@nx/devkit';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { discover } from '../utils/discovery';
import { checkRegistrations, localEdges } from '../utils/graph';
import type { RustPluginOptions } from '../utils/options';

export const name = '@anarchitects/nx-rust';

function explicitName(workspaceRoot: string, root: string) {
  const directory = join(workspaceRoot, root);
  const project = join(directory, 'project.json');
  const pkg = join(directory, 'package.json');
  const config = existsSync(project) ? readJsonFile(project) : undefined;
  const projectName = config?.name;
  const packageJson = existsSync(pkg) ? readJsonFile(pkg) : undefined;
  if (
    config?.root &&
    resolve(workspaceRoot, config.root) !== resolve(directory)
  ) {
    throw new Error(
      `${project} claims ${config.root}, but Cargo owns ${root}. Align the project root or separate the projects.`
    );
  }
  if (
    projectName &&
    packageJson?.nx?.name &&
    projectName !== packageJson.nx.name
  ) {
    throw new Error(
      `${project} claims ${projectName} and ${pkg} claims ${packageJson.nx.name}. Align the explicit Nx names or separate the roots.`
    );
  }
  return projectName ?? packageJson?.nx?.name ?? packageJson?.name;
}

export const createNodes: CreateNodes<RustPluginOptions> = [
  '**/Cargo.toml',
  (files, options = {}, { workspaceRoot, nxJsonConfiguration }) => {
    const names = new Map<string, string>();
    return discover(workspaceRoot, files, options).map(
      ({ file, root, projectName, cargo }) => {
        const owner = explicitName(workspaceRoot, root);
        if (owner && projectName && owner !== projectName) {
          throw new Error(
            `${file}: configured project ${projectName} conflicts with explicit owner ${owner}. Update the member mapping.`
          );
        }
        const project = owner ?? projectName ?? `rust-${cargo.packageName}`;
        checkRegistrations(nxJsonConfiguration.plugins, name, file, project);
        if (names.has(project))
          throw new Error(
            `${file} and ${names.get(
              project
            )} both claim ${project}. Assign unique project names.`
          );
        names.set(project, file);
        return [
          file,
          {
            projects: {
              [root]: {
                name: project,
                metadata: { cargo, nxRust: { project, root } },
              },
            },
          },
        ] as const;
      }
    );
  },
];

export const createNodesV2 = createNodes;

export const createDependencies: CreateDependencies<RustPluginOptions> = (
  _,
  context
) => localEdges(context, name);
