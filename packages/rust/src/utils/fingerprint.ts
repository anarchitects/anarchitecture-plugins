import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { cacheHost, rustHost } from './host';
import { parse } from 'smol-toml';

function unsupported(detail: string): never {
  throw new Error(
    `${detail}. Remove cacheBuilds, localStage or localCache to use ordinary uncached tasks.`
  );
}

// Only this environment reaches a cached compiler invocation. In particular
// arbitrary env!() reads cannot introduce unkeyed caller state.
export function buildEnvironment(cwd: string, staged = false) {
  const caller = process.env;
  if (
    process.platform !== 'darwin' ||
    process.arch !== 'arm64' ||
    caller.NX_NO_CLOUD !== 'true'
  )
    unsupported(
      'Cached builds require local macOS ARM64 with NX_NO_CLOUD=true'
    );
  for (const key of Object.keys(caller)) {
    if (
      caller[key] &&
      /^(RUSTC|RUSTFLAGS|CARGO_(ENCODED_RUSTFLAGS|TARGET_|PROFILE_|BUILD_))/.test(
        key
      ) &&
      ![
        'CARGO_TARGET_DIR',
        'CARGO_BUILD_TARGET_DIR',
        'CARGO_BUILD_BUILD_DIR',
      ].includes(key)
    )
      unsupported(`Uncontrolled compiler setting ${key}`);
  }
  // Cargo reads ancestor configuration even when --manifest-path is explicit.
  for (let dir = cwd; ; dir = dirname(dir)) {
    for (const file of ['config', 'config.toml']) {
      const path = join(dir, '.cargo', file);
      if (!existsSync(path)) continue;
      const config = parse(readFileSync(path, 'utf8'));
      // A staged workspace may explicitly disable incremental compilation.
      if (
        staged &&
        config.build &&
        typeof config.build === 'object' &&
        'incremental' in config.build &&
        config.build.incremental === false &&
        Object.keys(config.build).length === 1
      )
        delete config.build;
      if (
        dir !== cwd ||
        Object.keys(config).some((k) => k !== 'net') ||
        (config.net &&
          (typeof config.net !== 'object' ||
            Object.keys(config.net).some((k) => k !== 'offline')))
      )
        unsupported(`Uncontrolled Cargo configuration at ${path}`);
    }
    if (dirname(dir) === dir) break;
  }

  // Yarn injects a different temporary bin directory on every invocation.
  // Resolve only the native tool directories and use those for both phases.
  const paths = ['cargo', 'rustc', 'cc', 'ld'].map((tool) =>
    dirname(
      execFileSync('/usr/bin/which', [tool], { cwd, encoding: 'utf8' }).trim()
    )
  );
  // Preserve PATH precedence when Cargo and rustc live in different
  // directories and the Cargo directory also contains another compiler.
  const order = caller.PATH?.split(':') ?? [];
  paths.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const env: NodeJS.ProcessEnv = {
    PATH: [...new Set([...paths, '/usr/bin', '/bin'])].join(':'),
    HOME: caller.HOME,
    RUSTUP_AUTO_INSTALL: '0',
    CARGO_NET_OFFLINE: 'true',
  };
  for (const key of [
    'RUSTUP_HOME',
    'RUSTUP_TOOLCHAIN',
    'DEVELOPER_DIR',
    'MACOSX_DEPLOYMENT_TARGET',
    'SDKROOT',
  ]) {
    if (caller[key]) env[key] = caller[key];
  }
  env.SDKROOT = realpathSync(
    env.SDKROOT ||
      execFileSync('/usr/bin/xcrun', ['--sdk', 'macosx', '--show-sdk-path'], {
        cwd,
        env,
        encoding: 'utf8',
      }).trim()
  );
  return env;
}

export function fingerprint(encoded: string, staged = false) {
  const cwd = realpathSync(
    resolve(Buffer.from(encoded, 'base64url').toString())
  );
  const env = buildEnvironment(cwd, staged);
  const run = (tool: string, ...args: string[]) =>
    execFileSync(tool, args, {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 15000,
    }).trim();
  const hash = createHash('sha256');
  hash.update(
    JSON.stringify([
      cwd,
      rustHost(cwd, cacheHost, env),
      process.versions.modules,
      process.versions.napi,
      process.platform,
      process.arch,
      process.version,
      env,
      run('cargo', '-vV'),
      run('rustc', '-vV'),
      run('rustc', '--print', 'sysroot'),
      run('cc', '--version'),
      run('ld', '-version_details'),
      run('/usr/bin/xcrun', '--find', 'cc'),
      run('/usr/bin/xcrun', '--find', 'ld'),
    ])
  );
  if (!env.SDKROOT) unsupported('Missing SDKROOT');
  hash.update(readFileSync(join(env.SDKROOT, 'SDKSettings.json')));
  // A local tarball can change without a version bump.
  const dist = dirname(__dirname);
  for (const file of readdirSync(dist, {
    recursive: true,
    encoding: 'utf8',
  }).sort()) {
    if (file.endsWith('.js'))
      hash.update(file).update(readFileSync(join(dist, file)));
  }
  return hash.digest('hex');
}
