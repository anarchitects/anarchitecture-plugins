// SPDX-License-Identifier: MIT
import type { Tree } from '@nx/devkit';
import {
  additiveTransform,
  type AdditiveTransform,
} from './additive-transform';
import { runNativeSchematic } from './run-native-schematic';
import { runIsolatedSchematic } from './run-isolated-schematic';
import { aliasResourceModuleImports } from './alias-resource-module-imports';
import { transformHttpApplication } from './http-application';
import { transformHttpMember } from './http-member';
import {
  httpPlatforms,
  isHttpPlatform,
  type HttpPlatform,
} from '../utils/http-platform';
import {
  applySnapshot,
  diffSnapshots,
  snapshotNxTree,
  treePath,
  type SchematicChange,
} from './tree-snapshot';

export interface RunNestSchematicOptions {
  /** Bounded overlay for HTTP applications/members, not a general rewrite hook. */
  httpPlatform?: HttpPlatform;
  /** Installed and validated owner runtime; never upgrade an existing owner. */
  httpRuntimeVersion?: string;
  schematic: string;
  options: Record<string, unknown>;
  /** Preview changes without even mutating the supplied Nx Tree. */
  dryRun?: boolean;
  /** Present this workspace-relative directory as the native Tree root. */
  workingDirectory?: string;
  /** Isolate native cwd-based reads and satisfy them from the scoped Tree. */
  isolateHostReads?: boolean;
  /** Alias colliding resource imports when registering into an Nx library module. */
  aliasResourceImports?: boolean;
  /** Apply fresh application manifest metadata before checking repeat generation. */
  applicationPackageTransform?: (guard: AdditiveTransform) => void;
  postTransform?: (transform: AdditiveTransform) => void | Promise<void>;
}

export interface NestSchematicResult {
  changes: SchematicChange[];
  /** Report only. The adapter never executes schematic tasks. */
  deferredTasks: { name: string; options?: unknown }[];
  schematicVersion: string;
}

/** Stage all work in memory and commit only after schematic + guard succeed. */
export async function runNestSchematic(
  tree: Tree,
  options: RunNestSchematicOptions
): Promise<NestSchematicResult> {
  if (
    options.httpPlatform !== undefined &&
    (!isHttpPlatform(options.httpPlatform) ||
      !['application', 'sub-app'].includes(options.schematic) ||
      (options.schematic === 'application' &&
        (options.workingDirectory || options.isolateHostReads)))
  ) {
    throw new Error(
      'The HTTP overlay requires an application or sub-app and a supported platform (node, express or fastify).'
    );
  }
  const before = snapshotNxTree(tree);
  const directory =
    options.workingDirectory && options.workingDirectory !== '.'
      ? treePath(options.workingDirectory)
      : '';
  const prefix = directory ? directory + '/' : '';
  const scoped = new Map(
    [...before]
      .filter(([path]) => path.startsWith(prefix))
      .map(([path, content]) => [path.slice(prefix.length), content])
  );
  // Native generation rejects even identical existing files. Stage independent
  // applications in isolation and compare final bytes for safe repeat runs.
  const stageApplication =
    options.schematic === 'application' &&
    !directory &&
    !options.isolateHostReads;
  const input = stageApplication ? new Map<string, Buffer>() : scoped;
  if (stageApplication && options.options.directory) {
    // Let Nest preserve consumer-owned files under its keep-if-present rule.
    const root = treePath(String(options.options.directory));
    for (const file of ['README.md', '.gitignore', 'CLAUDE.md']) {
      const path = `${root}/${file}`;
      const existing = scoped.get(path);
      if (existing) input.set(path, existing);
    }
  }
  const result = options.isolateHostReads
    ? await runIsolatedSchematic(scoped, options)
    : await runNativeSchematic(input, options);
  if (options.httpPlatform && options.schematic === 'sub-app') {
    transformHttpMember(
      scoped,
      result.after,
      String(options.options.name),
      result.schematicVersion,
      options.httpPlatform,
      options.httpRuntimeVersion
    );
  }
  if (options.httpPlatform && options.schematic === 'application') {
    transformHttpApplication(
      result.after,
      treePath(String(options.options.directory)),
      result.schematicVersion,
      options.httpPlatform,
      options.options.spec !== false
    );
  }
  if (stageApplication) {
    options.applicationPackageTransform?.(additiveTransform(result.after));
    // Compare final overlay bytes, never native templates, on a repeat invocation.
    for (const [path, content] of result.after) {
      const previous = before.get(path);
      if (previous && !previous.equals(content))
        throw new Error(
          `Cannot generate ${
            options.httpPlatform
              ? httpPlatforms[options.httpPlatform].label
              : 'Nest'
          } application: conflicting file ${path}. Choose an empty destination; existing applications are not migrated.`
        );
    }
    for (const [path, content] of before)
      if (!result.after.has(path)) result.after.set(path, content);
  }
  if (options.schematic === 'resource' && options.aliasResourceImports)
    aliasResourceModuleImports(scoped, result.after);
  const after = new Map(
    [...before].filter(([path]) => !path.startsWith(prefix))
  );
  for (const [path, content] of result.after)
    after.set(prefix + treePath(path), Buffer.from(content));
  await options.postTransform?.(additiveTransform(after));
  const changes = options.dryRun
    ? diffSnapshots(before, after)
    : applySnapshot(tree, before, after);
  return {
    changes,
    deferredTasks: result.deferredTasks,
    schematicVersion: result.schematicVersion,
  };
}
