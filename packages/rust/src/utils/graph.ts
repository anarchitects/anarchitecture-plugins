import {
  DependencyType,
  validateDependency,
  type CreateDependenciesContext,
  type ImplicitDependency,
  type PluginConfiguration,
} from '@nx/devkit';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, matchesGlob, posix, relative } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { inside } from './options';
import { outputValidator } from './outputs';
import type { inferTargets } from './targets';
import type { pythonMetadata } from './python';

// Nx exposes the final identity, but not a name overwritten by a later
// provider. Don't overwrite a possible earlier claim on a Cargo manifest.
export function checkRegistrations(
  plugins: PluginConfiguration[] = [],
  provider: string,
  file: string,
  project: string,
  targets: string[]
) {
  const registrations = plugins.map((p) =>
    typeof p === 'string' ? { plugin: p } : p
  );
  const matches = (pattern: string) => matchesGlob(file, pattern);
  const candidates = registrations.filter(
    (p) => (!p.include || p.include.some(matches)) && !p.exclude?.some(matches)
  );
  const index = candidates.findIndex((p) => p.plugin === provider);
  if (index < 0) return;
  const other =
    index > 0
      ? candidates[0]
      : candidates.slice(1).find((p) => p.plugin === provider);
  if (other) {
    throw new Error(
      `${file} (${project}, targets: ${targets.join(
        ', '
      )}): ${provider} cannot verify ownership alongside plugins[${registrations.indexOf(
        other
      )}] ${
        other.plugin
      }. Register ${provider} first and filter competing providers to disjoint manifests, or disable this member.`
    );
  }
}

function manifestOwners(
  root: string,
  projects: CreateDependenciesContext['projects'],
  selected: Set<string>
) {
  const owners = new Map<string, string>();
  for (const [name, project] of Object.entries(projects)) {
    const file = join(root, project.root, 'Cargo.toml');
    if (!existsSync(file)) continue;
    const manifest = realpathSync(file);
    if (!selected.has(manifest)) continue;
    const previous = owners.get(manifest);
    if (previous) {
      throw new Error(
        `${manifest}: ${previous} (${projects[previous].root}) and ${name} (${project.root}) claim the same crate. Assign distinct roots or exclude one owner.`
      );
    }
    owners.set(manifest, name);
  }
  return owners;
}

function distributionOwner(
  projects: CreateDependenciesContext['projects'],
  source: string,
  { project, packageJson }: { project: string; packageJson: string }
) {
  if (projects[project]?.root !== dirname(packageJson)) {
    throw new Error(
      `${source}: expected ${project} at ${packageJson}. Register the distribution as an Nx project and align its name.`
    );
  }
  return project;
}

function checkBindingTasks(
  context: CreateDependenciesContext,
  source: string,
  owner: string,
  kind: 'wasm' | 'nodeApi' | 'python',
  {
    aliases,
    artifact,
  }: NonNullable<ReturnType<typeof inferTargets>['nodeTasks']>,
  providers: string[]
) {
  const project = context.projects[source];
  for (const [target, dependency] of Object.entries(aliases)) {
    const resolved = project.targets?.[target];
    if (
      resolved?.executor !== 'nx:noop' ||
      resolved.cache ||
      resolved.outputs?.length ||
      resolved.dependsOn?.length !== 1 ||
      !isDeepStrictEqual(resolved.dependsOn[0], dependency) ||
      resolved.options?.command ||
      resolved.options?.commands
    ) {
      throw new Error(
        `${source}:${target} conflicts with the binding task among ${providers.join(
          ', '
        )}. Rename or disable it in ${kind}.tasks, narrow targetDefaults or filter competing plugins.`
      );
    }
    const prerequisite =
      typeof dependency === 'string' ? source : dependency.projects[0];
    const task =
      typeof dependency === 'string' ? dependency : dependency.target;
    if (!Object.hasOwn(context.projects[prerequisite]?.targets ?? {}, task)) {
      throw new Error(
        `${source}:${target} needs ${prerequisite}:${task}. Declare the target or adjust ${kind}.tasks.`
      );
    }
  }
  if (kind === 'nodeApi' && artifact) {
    const producer = project.targets?.[artifact];
    if (
      !producer?.outputs?.some((output) => output && !output.startsWith('!')) ||
      producer.executor === 'nx:noop'
    ) {
      throw new Error(
        `${source}:${artifact} must declare outputs for ${owner}. Select a binding producer in nodeApi.tasks or disable prepare.`
      );
    }
  }
}

// Check the return path of the new distribution edge only. Cargo permits
// dev-dependency cycles elsewhere in the graph.
type BindingEdge = { source: string; owner: string; option: string };

function checkBindingCycles(
  projects: CreateDependenciesContext['projects'],
  edges: ImplicitDependency[],
  bindings: BindingEdge[]
) {
  if (!bindings.length) return;
  const dependencies = new Map<string, string[]>();
  for (const { source, target } of edges) {
    const targets = dependencies.get(source) ?? [];
    targets.push(target);
    dependencies.set(source, targets);
  }
  for (const { source, owner, option } of bindings) {
    const pending = new Set([source]);
    for (const project of pending) {
      if (project === owner)
        throw new Error(
          `${source} already depends on ${owner}. Remove the cycle before enabling ${option}.`
        );
      for (const target of dependencies.get(project) ?? []) pending.add(target);
      for (const target of projects[project]?.implicitDependencies ?? [])
        pending.add(target);
    }
  }
}

export function localEdges(
  context: CreateDependenciesContext,
  provider: string
) {
  const { projects, workspaceRoot, nxJsonConfiguration } = context;
  const sources = Object.keys(projects)
    .filter((key) => projects[key].metadata?.nxRust)
    .sort();
  if (!sources.length) return [];

  const root = realpathSync(workspaceRoot);
  const { checkOutputs, checkWasm, checkWheel } = outputValidator(context);
  const selected = new Set<string>();
  const registrations = nxJsonConfiguration.plugins?.map((p) =>
    typeof p === 'string' ? p : p.plugin
  );
  const members = sources.map((source) => {
    const { root: projectRoot, metadata } = projects[source];
    const expected = metadata?.nxRust;
    const file = join(projectRoot, 'Cargo.toml');
    if (expected.project !== source || expected.root !== projectRoot) {
      throw new Error(
        `${provider} claims ${expected.project} at ${
          expected.root
        }, but Nx resolved ${source} at ${projectRoot} (${registrations?.join(
          ', '
        )}). Align names, filter competing plugins or disable the member.`
      );
    }
    for (const target of Object.keys(expected.actions ?? {})) {
      const resolved = projects[source].targets?.[target];
      if (
        resolved?.executor !== `${provider}:cargo` ||
        resolved.options?.command ||
        resolved.options?.commands
      ) {
        throw new Error(
          `${file} (${source}:${target}): ${provider} conflicts with ${
            resolved?.executor ?? 'another provider'
          } among ${registrations?.join(
            ', '
          )}. Rename the target, filter competing plugins or disable the action in targetNames.`
        );
      }
      const action = expected.actions[target];
      if (
        expected.nodeTasks?.native?.build === target ||
        (expected.staged && Object.hasOwn(expected.staged, target)) ||
        (expected.selection &&
          (action === 'build' || action === 'buildRelease'))
      ) {
        checkOutputs(source, target, action);
      } else if (
        resolved.cache &&
        !(
          expected.wasmTasks?.execution?.cache &&
          expected.wasmTasks.execution.build === target
        )
      ) {
        throw new Error(
          `${source}:${target} cannot cache unverified Cargo outputs. Narrow targetDefaults or define an explicit target.`
        );
      }
    }
    const dependencies: unknown = metadata?.cargo?.localDependencies;
    if (
      !Array.isArray(dependencies) ||
      !dependencies.every((path) => typeof path === 'string')
    ) {
      throw new Error(
        `${file}: incomplete Cargo metadata for ${source}. Check for conflicting metadata providers.`
      );
    }
    selected.add(join(root, file));
    for (const path of dependencies) selected.add(join(root, path));
    return { source, file, dependencies };
  });
  const owners = manifestOwners(root, projects, selected);
  const edges: ImplicitDependency[] = [];
  function connect(source: string, target: string) {
    const edge = { source, target, type: DependencyType.implicit } as const;
    validateDependency(edge, context);
    edges.push(edge);
  }
  for (const { source, file, dependencies } of members) {
    if (owners.get(join(root, file)) !== source) {
      throw new Error(
        `${file}: missing manifest at the canonical root of ${source}. Check project roots and symlinks.`
      );
    }
    for (const path of dependencies) {
      const manifest = join(root, path);
      const target = owners.get(manifest);
      if (!inside(root, manifest) || !target || target === source) {
        throw new Error(
          `${file} (${source}) depends on ${relative(
            root,
            manifest
          )} without a distinct Nx owner. Include the crate inside the Nx workspace or declare a project at its exact root.`
        );
      }
      // A shared lock or workspace manifest can change the resolution without
      // changing the member file. Rebuild the union from every fresh snapshot.
      connect(source, target);
    }
  }
  const bindings: BindingEdge[] = [];
  function link(owner: string, source: string) {
    if (
      !projects[owner].implicitDependencies?.includes(source) &&
      !edges.some((edge) => edge.source === owner && edge.target === source)
    ) {
      connect(owner, source);
    }
  }
  const pythonNames = new Map<string, string>();
  for (const source of sources) {
    const { nodeApi, nodeTasks, wasm, wasmTasks, python, pythonTasks } =
      projects[source].metadata?.nxRust ?? {};
    if (python) {
      const {
        distribution,
        consumers,
        semantic,
      }: ReturnType<typeof pythonMetadata> = python;
      const { name, pyproject } = distribution;
      // Resolve after all plugins have provided their Nx projects. Python
      // distribution names, import modules and Nx names are independent.
      const directory = posix.dirname(pyproject);
      const matches = Object.keys(projects).filter(
        (key) => projects[key].root === directory
      );
      if (matches.length !== 1)
        throw new Error(
          `${pyproject}: register exactly one Nx project at ${directory}.`
        );
      const [owner] = matches;
      if (pythonTasks) {
        const { project, artifact } = pythonTasks;
        if (project !== source && project !== owner)
          throw new Error(
            `${pyproject}: python.tasks.producerProject must be the binding ${source} or its distribution ${owner}.`
          );
        checkBindingTasks(
          context,
          source,
          owner,
          'python',
          pythonTasks,
          registrations ?? [provider]
        );
        if (artifact) checkWheel(project, artifact);
      }
      const normalized = name.toLowerCase().replace(/[-_.]+/g, '-');
      const previous = pythonNames.get(normalized);
      if (previous)
        throw new Error(
          `${pyproject} and ${previous} both claim Python distribution ${name}. Select one owner.`
        );
      pythonNames.set(normalized, pyproject);
      if (owners.get(join(root, semantic.manifest)) !== semantic.project)
        throw new Error(
          `${pyproject}: check the Nx owner of ${semantic.manifest}.`
        );
      if (owner !== source) {
        bindings.push({ source, owner, option: 'python' });
        link(owner, source);
      }
      for (const consumer of consumers) {
        if (!Object.hasOwn(projects, consumer) || consumer === owner)
          throw new Error(
            `${pyproject}: python.consumers requires a distinct Nx project, received ${consumer}.`
          );
        bindings.push({
          source: owner,
          owner: consumer,
          option: 'python.consumers',
        });
        link(consumer, owner);
      }
    }
    if (!wasm && !nodeTasks) continue;
    const owner = distributionOwner(
      projects,
      source,
      (wasm ?? nodeApi).distribution
    );
    if (!wasmTasks && !nodeTasks) continue;
    const providers = registrations ?? [provider];
    if (nodeTasks)
      checkBindingTasks(
        context,
        source,
        owner,
        'nodeApi',
        nodeTasks,
        providers
      );
    if (wasmTasks) {
      checkBindingTasks(context, source, owner, 'wasm', wasmTasks, providers);
      bindings.push({ source, owner, option: 'wasm.tasks' });
      if (wasmTasks.artifact)
        checkWasm(source, wasmTasks.artifact, wasm.outputPath);
    } else if (
      edges.some((edge) => edge.source === source && edge.target === owner)
    ) {
      throw new Error(
        `${source} already depends on ${owner}. Separate the Cargo and distribution projects or remove nodeApi.tasks.`
      );
    }
    link(owner, source);
  }
  checkBindingCycles(projects, edges, bindings);
  return edges;
}
