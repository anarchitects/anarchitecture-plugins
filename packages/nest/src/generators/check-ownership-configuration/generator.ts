// SPDX-License-Identifier: MIT
import {
  createProjectGraphAsync,
  getProjects,
  readJson,
  readNxJson,
  updateJson,
  type ProjectConfiguration,
  type ProjectGraph,
  type Tree,
} from '@nx/devkit';
import { minimatch } from 'minimatch';
import { posix } from 'node:path';
import {
  checkTarget,
  compatibleCheck,
} from '../../utils/ownership/check-target';

interface Options {
  project: string;
  targetName?: string;
}

export default async function configureOwnership(tree: Tree, options: Options) {
  // getProjects alone deliberately omits targets contributed by plugins.
  configureTarget(tree, options, await createProjectGraphAsync());
}

export function configureTarget(
  tree: Tree,
  { project, targetName: name = 'check-ownership' }: Options,
  graph: ProjectGraph
) {
  const host = getProjects(tree).get(project);
  const resolved = graph.nodes[project]?.data;
  if (!project?.trim() || !host || !resolved || resolved.root !== host.root)
    throw new Error(
      'Choose an existing, unambiguous Nx project with --project.'
    );
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) || name in Object.prototype)
    throw new Error('Choose a simple --targetName without spaces or colons.');

  const file = posix.join(host.root, 'project.json');
  const manifest = posix.join(host.root, 'package.json');
  const pkg = tree.isFile(manifest) ? readJson(tree, manifest) : {};
  const config = tree.isFile(file)
    ? readJson<ProjectConfiguration>(tree, file)
    : undefined;
  const fail = () => {
    throw new Error(
      `Cannot safely add ${project}:${name}. Check project configuration, scripts and target defaults or choose a distinct --targetName.`
    );
  };
  if (
    (!config && !tree.isFile(manifest)) ||
    (config && pkg.nx?.targets !== undefined) ||
    (config?.name && config.name !== project) ||
    (pkg.nx?.name && pkg.nx.name !== project) ||
    Object.hasOwn(pkg.scripts ?? {}, name)
  )
    fail();

  const defaults = readNxJson(tree)?.targetDefaults ?? {};
  for (const [pattern, value] of Object.entries(defaults)) {
    if (
      pattern !== checkTarget.executor &&
      !minimatch(name, pattern, { nonegate: true })
    )
      continue;
    for (const entry of Array.isArray(value) ? value : [value]) {
      const filter = entry.filter;
      if (
        filter?.plugin ||
        (filter?.executor && filter.executor !== checkTarget.executor)
      )
        continue;
      if (
        filter?.projects?.length &&
        filter.projects.every(
          (p) => /^[\w@.-]+$/.test(p) && p !== project && p !== host.root
        )
      )
        continue;
      if (!compatibleCheck(entry)) fail();
    }
  }
  const declared = (config ?? pkg.nx)?.targets?.[name];
  const effective = resolved.targets?.[name];
  if (declared !== undefined || effective !== undefined) {
    if (
      declared?.executor === checkTarget.executor &&
      declared.cache === false &&
      effective?.executor === checkTarget.executor &&
      effective.cache === false &&
      compatibleCheck(declared) &&
      compatibleCheck(effective)
    )
      return;
    fail();
  }
  updateJson(tree, config ? file : manifest, (data) => {
    const source = config ? data : (data.nx ??= {});
    (source.targets ??= {})[name] = checkTarget;
    return data;
  });
}
