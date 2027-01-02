import type { TargetConfiguration } from '@nx/devkit';
import { posix } from 'node:path';
import type { discover } from './discovery';
import { localCacheTargets, type WasmCachePlan } from './local-policy';
import { cachePolicy } from './cache';
import { rustHost } from './host';
import { stagedBuild, type StagePlan } from './staged-build';
import {
  defaults,
  name,
  nodeDefaults,
  wasmDefaults,
  type Action,
  type PythonTasks,
} from './options';
import {
  type NativePlan,
  validateSharedInputs,
  nativePlan,
  packageIdentity,
  stageTargets,
} from './native';
import { validateBuildOptions } from './command';

type Member = ReturnType<typeof discover>[number];
type Names = Member['targetNames'];
type BindingNames = Record<keyof typeof nodeDefaults, string | false> & {
  producer?: string;
};
type Dependency = string | { projects: string[]; target: string };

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
  pluginNames: Names,
  library?: string
) {
  const { cargo, targetNames, buildDependencies } = member;
  const actions: Record<string, Action> = {};
  const staged: Record<string, StagePlan> = {};
  const targets: Record<string, TargetConfiguration> = {};
  const workspace = posix.dirname(cargo.workspaceManifest);
  const inputs = [
    '{projectRoot}/**/*',
    '!{projectRoot}/target/**/*',
    '!{projectRoot}/dist/**/*',
    '^default',
    '{workspaceRoot}/nx.json',
    ...['Cargo.toml', 'Cargo.lock', '.cargo/config*', 'rust-toolchain*'].map(
      (file) => '{workspaceRoot}/' + posix.join(workspace, file)
    ),
  ];

  function cargoTarget(target: string, action: Action) {
    const dependsOn = [];
    if (action === 'build' || action === 'buildRelease' || action === 'test') {
      const build = action === 'test' ? 'build' : action;
      // Cargo allows a dev-only back edge. Only tests need that producer.
      const manifests =
        action === 'test' ? cargo.localDependencies : buildDependencies;
      for (const path of manifests) {
        const dependency = ownerAt(posix.dirname(path));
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
  for (const action of Object.keys(defaults) as Action[]) {
    const target = targetNames[action];
    if (!target || owner.explicit.has(target)) continue;
    cargoTarget(target, action);
    if (member.staging && (action === 'build' || action === 'buildRelease')) {
      const { pkg, profiles } = member.staging;
      const config = profiles[action === 'build' ? 'dev' : 'release'];
      if (!config) continue;
      const plan = stagedBuild(pkg, member.root, member.cwd, config);
      if (config.localCache) {
        const { sharedInputs = [] } = config.localCache;
        validateSharedInputs(sharedInputs, 'stageBuilds.localCache');
        const compile = target + '-compile';
        for (const helper of [compile, target + '-check']) {
          if (
            owner.explicit.has(helper) ||
            Object.hasOwn(targets, helper) ||
            Object.values(targetNames).includes(helper)
          )
            throw new Error(
              helper + ' is already owned. Rename the stageBuilds target.'
            );
        }
        const cache = {
          ...plan,
          build: target,
          profile: action === 'build' ? 'dev' : 'release',
          manifest: member.file,
          workspaceManifest: cargo.workspaceManifest,
          dependencies: targets[target].dependsOn,
          sharedInputs,
          ...(config.localCache.reviewedRegistry && {
            reviewedRegistry: config.localCache.reviewedRegistry,
          }),
        };
        staged[compile] = cache;
        delete actions[target];
        actions[compile] = action;
        const { metadata } = targets[target];
        Object.assign(targets, localCacheTargets(cache));
        targets[target].metadata = metadata;
        continue;
      }
      staged[target] = plan;
      targets[target].options = plan.options;
      targets[target].outputs = ['{workspaceRoot}/' + plan.outputPath];
    }
  }
  const node = member.nodeApi?.options;
  const wasm = member.wasm?.options;
  const python = member.python?.options.tasks;
  const nodeNames =
    node?.tasks || node?.native
      ? { ...nodeDefaults, ...node.tasks }
      : undefined;
  const wasmNames =
    wasm?.tasks || wasm?.execution
      ? { ...wasmDefaults, ...(wasm.tasks || {}) }
      : undefined;
  const infer = (kind: 'nodeApi' | 'wasm', names: BindingNames) =>
    inferBindingTasks(
      kind,
      names,
      kind === 'nodeApi' ? wasmNames : nodeNames,
      member,
      owner,
      targets,
      cargoTarget,
      library
    );
  return {
    targets,
    actions,
    staged: Object.keys(staged).length ? staged : undefined,
    nodeTasks: nodeNames && infer('nodeApi', nodeNames),
    wasmTasks: wasmNames && infer('wasm', wasmNames),
    pythonTasks: python
      ? inferPythonTasks(member, owner, targets, python)
      : undefined,
  };
}

// Only the producer owns files. Scheduling aliases never claim another copy.
function bindingAliases(
  kind: 'wasm' | 'nodeApi' | 'python',
  { build, test, prepare }: BindingNames,
  member: Member,
  owner: Owner,
  targets: Record<string, TargetConfiguration>
) {
  const aliases: Record<string, Dependency> = {};
  const inferred = new Set<string>();
  const context = `${member.file} (${owner.project}) ${kind}.tasks`;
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
    dependency: Dependency | false,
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
      metadata: {
        technologies: ['rust', kind === 'nodeApi' ? 'node' : kind],
        description,
      },
    };
  }
  return { aliases, schedule, context, inferred };
}

function inferPythonTasks(
  member: Member,
  owner: Owner,
  targets: Record<string, TargetConfiguration>,
  tasks: PythonTasks
) {
  const names = {
    build: 'python-build',
    test: 'python-test',
    prepare: 'python-prepare',
    ...tasks,
  };
  const { build, test, prepare, producer, producerProject } = names;
  const { aliases, schedule } = bindingAliases(
    'python',
    names,
    member,
    owner,
    targets
  );
  // An explicit binding build takes precedence, just as for Node-API and WASM.
  const explicit = build && owner.explicit.has(build) ? build : undefined;
  const artifact = explicit ?? producer;
  const project = explicit ? owner.project : producerProject ?? owner.project;
  const dependency =
    artifact && project !== owner.project
      ? { projects: [project], target: artifact }
      : artifact || false;
  schedule(
    build,
    dependency,
    'Build the wheel with the selected Python producer.'
  );
  schedule(
    test,
    member.targetNames.test,
    'Run the binding’s host Cargo tests.'
  );
  schedule(
    prepare,
    build || dependency,
    'Wait for the Python wheel before consumer checks.'
  );
  return {
    aliases,
    artifact: build || prepare ? artifact : undefined,
    project,
  };
}

function inferBindingTasks(
  kind: 'wasm' | 'nodeApi',
  names: BindingNames,
  other: BindingNames | undefined,
  member: Member,
  owner: Owner,
  targets: Record<string, TargetConfiguration>,
  cargoTarget: (target: string, action: Action) => void,
  library?: string
) {
  const { build, test, prepare, producer } = names;
  // Producers can refer to existing tasks, including generated cache helpers.
  function checkClaim(target: string | false) {
    if (target && other && Object.values(other).includes(target))
      throw new Error(
        `${member.file}: nodeApi and wasm both claim ${target}. Rename or disable one binding task.`
      );
  }
  Object.values(names).forEach(checkClaim);
  const wasm = kind === 'wasm' ? member.wasm?.options : undefined;
  const binding = wasm ? 'WASM' : 'Node-API';
  const { aliases, schedule, context, inferred } = bindingAliases(
    kind,
    names,
    member,
    owner,
    targets
  );
  if (wasm?.execution && member.wasm) {
    if (!build || producer || owner.explicit.has(build) || member.selection)
      throw new Error(
        `${context}: execution needs its own enabled build target. Rename it or remove wasm.execution to use an existing producer or cacheBuilds.`
      );
    const { profile = 'dev', localCache, ...features } = wasm.execution;
    if (profile !== 'dev' && profile !== 'release')
      throw new Error('wasm.execution.profile must be dev or release.');
    const { pkg } = member.wasm;
    const runtimes = pkg.dependencies.filter(
      (dep) => dep.normal && dep.name === 'wasm-bindgen'
    );
    if (runtimes.length !== 1)
      throw new Error(
        `${context}: execution requires one resolved wasm-bindgen version.`
      );
    const options = validateBuildOptions(features);
    const action = profile === 'release' ? 'buildRelease' : 'build';
    const generate = localCache ? build + '-generate' : build;
    if (localCache) {
      for (const key of [generate, build + '-check']) {
        checkClaim(key);
        if (
          inferred.has(key) ||
          owner.explicit.has(key) ||
          Object.hasOwn(targets, key)
        )
          throw new Error(
            context + ': ' + key + ' is already owned. Rename the WASM build.'
          );
      }
    }
    cargoTarget(generate, action);
    const selection = {
      profile,
      options,
      packageId: packageIdentity(pkg.id),
      version: runtimes[0].version,
    };
    let cache: WasmCachePlan | undefined;
    if (localCache) {
      if (!library) throw new Error('Missing WASM library name.');
      cache = {
        ...selection,
        host: rustHost(member.cwd),
        build,
        library,
        target: 'wasm32-unknown-unknown',
        workspaceManifest: member.cargo.workspaceManifest,
        manifest: member.file,
        outputPath: wasm.outputPath,
        dependencies: targets[generate].dependsOn,
      };
      Object.assign(targets, localCacheTargets(cache));
    } else {
      targets[build].options = options;
      targets[build].outputs = ['{workspaceRoot}/' + wasm.outputPath];
    }
    const execution = {
      ...selection,
      build: generate,
      ...(cache && { cache }),
    };
    targets[build].metadata = {
      technologies: ['rust', 'wasm'],
      description:
        'Build and stage the web binding with Cargo and wasm-bindgen.',
    };
    if (test && !owner.explicit.has(test)) {
      cargoTarget(test, 'test');
      targets[test].options = options;
    }
    schedule(
      prepare,
      build,
      'Wait for the staged web binding before assembly.'
    );
    return { aliases, artifact: build, execution };
  }
  if (kind === 'nodeApi' && member.nodeApi?.options.native) {
    const config = member.nodeApi.options.native;
    if (!build || producer || owner.explicit.has(build) || member.selection) {
      throw new Error(
        `${context}: native needs its own enabled build target. Rename the build, or remove native to use an explicit producer or cacheBuilds.`
      );
    }
    const compile = config.localCache ? build + '-compile' : build;
    if (config.localCache) {
      for (const helper of [compile, build + '-check']) {
        checkClaim(helper);
        if (
          inferred.has(helper) ||
          owner.explicit.has(helper) ||
          Object.hasOwn(targets, helper)
        )
          throw new Error(
            context +
              ': ' +
              helper +
              ' is already owned. Rename the Node-API build.'
          );
      }
    }
    const native: NativePlan = nativePlan(
      config,
      compile,
      member.root,
      member.nodeApi.pkg.id,
      member.cwd,
      test,
      member.cargo.workspaceManifest,
      member.nodeApi.options.packageJson
    );
    cargoTarget(
      compile,
      config.profile === 'release' ? 'buildRelease' : 'build'
    );
    const task = targets[compile];
    if (config.localCache) {
      const { sharedInputs = [], reviewedRegistry } = config.localCache;
      validateSharedInputs(sharedInputs, 'nodeApi.native.localCache');
      native.cache = {
        host: rustHost(member.cwd, native.options.target),
        build,
        sharedInputs,
        reviewedRegistry,
        manifest: member.file,
        workspaceManifest: member.cargo.workspaceManifest,
        dependencies: task.dependsOn,
        profile: 'release',
        addon: native.addon,
        declarations: native.declarations,
        packageJson: member.nodeApi.options.packageJson,
        outputPath: native.outputPath,
        packageId: native.packageId,
        options: native.options,
      };
      Object.assign(targets, localCacheTargets(native.cache));
    } else {
      task.options = native.options;
      task.outputs = ['{workspaceRoot}/' + native.outputPath];
      task.inputs = [
        ...(task.inputs ?? []),
        ...native.declarations.map((file) => '{workspaceRoot}/' + file),
      ];
    }
    targets[build].metadata = {
      technologies: ['rust', 'node'],
      description:
        'Build and stage the Node-API addon and selected declarations.',
    };
    if (test && !owner.explicit.has(test)) {
      cargoTarget(test, 'test');
      targets[test].options = native.options;
    }
    schedule(prepare, build, 'Wait for binding artifacts before assembly.');
    for (const [key, task] of Object.entries(stageTargets(native))) {
      checkClaim(key);
      if (owner.explicit.has(key) || Object.hasOwn(targets, key))
        throw new Error(
          context +
            ': ' +
            key +
            ' is already owned. Rename localStage.targetName.'
        );
      targets[key] = task;
    }
    return { aliases, artifact: build, native };
  }
  // A host Cargo build cannot produce browser assets. Require a real
  // staging target when opting into WASM scheduling.
  const source = producer ?? (wasm ? false : member.targetNames.build);
  schedule(build, source, `Build the ${binding} binding.`);
  schedule(
    test,
    member.targetNames.test,
    wasm ? 'Run the binding’s host Cargo tests.' : 'Test the Node-API binding.'
  );
  schedule(
    prepare,
    build || source,
    'Wait for binding artifacts before assembly.'
  );
  const artifact =
    (wasm && build) || (prepare && Object.hasOwn(aliases, prepare))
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
