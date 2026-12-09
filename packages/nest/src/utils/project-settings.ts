// SPDX-License-Identifier: MIT
import {
  readJsonFile,
  type CreateNodesContext,
  type ProjectConfiguration,
} from '@nx/devkit';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

type ProjectSettings = Pick<
  ProjectConfiguration,
  'namedInputs' | 'projectType'
>;

/** Read the project settings used by Nest target inference. */
export function readProjectSettings(
  projectRoot: string,
  context: CreateNodesContext
): ProjectSettings {
  const packagePath = join(context.workspaceRoot, projectRoot, 'package.json');
  const projectPath = join(context.workspaceRoot, projectRoot, 'project.json');
  const packageConfig = existsSync(packagePath)
    ? readJsonFile<{ nx?: ProjectSettings }>(packagePath)
    : undefined;
  const projectConfig = existsSync(projectPath)
    ? readJsonFile<ProjectSettings>(projectPath)
    : undefined;

  return {
    projectType: projectConfig?.projectType ?? packageConfig?.nx?.projectType,
    namedInputs: {
      ...context.nxJsonConfiguration.namedInputs,
      ...packageConfig?.nx?.namedInputs,
      ...projectConfig?.namedInputs,
    },
  };
}
