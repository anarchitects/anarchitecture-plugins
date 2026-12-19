// SPDX-License-Identifier: MIT
import type { NxJsonConfiguration } from '@nx/devkit';
import { minimatch } from 'minimatch';
import type { InitGeneratorSchema } from '../generators/init/schema';

type Plugins = NonNullable<NxJsonConfiguration['plugins']>;
const pluginName = '@anarchitects/nest/plugin';

function isNestPlugin(entry: Plugins[number]) {
  const name = typeof entry === 'string' ? entry : entry.plugin;
  return name === pluginName || name === '@anarchitects/nest';
}

// Nx matches plugin scopes against the discovered config path. Later matching
// patterns override earlier ones, including ordered negations.
export function matchesScope(
  file: string,
  patterns: string[] | undefined,
  empty: boolean
) {
  if (!patterns?.length) return empty;
  let matches = patterns[0].startsWith('!');
  for (const pattern of patterns) {
    const negate = pattern.startsWith('!');
    if (minimatch(file, negate ? pattern.slice(1) : pattern, { dot: true }))
      matches = !negate;
  }
  return matches;
}

export function* scopedNestOptions(plugins: Plugins, file: string) {
  for (const entry of plugins.filter(isNestPlugin)) {
    const config = typeof entry === 'string' ? undefined : entry;
    if (
      !matchesScope(file, config?.include, true) ||
      matchesScope(file, config?.exclude, false)
    )
      continue;
    const options = config?.options as InitGeneratorSchema | undefined;
    yield options;
  }
}

export function nestLifecycleTargets(plugins: Plugins, root: string) {
  const targets = new Map<string, string>();
  for (const options of scopedNestOptions(plugins, `${root}/nest-cli.json`)) {
    for (const [option, script] of [
      ['buildTargetName', 'build'],
      ['startTargetName', 'start'],
    ] as const) {
      const target = options?.[option] ?? script;
      if (targets.has(target) && targets.get(target) !== script)
        throw new Error(
          `Overlapping Nest registrations assign different commands to "${target}" at ${root}.`
        );
      targets.set(target, script);
    }
  }
  return targets;
}

/** Preserve scopes and unknown options, including intentional multiple registrations. */
export function registerNestPlugin(
  plugins: NxJsonConfiguration['plugins'],
  options: InitGeneratorSchema
): Plugins {
  const overrides = Object.fromEntries(
    Object.entries(options).filter(
      ([key, value]) =>
        ['buildTargetName', 'startTargetName'].includes(key) &&
        value !== undefined
    )
  );
  let found = false;
  function configure(entry: Plugins[number]): Plugins[number] {
    if (!isNestPlugin(entry)) return entry;
    found = true;
    const existing = typeof entry === 'string' ? {} : entry.options ?? {};
    const merged: Record<string, unknown> = { ...existing, ...overrides };
    const build = merged.buildTargetName ?? 'build';
    const start = merged.startTargetName ?? 'start';
    for (const [key, value] of [
      ['buildTargetName', build],
      ['startTargetName', start],
    ]) {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`Nest plugin ${key} must be a non-empty string.`);
      }
    }
    if (build === start) {
      throw new Error(
        'Nest plugin buildTargetName and startTargetName must be different. Set a distinct --buildTargetName or --startTargetName.'
      );
    }
    if (Object.keys(overrides).length === 0) return entry;
    return {
      ...(typeof entry === 'string' ? { plugin: entry } : entry),
      options: merged,
    };
  }
  const result = (plugins ?? []).map(configure);
  if (!found) result.push(configure(pluginName));
  return result;
}
