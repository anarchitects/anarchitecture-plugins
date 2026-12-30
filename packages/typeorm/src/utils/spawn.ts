import spawnCommand from 'cross-spawn';

export interface SpawnOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

export function spawn(
  cmd: string,
  args: string[],
  options: SpawnOptions = {}
): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const env = { ...process.env, ...options.env };

  return new Promise((resolve, reject) => {
    // Resolve Windows package-manager shims without enabling a shell for argv.
    const child = spawnCommand(cmd, args, { stdio: 'inherit', cwd, env });
    child.once('error', reject);
    child.once('close', (code) => {
      resolve(code ?? 1);
    });
  });
}
