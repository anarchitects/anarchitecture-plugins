import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { cacheableHost, rustHost, type Host } from './host';
import { executable, msvcEnvironment } from './native-tools';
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
  if (caller.NX_NO_CLOUD !== 'true')
    unsupported('Cached builds require local execution with NX_NO_CLOUD=true');
  for (const key of Object.keys(caller)) {
    const setting = process.platform === 'win32' ? key.toUpperCase() : key;
    if (
      caller[key] &&
      /^(RUSTC|RUSTFLAGS|CARGO_(ENCODED_RUSTFLAGS|TARGET_|PROFILE_|BUILD_))/.test(
        setting
      ) &&
      ![
        'CARGO_TARGET_DIR',
        'CARGO_BUILD_TARGET_DIR',
        'CARGO_BUILD_BUILD_DIR',
      ].includes(setting)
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
  const windows = process.platform === 'win32';
  const tools = windows ? ['cargo', 'rustc'] : ['cargo', 'rustc', 'cc', 'ld'];
  const paths = tools.map((tool) => dirname(executable(cwd, tool)));
  // Preserve PATH precedence when Cargo and rustc live in different
  // directories and the Cargo directory also contains another compiler.
  const order = (caller.PATH ?? caller.Path ?? '')
    .split(delimiter)
    .map((dir) => resolve(cwd, dir));
  paths.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (windows) {
    if (!caller.SystemRoot) unsupported('Missing Windows SystemRoot');
    paths.push(join(caller.SystemRoot, 'System32'), caller.SystemRoot);
  } else paths.push('/usr/bin', '/bin');
  const env: NodeJS.ProcessEnv = {
    PATH: [...new Set(paths)].join(delimiter),
    HOME: caller.HOME,
    RUSTUP_AUTO_INSTALL: '0',
    CARGO_NET_OFFLINE: 'true',
  };
  for (const key of [
    'RUSTUP_HOME',
    'RUSTUP_TOOLCHAIN',
    ...(process.platform === 'darwin'
      ? ['DEVELOPER_DIR', 'MACOSX_DEPLOYMENT_TARGET', 'SDKROOT']
      : []),
    ...(windows
      ? [
          'SystemRoot',
          'COMSPEC',
          'USERPROFILE',
          'TEMP',
          'TMP',
          'LOCALAPPDATA',
          'APPDATA',
          'ProgramFiles',
          'ProgramFiles(x86)',
          'ProgramData',
        ]
      : []),
  ]) {
    if (caller[key]) env[key] = caller[key];
  }
  if (windows && rustHost(cwd) === 'x86_64-pc-windows-msvc')
    msvcEnvironment(cwd, env);
  if (process.platform === 'darwin')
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

export function fingerprint(encoded: string, staged = false, expected?: Host) {
  const cwd = realpathSync(
    resolve(Buffer.from(encoded, 'base64url').toString())
  );
  const env = buildEnvironment(cwd, staged);
  return toolchainKey(cwd, env, expected);
}

export function toolchainKey(
  cwd: string,
  env: NodeJS.ProcessEnv,
  expected?: Host
) {
  const host = rustHost(cwd, expected, env);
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
      host,
      process.versions.modules,
      process.versions.napi,
      process.platform,
      process.arch,
      process.version,
      env,
      run('cargo', '-vV'),
      run('rustc', '-vV'),
      run('rustc', '--print', 'sysroot'),
    ])
  );
  const file = (path: string) => {
    const resolved = realpathSync(path);
    hash.update(
      JSON.stringify([
        path,
        resolved,
        createHash('sha256').update(readFileSync(resolved)).digest('hex'),
      ])
    );
  };
  // Unsupported cache hosts still need a live identity for the pre/post
  // checks, but must not depend on probes for a different linker or SDK.
  if (host === 'aarch64-apple-darwin') {
    if (!env.SDKROOT) unsupported('Missing SDKROOT');
    hash.update(
      JSON.stringify([
        run('cc', '--version'),
        run('ld', '-version_details'),
        run('/usr/bin/xcrun', '--find', 'cc'),
        run('/usr/bin/xcrun', '--find', 'ld'),
      ])
    );
    file(join(env.SDKROOT, 'SDKSettings.json'));
  } else if (host === 'x86_64-unknown-linux-gnu') {
    hash.update(
      JSON.stringify([
        run('cc', '--version'),
        run('cc', '-dumpmachine'),
        run('cc', '-print-sysroot'),
        run('ld', '--version'),
      ])
    );
    file(executable(cwd, 'cc', env));
    file(executable(cwd, run('cc', '-print-prog-name=ld'), env));
    hash.update(run('getconf', 'GNU_LIBC_VERSION'));
    file(run('cc', '-print-file-name=libc.so.6'));
  } else if (host === 'x86_64-pc-windows-msvc') {
    file(executable(cwd, 'cl', env));
    file(executable(cwd, 'link', env));
    const [msvc, ucrt, um] = (env.LIB ?? '').split(delimiter);
    file(join(msvc, 'vcruntime.lib'));
    file(join(ucrt, 'ucrt.lib'));
    file(join(um, 'kernel32.lib'));
  } else if (cacheableHost(host)) {
    unsupported('Missing native toolchain fingerprint for ' + host);
  }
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
