import { logger } from '@nx/devkit';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  loadGovernanceExtensionConfig,
  type GovernanceNxJson,
} from './config.js';

const plugin = '@anarchitects/nx-governance';
const extensions = [
  { package: 'plugin-a', optional: true, options: { custom: true } },
];

describe('Governance configuration', () => {
  afterEach(() => jest.restoreAllMocks());
  it.each([plugin, plugin + '/plugin'])(
    'reads %s from the workspace',
    (name) => {
      const workspaceRoot = mkdtempSync(join(tmpdir(), 'governance config '));
      try {
        writeFileSync(
          join(workspaceRoot, 'nx.json'),
          JSON.stringify({
            plugins: ['@nx/owners', { plugin: name, options: { extensions } }],
          })
        );
        expect(loadGovernanceExtensionConfig({ workspaceRoot })).toEqual({
          extensions,
        });
      } finally {
        rmSync(workspaceRoot, { recursive: true, force: true });
      }
    }
  );

  it('translates an old explicit list with a migration warning', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    expect(
      loadGovernanceExtensionConfig({
        nxJson: { governance: { legacyPluginProbing: false, extensions } },
      })
    ).toEqual({ extensions });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('init --migrateOnly')
    );
  });

  it.each<[GovernanceNxJson, string]>([
    [{ plugins: [plugin, { plugin: plugin + '/plugin' }] }, 'Conflicting'],
    [
      {
        plugins: [{ plugin, options: { extensions: [] } }],
        governance: { extensions },
      },
      'Conflicting',
    ],
    [{ governance: { legacyPluginProbing: true } }, 'legacyPluginProbing'],
    [{ governance: { extensions: 'a' } }, 'nx.json.governance.extensions'],
    [{ plugins: [{ plugin, options: [] }] }, 'options must be an object'],
    [{ plugins: [{ plugin, options: { profileGlob: false } }] }, 'profileGlob'],
    [
      { plugins: [{ plugin, options: { extensions: [{}] } }] },
      'plugins[0].options.extensions[0].package',
    ],
    [
      {
        plugins: [
          { plugin, options: { extensions: [...extensions, ...extensions] } },
        ],
      },
      'duplicate',
    ],
    [
      { plugins: [{ plugin, options: { legacyPluginProbing: false } }] },
      'retired',
    ],
  ])('rejects invalid configuration %#', (nxJson, message) => {
    expect(() => loadGovernanceExtensionConfig({ nxJson })).toThrow(message);
  });
});
