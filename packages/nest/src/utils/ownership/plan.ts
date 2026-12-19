// SPDX-License-Identifier: MIT
import {
  getOutputsForTargetAndConfiguration,
  type ProjectGraph,
  type Task,
  type TargetConfiguration,
} from '@nx/devkit';
import { isDeepStrictEqual } from 'node:util';

export class PlanError extends Error {}

function requirePlan(
  condition: unknown,
  reason = 'Invalid or incomplete Nx task graph.'
): asserts condition {
  if (!condition) throw new PlanError(reason);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function sameItems(a: string[], b: string[]) {
  return isDeepStrictEqual([...a].sort(), [...b].sort());
}

function references(edges: unknown, ids: string[]) {
  requirePlan(Array.isArray(edges));
  return edges.map((edge) => {
    // Nx 23 exports IDs. Nx 24 also exports edge records.
    const id = typeof edge === 'string' ? edge : edge?.id;
    requirePlan(typeof id === 'string' && ids.includes(id));
    return id;
  });
}

/** Check the supported dependency declarations against Nx's selected edges.
 * Do not infer the original run-many/affected selection from the workspace. */
function checkPrerequisites(
  graph: ProjectGraph,
  task: Task,
  definition: TargetConfiguration,
  edges: string[],
  tasks: Record<string, Task>
) {
  const { project, configuration } = task.target;
  const expected = new Set<string>();
  for (const dependency of definition.dependsOn ?? []) {
    const spec =
      typeof dependency === 'string' ? { target: dependency } : dependency;
    let target = spec.target;
    let projects: string[] = [project];
    if (target.startsWith('^') || spec.dependencies) {
      target = target.replace(/^\^/, '');
      projects = (graph.dependencies[project] ?? [])
        .map((d) => d.target)
        .filter((p) => Object.hasOwn(graph.nodes, p));
      // A missing intermediate target may introduce transitive tasks. Require
      // manual review instead of guessing how Nx flattened those edges.
      requirePlan(
        projects.every((p) => graph.nodes[p].data.targets?.[target]),
        'Cannot verify dependencies through projects without the requested target.'
      );
    } else if (spec.projects) {
      projects = [spec.projects].flat();
    } else if (target.includes(':')) {
      const parts = target.split(':');
      requirePlan(parts.length === 2);
      projects = [parts[0]];
      target = parts[1];
    }
    for (const p of projects) {
      const other = graph.nodes[p]?.data.targets?.[target];
      requirePlan(other);
      const config =
        configuration && other.configurations?.[configuration]
          ? configuration
          : other.defaultConfiguration;
      const id = [p, target, config].filter(Boolean).join(':');
      requirePlan(Object.hasOwn(tasks, id));
      expected.add(id);
    }
  }
  requirePlan(
    sameItems([...expected], edges),
    'The exported prerequisites differ from the current target dependencies.'
  );
}

/** Only accept a CLI export containing both project and task snapshots. */
export function readSelection(value: unknown, graph: ProjectGraph): Task[] {
  requirePlan(
    record(value) &&
      record(value.graph) &&
      record(value.graph.nodes) &&
      record(value.graph.dependencies) &&
      record(value.tasks)
  );
  const nodes = value.graph.nodes;
  const projectEdges = value.graph.dependencies;
  const { tasks, roots, dependencies, continuousDependencies } = value.tasks;
  requirePlan(
    record(tasks) &&
      record(dependencies) &&
      record(continuousDependencies) &&
      Array.isArray(roots)
  );
  const ids = Object.keys(tasks).sort();
  requirePlan(
    ids.length &&
      sameItems(ids, Object.keys(dependencies)) &&
      sameItems(ids, Object.keys(continuousDependencies))
  );
  if (value.taskPlans !== undefined) {
    requirePlan(
      record(value.taskPlans) &&
        sameItems(ids, Object.keys(value.taskPlans)) &&
        Object.values(value.taskPlans).every(
          (inputs) =>
            Array.isArray(inputs) &&
            inputs.every((input) => typeof input === 'string')
        )
    );
  }
  const prerequisites = new Map<string, string[]>();
  const result = ids.map((id) => {
    const task = tasks[id] as Task;
    requirePlan(
      task?.id === id &&
        record(task.overrides) &&
        Array.isArray(task.outputs) &&
        task.outputs.every((path) => typeof path === 'string')
    );
    const { project, target, configuration } = task.target;
    requirePlan(
      typeof project === 'string' &&
        typeof target === 'string' &&
        (configuration === undefined ||
          (typeof configuration === 'string' && configuration)) &&
        id === [project, target, configuration].filter(Boolean).join(':')
    );
    const node = graph.nodes[project];
    const saved = nodes[project] as typeof node;
    const definition = node?.data.targets?.[target];
    const savedEdges = projectEdges[project];
    requirePlan(
      Array.isArray(savedEdges) &&
        savedEdges.every(
          (edge) =>
            edge?.source === project && Object.hasOwn(graph.nodes, edge.target)
        ) &&
        sameItems(
          savedEdges.map((edge) => edge.target),
          (graph.dependencies[project] ?? [])
            .map((edge) => edge.target)
            .filter((name) => Object.hasOwn(graph.nodes, name))
        ),
      'The exported project dependencies differ from the workspace.'
    );
    requirePlan(
      node?.name === project &&
        saved?.name === project &&
        definition &&
        node.data.root === task.projectRoot &&
        saved.data.root === task.projectRoot &&
        isDeepStrictEqual(
          saved.data.targets?.[target],
          JSON.parse(JSON.stringify(definition))
        ),
      'Project identity or target definition has changed.'
    );
    requirePlan(
      configuration
        ? Object.hasOwn(definition.configurations ?? {}, configuration)
        : !definition.defaultConfiguration
    );
    requirePlan(
      Object.entries(task.overrides).every(
        ([key, v]) =>
          key === '__overrides_unparsed__' && Array.isArray(v) && !v.length
      ),
      'Task overrides require manual review.'
    );
    requirePlan(
      !task.ultracache &&
        task.cache === (definition.cache ?? false) &&
        (task.continuous ?? false) === (definition.continuous ?? false) &&
        (task.parallelism ?? true) === (definition.parallelism ?? true) &&
        sameItems(
          [...new Set(task.outputs)],
          getOutputsForTargetAndConfiguration(task, node)
        ),
      'Exported lifecycle flags or outputs differ from the workspace.'
    );
    const edges = [
      ...references(dependencies[id], ids),
      ...references(continuousDependencies[id], ids),
    ];
    checkPrerequisites(
      graph,
      task,
      definition,
      edges,
      tasks as Record<string, Task>
    );
    prerequisites.set(id, edges);
    return task;
  });
  requirePlan(
    sameItems(
      roots,
      ids.filter((id) => !prerequisites.get(id)?.length)
    )
  );
  const visited = new Set<string>();
  const visiting = new Set<string>();
  function visit(id: string) {
    if (visited.has(id)) return;
    requirePlan(!visiting.has(id));
    visiting.add(id);
    prerequisites.get(id)?.forEach(visit);
    visiting.delete(id);
    visited.add(id);
  }
  ids.forEach(visit);
  return result;
}
