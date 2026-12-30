import { relative } from 'node:path';
import type { ExecutorContext } from '@nx/devkit';
import { getPackageManagerCommand } from '@nx/devkit';
import {
  ensureProjectRoot,
  resolveTypeormCliRunner,
  resolveTypeormTsConfig,
} from './shared.js';
import { spawn } from './spawn.js';

type CliOptions = {
  args?: string[];
};

type DataSourceCliOptions = CliOptions & {
  projectRoot?: string;
  dataSource?: string;
  moduleSystem?: 'auto' | 'commonjs' | 'esm';
};

export interface DataSourceCommandArgs {
  beforeDataSourceArgs?: string[];
  afterDataSourceArgs?: string[];
}

function relativeToWorkspace(root: string, filePath: string): string {
  return relative(root, filePath) || '.';
}

function ensureArgs(options?: string[]): string[] {
  return options?.filter((arg) => arg.trim().length > 0) ?? [];
}

function packageManagerCommand(): [string, string[]] {
  const pmc = getPackageManagerCommand();
  const command = (pmc.exec ?? pmc.dlx ?? 'npx').trim();
  // Nx supplies a launcher, e.g. "pnpm exec". Only tokenize that prefix.
  // Keep quoted paths and Windows backslashes literal, with no shell expansion.
  const token = /(?:"([^"]*)"|'([^']*)'|([^\s"']+))(?:\s+|$)/y;
  const words: string[] = [];
  while (token.lastIndex < command.length) {
    const match = token.exec(command);
    if (!match) throw new Error('Invalid Nx package manager command.');
    words.push(match[1] ?? match[2] ?? match[3]);
  }
  const [program, ...args] = words;
  if (!program) throw new Error('Missing Nx package manager command.');
  return [program, args];
}

export async function runTypeormCommand(
  subcommand: string,
  options: CliOptions,
  context: ExecutorContext,
  commandArgs: string[] = []
): Promise<number> {
  const [command, baseArgs] = packageManagerCommand();
  const args = [
    ...baseArgs,
    'typeorm',
    subcommand,
    ...commandArgs,
    ...ensureArgs(options.args),
  ];

  return spawn(command, args, { cwd: context.root });
}

export async function runDataSourceTypeormCommand(
  subcommand: string,
  options: DataSourceCliOptions,
  context: ExecutorContext,
  commandArgsOrConfig: string[] | DataSourceCommandArgs = []
): Promise<number> {
  const commandArgs = Array.isArray(commandArgsOrConfig)
    ? {
        beforeDataSourceArgs: commandArgsOrConfig,
        afterDataSourceArgs: [],
      }
    : {
        beforeDataSourceArgs: commandArgsOrConfig.beforeDataSourceArgs ?? [],
        afterDataSourceArgs: commandArgsOrConfig.afterDataSourceArgs ?? [],
      };
  const paths = ensureProjectRoot(options, context);
  const runner = resolveTypeormCliRunner(
    options,
    context,
    paths.absoluteProjectRoot
  );
  // The CLI cwd remains the workspace root for existing relative CLI paths.
  // Select the app's compiler settings without mutating the parent environment.
  const tsconfig =
    !process.env.TS_NODE_PROJECT && /\.[cm]?ts$/.test(paths.dataSource)
      ? resolveTypeormTsConfig(context, paths.absoluteProjectRoot)
      : undefined;
  const [command, baseArgs] = packageManagerCommand();
  const args = [
    ...baseArgs,
    runner,
    subcommand,
    ...commandArgs.beforeDataSourceArgs,
    '-d',
    relativeToWorkspace(context.root, paths.dataSource),
    ...commandArgs.afterDataSourceArgs,
    ...ensureArgs(options.args),
  ];

  return spawn(command, args, {
    cwd: context.root,
    ...(tsconfig ? { env: { TS_NODE_PROJECT: tsconfig } } : {}),
  });
}
