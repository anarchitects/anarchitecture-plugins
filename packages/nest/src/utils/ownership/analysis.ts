// SPDX-License-Identifier: MIT
import {
  getOutputsForTargetAndConfiguration,
  readJsonFile,
  type ExecutorContext,
  type ProjectGraphProjectNode,
  type TargetConfiguration,
  type Task,
} from '@nx/devkit';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createNodes } from '../../plugins/plugin';
import { scopedNestOptions } from '../plugin-registration';
import { treePath } from '../../generation-adapter/tree-snapshot';
import { compilerWrites, conflicts, covered, literalPath } from './outputs';
import { readSelection } from './plan';

type Workspace = Pick<
  ExecutorContext,
  'root' | 'projectGraph' | 'nxJsonConfiguration'
>;
interface Native {
  node: ProjectGraphProjectNode;
  owner: string;
  member?: string;
  operation: 'build' | 'start';
  target: string;
  expected: TargetConfiguration;
  ambiguous: boolean;
}

async function inventory(
  { root, projectGraph, nxJsonConfiguration }: Workspace,
  notes: string[]
) {
  const nodes = Object.values(projectGraph.nodes);
  const byRoot = new Map(nodes.map((node) => [node.data.root, node]));
  const native = new Map<string, Native>();
  for (const { data, name } of nodes) {
    const owner = data.root;
    const file = posix.join(owner, 'nest-cli.json');
    if (!existsSync(join(root, file))) continue;
    const registrations = [
      ...scopedNestOptions(nxJsonConfiguration.plugins ?? [], file),
    ];
    if (!registrations.length) continue;
    const config = JSON.parse(readFileSync(join(root, file), 'utf8'));
    const members = new Map<string, string[]>();
    for (const [key, project] of Object.entries<{ root?: string }>(
      config.projects ?? {}
    )) {
      if (!project.root) continue;
      const path = posix.join(owner, treePath(project.root));
      if (path === owner || existsSync(join(root, path, 'nest-cli.json')))
        continue;
      if (!existsSync(join(root, path, 'project.json')) || !byRoot.has(path))
        notes.push(
          `${name} member ${key} lacks separate Nx project metadata. Check project.json.`
        );
      members.set(path, [...(members.get(path) ?? []), key]);
    }
    for (const options of registrations) {
      // Use exactly the targets the registration contributes before Nx merges them.
      const contributions = await createNodes[1]([file], options, {
        workspaceRoot: root,
        nxJsonConfiguration,
      });
      // A project discovered by another plugin can lack Nest's required sibling manifest.
      const result = contributions[0]?.[1];
      for (const [path, inferred] of Object.entries(result?.projects ?? {})) {
        const node = byRoot.get(path);
        if (!node) continue;
        for (const [target, expected] of Object.entries(
          inferred.targets ?? {}
        )) {
          const id = node.name + ':' + target;
          const previous = native.get(id);
          const operation =
            target === (options?.buildTargetName ?? 'build')
              ? 'build'
              : 'start';
          const keys = members.get(path) ?? [];
          const ambiguous =
            keys.length > 1 ||
            (!!previous &&
              (previous.ambiguous ||
                previous.owner !== owner ||
                previous.operation !== operation));
          native.set(id, {
            node,
            owner,
            member: keys[0],
            target,
            operation,
            expected,
            ambiguous,
          });
        }
      }
    }
  }
  return native;
}

function declaration(
  root: string,
  { node, target }: Native,
  actual: TargetConfiguration
) {
  function read(file: string) {
    const path = join(root, node.data.root, file);
    return existsSync(path) ? readJsonFile(path) : {};
  }
  const pkg = read('package.json');
  if (
    actual.executor === 'nx:run-script' &&
    pkg.scripts?.[target] !== undefined
  )
    return 'package script';
  const explicit =
    read('project.json').targets?.[target] ?? pkg.nx?.targets?.[target];
  if (
    explicit?.executor ||
    explicit?.command ||
    explicit?.options?.command ||
    explicit?.options?.commands
  )
    return 'explicit project target';
  return undefined;
}

function assess(
  root: string,
  entry: Native,
  projectRoots: string[],
  configuration?: string
) {
  const { node, target, owner, member, expected, operation } = entry;
  const actual = node.data.targets?.[target] ?? {};
  const explicit = declaration(root, entry, actual);
  const issues: string[] = [];
  if (entry.ambiguous) issues.push('ambiguous member or registration');
  const options = {
    ...actual.options,
    ...(configuration && actual.configurations?.[configuration]),
  };
  const overridden =
    !!explicit ||
    actual.executor !== 'nx:run-commands' ||
    !isDeepStrictEqual(options, {
      ...expected.options,
      command: expected.command,
    });
  if (overridden) issues.push('command or working directory');
  if (actual.cache !== expected.cache) issues.push('cache');
  if (!!actual.continuous !== !!expected.continuous) issues.push('continuous');
  if (expected.dependsOn?.some((d) => !actual.dependsOn?.includes(d)))
    issues.push('prerequisites');
  if (
    expected.inputs?.some(
      (input) =>
        !actual.inputs?.some((value) => isDeepStrictEqual(value, input))
    ) ||
    actual.inputs?.some(
      (input) =>
        typeof input === 'string' &&
        input.startsWith('!') &&
        !expected.inputs?.includes(input)
    )
  )
    issues.push('cache inputs');
  const outputs = actual.outputs?.length
    ? getOutputsForTargetAndConfiguration(
        { project: node.name, target, configuration },
        {},
        node
      )
    : [];
  let writes: string[] = [];
  try {
    writes = compilerWrites(root, owner, member);
    if (
      operation === 'build' &&
      (!outputs.includes(writes[0]) || !covered(writes, outputs))
    )
      issues.push('compiler and cache output alignment');
  } catch {
    issues.push('unverified compiler or assets');
  }
  // A replaced command is opaque. Only its declared restoration paths
  // are known, even when it retained the Nest metadata.
  const unique = new Set(overridden ? outputs : [...writes, ...outputs]);
  const paths = [...unique].filter((path) => literalPath(root, path));
  if (
    paths.length !== unique.size ||
    actual.outputs?.some(
      (pattern) => !/^\{(projectRoot|workspaceRoot)\}\/[\w@./-]+$/.test(pattern)
    ) ||
    (actual.outputs?.length && !outputs.length)
  )
    issues.push('unsafe or unresolved outputs');
  if (
    paths.some((path) =>
      projectRoots.some(
        (project) =>
          project === path.toLowerCase() ||
          project.startsWith(path.toLowerCase() + '/')
      )
    )
  )
    issues.push('outputs containing a project root');
  const executor = actual.executor ?? 'missing';
  const source = explicit ?? (overridden ? 'uncertain origin' : 'native');
  const description = `expected Nest ${operation} (owner ${owner}${
    member ? ', member ' + member : ''
  }), effective ${source} (${executor})`;
  return { paths, issues, description };
}

export async function analyzeOwnership(
  context: Workspace,
  exportData?: unknown
) {
  const { root, projectGraph } = context;
  const selected =
    exportData === undefined
      ? undefined
      : readSelection(exportData, projectGraph);
  const notes: string[] = [];
  const native = await inventory(context, notes);
  const writers = new Map<string, string[]>();
  const errors: string[] = [];
  const projectRoots = Object.values(projectGraph.nodes).map((node) =>
    node.data.root.toLowerCase()
  );
  let count = 0;
  function check(id: string, entry: Native, task?: Task) {
    const config =
      task?.target.configuration ??
      entry.node.data.targets?.[entry.target]?.defaultConfiguration;
    const { paths, issues, description } = assess(
      root,
      entry,
      projectRoots,
      config
    );
    if (task && entry.operation === 'start')
      issues.push('continuous compilation');
    const message = id + ' ' + description;
    if (issues.length) {
      const alternative = [...native.entries()].find(
        ([, candidate]) =>
          candidate.node === entry.node &&
          candidate.target !== entry.target &&
          candidate.operation === entry.operation &&
          !assess(
            root,
            candidate,
            projectRoots,
            candidate.node.data.targets?.[candidate.target]
              ?.defaultConfiguration
          ).issues.length
      );
      const action = alternative
        ? 'Inspect the native alternative ' + alternative[0] + '.'
        : 'Inspect the resolved target before running the build.';
      const finding = message + '. Check ' + issues.join(', ') + '. ' + action;
      (task ? errors : notes).push(finding);
    } else notes.push(message);
    if (task) {
      // Nx can also supply fallback restoration paths for overridden builds.
      writers.set(id, [
        ...new Set([
          ...paths,
          ...task.outputs.filter((path) => literalPath(root, path)),
        ]),
      ]);
    } else if (entry.operation === 'build') writers.set(id, paths);
  }
  if (selected) {
    for (const task of selected) {
      const entry = native.get(task.target.project + ':' + task.target.target);
      if (entry) {
        count++;
        check(task.id, entry, task);
      } else {
        errors.push(
          task.id + ' is an unknown writer. Review its command and outputs.'
        );
        writers.set(
          task.id,
          task.outputs.filter((path) => literalPath(root, path))
        );
      }
    }
    if (!count)
      errors.push(
        'No registered native Nest lifecycle task was selected. Check project selection and plugin scopes.'
      );
  } else {
    for (const [id, entry] of native) check(id, entry);
    if (!native.size)
      notes.push(
        'No registered native Nest targets found. Check registration and project metadata.'
      );
  }
  (selected ? errors : notes).push(...conflicts(writers));
  return {
    success: errors.length === 0,
    messages: [...new Set([...notes, ...errors])].sort(),
  };
}
