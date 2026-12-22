import type { TargetConfiguration } from '@nx/devkit';
import { dirname, join } from 'node:path';
import type { discover } from './discovery';
import { cachePolicy } from './cache';
import { defaults, name, nodeDefaults, type Action } from './options';

type Member = ReturnType<typeof discover>[number];
type Names = Member['targetNames'];

export interface Owner {
  project: string;
  packageName?: string;
  explicit: Set<string>;
  // Absent for a filtered or disabled member under explicit ownership.
  targetNames?: Names;
}

export function inferTargets(
  member: Member,
  owner: Owner,
  ownerAt: (root: string) => Owner | undefined,
  pluginNames: Names
) {
  const { cargo, targetNames, buildDependencies } = member;
  const actions: Record<string, Action> = {};
  const targets: Record<string, TargetConfiguration> = {};
  const workspace = dirname(cargo.workspaceManifest);
  const inputs = [
    '{projectRoot}/**/*',
    '!{projectRoot}/target/**/*',
    '!{projectRoot}/dist/**/*',
    '^default',
    '{workspaceRoot}/nx.json',
    ...['Cargo.toml', 'Cargo.lock', '.cargo/config*', 'rust-toolchain*'].map(
      (file) => '{workspaceRoot}/' + join(workspace, file)
    ),
  ];

  for (const action of Object.keys(defaults) as Action[]) {
    const target = targetNames[action];
    if (!target || owner.explicit.has(target)) continue;
    const dependsOn = [];
    if (action === 'build' || action === 'buildRelease' || action === 'test') {
      const build = action === 'test' ? 'build' : action;
      // Cargo allows a dev-only back edge. Only tests need that producer.
      const manifests =
        action === 'test' ? cargo.localDependencies : buildDependencies;
      for (const path of manifests) {
        const dependency = ownerAt(dirname(path));
        if (!dependency) {
          throw new Error(
            `${member.file} (${owner.project}:${target}) depends on ${path} without a known Nx owner. Include the crate or declare a project at its exact root.`
          );
        }
        const inferred = dependency.targetNames?.[build];
        const producer = inferred || pluginNames[build] || defaults[build];
        if (!inferred && !dependency.explicit.has(producer)) {
          throw new Error(
            `${owner.project}:${target} requires ${dependency.project}:${producer} at ${path}. Enable ${build} or declare an explicit equivalent.`
          );
        }
        dependsOn.push({ projects: [dependency.project], target: producer });
      }
    }
    actions[target] = action;
    targets[target] = {
      executor: `${name}:cargo`,
      inputs,
      outputs: [],
      cache: false,
      ...(member.selection && (action === 'build' || action === 'buildRelease')
        ? cachePolicy(member.selection, action, cargo.workspaceManifest)
        : {}),
      dependsOn,
      metadata: { technologies: ['rust'], description: descriptions[action] },
    };
  }
  const tasks = member.binding?.options.tasks;
  const nodeTasks = tasks && inferNodeTasks(member, owner, targets, tasks);
  return { targets, actions, nodeTasks };
}

// Keep the declared files on their single real producer. These aggregate
// targets schedule existing work and never own a second copy of the output.
function inferNodeTasks(
  member: Member,
  owner: Owner,
  targets: Record<string, TargetConfiguration>,
  tasks: import('./options').NodeTasks
) {
  const { build, test, prepare, producer } = { ...nodeDefaults, ...tasks };
  const aliases: Record<string, string> = {};
  const inferred = new Set<string>();
  const context = `${member.file} (${owner.project}) nodeApi.tasks`;
  for (const target of [build, test, prepare]) {
    if (!target) continue;
    if (inferred.has(target) || Object.hasOwn(targets, target)) {
      throw new Error(
        `${context}: multiple actions claim ${target}. Rename or disable one action.`
      );
    }
    inferred.add(target);
  }
  function schedule(
    target: string | false,
    dependency: string | false,
    description: string
  ) {
    if (!target || owner.explicit.has(target)) return;
    if (!dependency || dependency === target) {
      throw new Error(
        `${context}: ${target} needs a distinct producer. Configure the underlying target or disable this action.`
      );
    }
    aliases[target] = dependency;
    targets[target] = {
      executor: 'nx:noop',
      dependsOn: [dependency],
      cache: false,
      outputs: [],
      metadata: { technologies: ['rust', 'node'], description },
    };
  }
  const source = producer ?? member.targetNames.build;
  schedule(build, source, 'Build the Node-API binding.');
  schedule(test, member.targetNames.test, 'Test the Node-API binding.');
  schedule(
    prepare,
    build || source,
    'Wait for binding artifacts before assembly.'
  );
  const artifact =
    prepare && Object.hasOwn(aliases, prepare)
      ? build && owner.explicit.has(build)
        ? build
        : source
      : undefined;
  if (
    source &&
    Object.hasOwn(aliases, source) &&
    (artifact || (build && Object.hasOwn(aliases, build)))
  ) {
    throw new Error(
      `${context}: ${source} is an inferred alias. Select an independent producer.`
    );
  }
  return { aliases, artifact };
}

const descriptions: Record<Action, string> = {
  build: 'Build this Cargo package with the dev profile.',
  buildRelease: 'Build this Cargo package with the release profile.',
  check: 'Check this Cargo package.',
  test: 'Run Cargo tests with the test profile.',
  lint: 'Run Clippy for this Cargo package.',
  format: 'Check formatting with rustfmt without writing files.',
};
