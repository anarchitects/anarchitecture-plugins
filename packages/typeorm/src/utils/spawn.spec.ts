import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from './spawn.js';

it('reports a missing launcher through the executor promise', async () => {
  await expect(spawn('nx-typeorm-no-program-755', [])).rejects.toMatchObject({
    code: 'ENOENT',
  });
});

it('preserves cwd, argv, child environment and nonzero exit status', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'typeorm argv '));
  const previous = process.env.EXPECT_ARGS;
  try {
    const args = ['a b', 'one&two', 'folder\\file', 'a "quote"'];
    writeFileSync(
      join(cwd, 'check args.cjs'),
      "require('node:assert/strict').deepEqual(process.argv.slice(2), JSON.parse(process.env.EXPECT_ARGS)); process.exitCode = 19;"
    );
    await expect(
      spawn(process.execPath, ['check args.cjs', ...args], {
        cwd,
        env: { EXPECT_ARGS: JSON.stringify(args) },
      })
    ).resolves.toBe(19);
    expect(process.env.EXPECT_ARGS).toBe(previous);
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('resolves a native launcher in a directory with spaces', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'typeorm launcher '));
  try {
    const windows = process.platform === 'win32';
    const cmd = join(cwd, windows ? 'manager.cmd' : 'manager');
    writeFileSync(
      cmd,
      windows
        ? '@node check.cjs %*\r\n'
        : '#!/bin/sh\nexec node check.cjs "$@"\n',
      { mode: 0o755 }
    );
    writeFileSync(
      join(cwd, 'check.cjs'),
      "require('node:assert/strict').deepEqual(process.argv.slice(2), ['exec', 'path with spaces']); process.exitCode = 23;"
    );
    await expect(
      spawn(cmd, ['exec', 'path with spaces'], { cwd })
    ).resolves.toBe(23);
  } finally {
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
});

it('treats a child terminated by signal as a failure', async () => {
  await expect(
    spawn(process.execPath, ['-e', 'process.kill(process.pid, "SIGTERM")'])
  ).resolves.not.toBe(0);
});
