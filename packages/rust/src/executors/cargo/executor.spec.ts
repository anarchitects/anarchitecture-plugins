import type { ExecutorContext } from '@nx/devkit';
import childProcess = require('node:child_process');
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import cargo from './executor';

function context(action: string) {
  return {
    root: '/work space',
    projectName: 'semantic',
    targetName: 'custom',
    projectGraph: {
      nodes: {
        semantic: {
          data: {
            metadata: {
              nxRust: { actions: { custom: action } },
              cargo: {
                workspaceManifest: 'nested/Cargo.toml',
                packageName: 'native-package',
              },
            },
          },
        },
      },
    },
  } as unknown as ExecutorContext;
}

let spawn: jest.SpyInstance;
beforeEach(() => {
  spawn = jest.spyOn(childProcess, 'spawnSync').mockImplementation(() => ({
    status: 0,
    stdout: Buffer.alloc(0),
    stderr: Buffer.alloc(0),
    pid: 1,
    output: [],
    signal: null,
  }));
});
afterEach(() => spawn.mockRestore());

it.each([
  ['build', ['build', '--profile', 'dev']],
  ['buildRelease', ['build', '--profile', 'release']],
  ['test', ['test', '--profile', 'test']],
  ['check', ['check']],
  ['lint', ['clippy']],
] as const)(
  'uses the discovered package and fixed %s action',
  async (action, command) => {
    const ctx = context(action);
    await expect(
      cargo({ features: ['foo', 'bar'], noDefaultFeatures: true }, ctx)
    ).resolves.toEqual({ success: true });
    const cwd = join(ctx.root, 'nested');
    expect(spawn).toHaveBeenCalledWith(
      'cargo',
      [
        ...command,
        '--manifest-path',
        join(cwd, 'Cargo.toml'),
        '--package',
        'native-package',
        '--frozen',
        '--target',
        'host-tuple',
        '--no-default-features',
        '--features=foo',
        '--features=bar',
      ],
      expect.objectContaining({ cwd, stdio: 'inherit' })
    );
    expect(existsSync(spawn.mock.calls[0][2].env.CARGO_TARGET_DIR)).toBe(false);
  }
);

it('limits rustfmt to a read-only check and propagates a mismatch', async () => {
  const ctx = context('format');
  await expect(cargo({ features: ['foo'] }, ctx)).rejects.toThrow(
    /fmt --check/
  );
  expect(spawn).not.toHaveBeenCalled();
  spawn.mockReturnValue({ status: 1 });
  await expect(cargo({}, ctx)).resolves.toEqual({ success: false });
  expect(spawn.mock.calls[0][1]).toEqual([
    'fmt',
    '--check',
    '--manifest-path',
    join(ctx.root, 'nested/Cargo.toml'),
    '--package',
    'native-package',
  ]);
});
