import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExecutorContext } from '@nx/devkit';
import * as devkit from '@nx/devkit';
import typeormVersion from './executor.js';
import { spawn } from '../../utils/spawn.js';

jest.mock('../../utils/spawn.js', () => ({
  spawn: jest.fn(),
}));

describe('version executor', () => {
  let context: ExecutorContext;
  let tempDir: string;
  let spawnMock: jest.MockedFunction<typeof spawn>;
  let getPmSpy: jest.SpyInstance;

  beforeEach(() => {
    spawnMock = jest.mocked(spawn);
    spawnMock.mockResolvedValue(0);
    tempDir = mkdtempSync(join(tmpdir(), 'nx-typeorm-version-'));
    context = {
      root: tempDir,
    } as unknown as ExecutorContext;

    getPmSpy = jest
      .spyOn(devkit, 'getPackageManagerCommand')
      .mockReturnValue({ exec: 'pnpm exec' } as ReturnType<
        typeof devkit.getPackageManagerCommand
      >);
  });

  afterEach(() => {
    getPmSpy.mockRestore();
    jest.clearAllMocks();
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('keeps the launcher and literal arguments separate', async () => {
    getPmSpy.mockReturnValue({
      exec: '"C:\\Program Files\\pnpm.cmd"  exec',
    } as ReturnType<typeof devkit.getPackageManagerCommand>);
    const args = ['--name', 'with spaces & symbols', 'dir\\test'];
    spawnMock.mockResolvedValue(17);
    await expect(typeormVersion({ args }, context)).resolves.toEqual({
      success: false,
    });
    expect(spawnMock).toHaveBeenCalledWith(
      'C:\\Program Files\\pnpm.cmd',
      ['exec', 'typeorm', 'version', ...args],
      { cwd: context.root }
    );
  });

  it('invokes typeorm version', async () => {
    const result = await typeormVersion({}, context);

    expect(result).toEqual({ success: true });
    const [command, args] = spawnMock.mock.calls[0];
    expect(command).toBe('pnpm');
    expect(args).toEqual(['exec', 'typeorm', 'version']);
  });
});
