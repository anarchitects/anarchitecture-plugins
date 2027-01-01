// SPDX-License-Identifier: MIT

import { createNodesFromFiles, type CreateNodes } from '@nx/devkit';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createNestBuildTarget } from '../utils/build-target';
import { ciFile, httpCiProject } from '../utils/http-ci';
import { readProjectSettings } from '../utils/project-settings';
import { readBuildOutputs } from '../utils/read-build-outputs';
import { createNestStartTarget } from '../utils/start-target';
import { nativeMemberProjects } from '../utils/native-member-projects';
import {
  getNestProjectRoot,
  hasProjectManifest,
} from '../utils/project-discovery';

export const name = '@anarchitects/nest/plugin';

export interface NestPluginOptions {
  buildTargetName?: string;
  startTargetName?: string;
}

export const createNodes: CreateNodes<NestPluginOptions> = [
  `**/{nest-cli.json,${ciFile},*.e2e-spec.ts}`,
  async (configFiles, options, context) => {
    const tracked = new Set(configFiles);
    const projectConfigFiles = configFiles
      .filter((configFile) => {
        if (configFile.endsWith('/' + ciFile)) return true;
        const projectRoot = getNestProjectRoot(configFile);
        if (projectRoot === undefined) return false;

        const absoluteRoot = join(context.workspaceRoot, projectRoot);
        return (
          existsSync(absoluteRoot) &&
          hasProjectManifest(
            readdirSync(absoluteRoot, { withFileTypes: true })
              .filter((entry) => entry.isFile())
              .map((entry) => entry.name)
          )
        );
      })
      .sort();

    return createNodesFromFiles(
      (configFile) => {
        if (configFile.endsWith('/' + ciFile))
          return httpCiProject(context.workspaceRoot, configFile, tracked);
        const projectRoot = getNestProjectRoot(configFile);
        if (projectRoot === undefined) return {};
        const buildTargetName = options?.buildTargetName ?? 'build';
        const startTargetName = options?.startTargetName ?? 'start';
        const startTarget = createNestStartTarget(projectRoot, startTargetName);
        if (buildTargetName === startTargetName) {
          throw new Error(
            'Nest plugin buildTargetName and startTargetName must be different.'
          );
        }
        const { namedInputs, projectType } = readProjectSettings(
          projectRoot,
          context
        );
        const buildTarget = createNestBuildTarget(
          projectRoot,
          namedInputs,
          buildTargetName,
          readBuildOutputs(context.workspaceRoot, projectRoot, { projectType })
        );
        const members = nativeMemberProjects(
          projectRoot,
          context,
          buildTargetName,
          startTargetName
        );
        if (Object.keys(members).length) {
          // Separate Nx member roots must not disappear from the owner's
          // default native build hash after converting to a Nest monorepo.
          buildTarget.inputs!.push(
            projectRoot === '.'
              ? '{workspaceRoot}/**/*'
              : `{workspaceRoot}/${projectRoot}/**/*`
          );
        }
        return {
          projects: {
            ...members,
            [projectRoot]: {
              root: projectRoot,
              targets: {
                [buildTargetName]: buildTarget,
                [startTargetName]: startTarget,
              },
              // Names and explicit configuration are merged by Nx's built-in plugins.
              metadata: { technologies: ['nest'] },
            },
          },
        };
      },
      projectConfigFiles,
      options,
      context
    );
  },
];

export const createNodesV2 = createNodes;
