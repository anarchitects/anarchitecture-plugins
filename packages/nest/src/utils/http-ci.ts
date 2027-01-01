// SPDX-License-Identifier: MIT
import {
  readJsonFile,
  type ProjectConfiguration,
  type TargetConfiguration,
} from '@nx/devkit';
import { lstatSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';

export const ciFile = 'nest-e2e-ci.json';
export const ciPrefix = 'e2e-ci--';

export function readCiInputs(config: {
  cache?: boolean;
  env?: unknown;
}): string[] {
  if (
    config?.cache !== true ||
    !Array.isArray(config.env) ||
    !config.env.every(
      (key) =>
        typeof key === 'string' && /^NEST_E2E_INPUT_[A-Z0-9_]+$/.test(key)
    )
  )
    throw new Error(
      'Expected cache: true and an env array of non-secret NEST_E2E_INPUT_* names in ' +
        ciFile
    );
  return [...new Set<string>(config.env)].sort();
}

export function ciInputs(env: string[]): TargetConfiguration['inputs'] {
  return [
    '{projectRoot}/**/*',
    '^default',
    '{workspaceRoot}/nx.json',
    '{workspaceRoot}/package.json',
    '{workspaceRoot}/tsconfig*.json',
    '{workspaceRoot}/*lock*',
    { dependentTasksOutputFiles: '**/*', transitive: true },
    {
      runtime:
        'node -p "JSON.stringify([process.version, process.platform, process.arch])"',
    },
    ...env.map((key) => ({ env: key })),
  ];
}

// Only walk opted-in suites. Do not execute a consumer config or follow links.
export function ciSpecs(directory: string): string[] {
  const specs: string[] = [];
  function visit(path: string) {
    for (const entry of readdirSync(join(directory, path), {
      withFileTypes: true,
    })) {
      const file = path + '/' + entry.name;
      if (entry.isSymbolicLink())
        throw new Error('Unsupported HTTP test symlink: ' + file);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(file);
      } else if (entry.isFile() && file.endsWith('.e2e-spec.ts')) {
        if (!file.split('/').every((part) => /^[\w@-][\w@ .-]*$/.test(part)))
          throw new Error('Use portable HTTP spec names: ' + file);
        specs.push(file);
      }
    }
  }
  if (!lstatSync(join(directory, 'test')).isDirectory())
    throw new Error('Expected a local test directory for e2e-ci.');
  visit('test');
  if (!specs.length)
    throw new Error('No test/**/*.e2e-spec.ts files found for e2e-ci.');
  return specs.sort();
}

export function httpCiProject(
  workspace: string,
  marker: string,
  tracked: ReadonlySet<string>
) {
  const root = posix.dirname(marker);
  const directory = join(workspace, root);
  const config = readJsonFile<ProjectConfiguration>(
    join(directory, 'project.json')
  );
  const suite = config.targets?.e2e;
  if (
    suite?.executor !== '@anarchitects/nest:e2e' ||
    suite.cache !== false ||
    config.sourceRoot !== root + '/test' ||
    Object.keys(config.targets ?? {}).some(
      (name) => name === 'e2e-ci' || name.startsWith(ciPrefix)
    )
  )
    throw new Error(
      'Expected a typed Nest HTTP sibling with no conflicting CI targets at ' +
        root
    );
  const inputs = ciInputs(readCiInputs(readJsonFile(join(workspace, marker))));
  const targets: Record<string, TargetConfiguration> = {};
  for (const spec of ciSpecs(directory)) {
    // Files omitted by Nx (e.g. .gitignore or a narrow plugin include) cannot
    // safely participate in cache replay or be expected on other machines.
    if (!tracked.has(root + '/' + spec))
      throw new Error(
        `Include ${root}/${spec} in the Nx workspace and Nest plugin scope for e2e-ci.`
      );
    targets[ciPrefix + spec] = {
      executor: suite.executor,
      options: suite.options,
      dependsOn: suite.dependsOn,
      cache: true,
      inputs,
      outputs: [],
    };
  }
  targets['e2e-ci'] = {
    executor: 'nx:noop',
    cache: true,
    inputs,
    outputs: [],
    dependsOn: Object.keys(targets),
  };
  return { projects: { [root]: { root, targets } } };
}
