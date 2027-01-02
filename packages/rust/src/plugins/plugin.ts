import {
  readJsonFile,
  type CreateNodes,
  type CreateDependencies,
} from '@nx/devkit';
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { discover } from '../utils/discovery';
import { bindingMetadata } from '../utils/binding';
import { checkRegistrations, localEdges } from '../utils/graph';
import {
  name,
  defaults,
  inside,
  type RustPluginOptions,
} from '../utils/options';
import { inferTargets, type Owner } from '../utils/targets';

export { name };

function explicitProject(workspaceRoot: string, root: string) {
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
      `${project} claims ${config.root}, but its directory is ${root}. Align the project root or separate the projects.`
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
  const scripts = Object.keys(packageJson?.scripts ?? {}).filter(
    (key) => packageJson?.nx?.includedScripts?.includes(key) ?? true
  );
  return {
    name: projectName ?? packageJson?.nx?.name ?? packageJson?.name,
    packageName: packageJson?.name,
    explicit: new Set([
      ...Object.keys(config?.targets ?? {}),
      ...Object.keys(packageJson?.nx?.targets ?? {}),
      ...scripts,
    ]),
  };
}

export const createNodes: CreateNodes<RustPluginOptions> = [
  '**/Cargo.toml',
  (files, options = {}, { workspaceRoot, nxJsonConfiguration }) => {
    workspaceRoot = realpathSync(workspaceRoot);
    const names = new Map<string, string>();
    const members = discover(workspaceRoot, files, options);
    const owners = new Map<string, Owner>();
    const resolved = members.map((member) => {
      const { file, root, projectName, cargo, targetNames } = member;
      const {
        name: owner,
        explicit,
        packageName,
      } = explicitProject(workspaceRoot, root);
      if (owner && projectName && owner !== projectName) {
        throw new Error(
          `${file}: configured project ${projectName} conflicts with explicit owner ${owner}. Update the member mapping.`
        );
      }
      const project = owner ?? projectName ?? `rust-${cargo.packageName}`;
      if (names.has(project))
        throw new Error(
          `${file} and ${names.get(
            project
          )} both claim ${project}. Assign unique project names.`
        );
      names.set(project, file);
      const identity = { project, explicit, targetNames, packageName };
      owners.set(root, identity);
      return { member, owner: identity };
    });

    function ownerAt(root: string) {
      const owner = owners.get(root);
      if (owner) return owner;
      if (!inside(workspaceRoot, resolve(workspaceRoot, root))) return;
      const {
        name: project,
        explicit,
        packageName,
      } = explicitProject(workspaceRoot, root);
      if (!project) return;
      const external = { project, explicit, packageName };
      owners.set(root, external);
      return external;
    }

    return resolved.map(({ member, owner }) => {
      const { file, root, cargo } = member;
      const { project } = owner;
      const binding = bindingMetadata(workspaceRoot, member, ownerAt);
      const { targets, actions, staged, nodeTasks, wasmTasks, pythonTasks } =
        inferTargets(
          member,
          owner,
          ownerAt,
          {
            ...defaults,
            ...options.targetNames,
          },
          binding.wasm?.target
        );
      checkRegistrations(
        nxJsonConfiguration.plugins,
        name,
        file,
        project,
        Object.keys(targets)
      );
      return [
        file,
        {
          projects: {
            [root]: {
              name: project,
              targets,
              metadata: {
                cargo,
                nxRust: {
                  project,
                  root,
                  actions,
                  ...(staged && { staged }),
                  selection: member.selection,
                  ...binding,
                  ...(nodeTasks && { nodeTasks }),
                  ...(wasmTasks && { wasmTasks }),
                  ...(pythonTasks && { pythonTasks }),
                },
              },
            },
          },
        },
      ] as const;
    });
  },
];

export const createNodesV2 = createNodes;

export const createDependencies: CreateDependencies<RustPluginOptions> = (
  _,
  context
) => localEdges(context, name);
