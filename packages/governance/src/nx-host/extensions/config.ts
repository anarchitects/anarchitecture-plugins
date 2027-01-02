import { logger, parseJson, workspaceRoot } from '@nx/devkit';
import * as fs from 'node:fs';
import { join } from 'node:path';

import {
  parseGovernanceExtensionConfig,
  type GovernanceExtensionConfig,
} from '../../extensions/config.js';

const host = '@anarchitects/nx-governance';
const migrate =
  'Run yarn nx g @anarchitects/nx-governance:init --migrateOnly to move nx.json.governance to plugins[].options.extensions.';

interface PluginEntry {
  plugin: string;
  options?: unknown;
  [key: string]: unknown;
}

export interface GovernanceNxJson {
  plugins?: Array<string | PluginEntry>;
  governance?: unknown;
  [key: string]: unknown;
}

export interface LoadGovernanceExtensionConfigOptions {
  workspaceRoot?: string;
  nxJson?: GovernanceNxJson;
}

function record(value: unknown, location: string): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    throw new Error(location + ' must be an object.');
  }
  return value as Record<string, unknown>;
}

function pluginName(entry: string | PluginEntry) {
  return typeof entry === 'string' ? entry : entry?.plugin;
}

// Resolve both supported entrypoints before reading or writing any settings.
// The legacy block is only a migration input, never a second layer of overrides.
export function resolveGovernanceRegistration(nxJson: GovernanceNxJson) {
  const { plugins = [], governance } = nxJson;
  if (!Array.isArray(plugins)) {
    throw new Error('nx.json.plugins must be an array.');
  }
  const matches = plugins.filter((entry) =>
    [host, host + '/plugin'].includes(pluginName(entry))
  );
  if (matches.length > 1) {
    throw new Error(
      'Conflicting Nx Governance registrations. Keep one plugin entry for ' +
        host +
        ' or its /plugin entrypoint.'
    );
  }

  const match = matches[0];
  const entry = typeof match === 'object' ? match : { plugin: match ?? host };
  const index = plugins.indexOf(match);
  const location = `nx.json.plugins[${index}].options`;
  const options =
    entry.options === undefined ? {} : record(entry.options, location);
  if (
    options.profileGlob !== undefined &&
    (typeof options.profileGlob !== 'string' || !options.profileGlob.trim())
  ) {
    throw new Error(location + '.profileGlob must be a non-empty string.');
  }
  if ('legacyPluginProbing' in options) {
    throw new Error(
      location +
        '.legacyPluginProbing is retired. List extensions explicitly in options.extensions.'
    );
  }
  if (governance !== undefined && 'extensions' in options) {
    throw new Error(
      'Conflicting extension registrations. Consolidate nx.json.governance and ' +
        location +
        '.extensions in the plugin options.'
    );
  }

  const legacy =
    governance === undefined
      ? undefined
      : record(governance, 'nx.json.governance');
  const unknown = Object.keys(legacy ?? {}).filter(
    (key) => !['extensions', 'legacyPluginProbing'].includes(key)
  );
  if (unknown.length) {
    throw new Error(
      'Review unsupported nx.json.governance fields before migration: ' +
        unknown.join(', ')
    );
  }

  if (
    legacy?.legacyPluginProbing !== undefined &&
    legacy.legacyPluginProbing !== false
  ) {
    throw new Error(
      'nx.json.governance.legacyPluginProbing is retired. List each required <plugin>/governance-extension in governance.extensions, set legacyPluginProbing to false, then migrate.'
    );
  }
  const { extensions } = parseGovernanceExtensionConfig(
    legacy ?? options,
    legacy ? 'nx.json.governance' : location
  );
  if (
    options.extensions === undefined &&
    !extensions.length &&
    legacy?.legacyPluginProbing === undefined &&
    plugins.some(
      (p) => p !== match && !/^(?:@nx\/|\.|\/|file:)/.test(pluginName(p))
    )
  ) {
    logger.warn(
      'Governance no longer probes other Nx plugins. List previous <plugin>/governance-extension modules explicitly in plugins[].options.extensions or set extensions to [].'
    );
  }
  return {
    plugins,
    index,
    entry,
    options,
    extensions,
  };
}

export function loadGovernanceExtensionConfig(
  options: LoadGovernanceExtensionConfigOptions = {}
): GovernanceExtensionConfig {
  const nxJson =
    options.nxJson ??
    parseJson<GovernanceNxJson>(
      fs.readFileSync(
        join(options.workspaceRoot ?? workspaceRoot, 'nx.json'),
        'utf8'
      )
    );
  const { extensions } = resolveGovernanceRegistration(nxJson);
  if (nxJson.governance !== undefined) logger.warn(migrate);
  return { extensions };
}
