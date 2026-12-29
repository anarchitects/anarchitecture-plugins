import { execFileSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

// Keep the spelling of rustup proxies. Invoking their realpath would execute
// rustup itself instead of the selected Cargo or rustc command.
export function executable(cwd: string, name: string, env = process.env) {
  const windows = process.platform === 'win32';
  const file = windows && !/\.exe$/i.test(name) ? name + '.exe' : name;
  const paths =
    name.includes('/') || (windows && name.includes('\\'))
      ? ['.']
      : (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  for (const dir of paths) {
    const path = resolve(cwd, dir, file);
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) continue;
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      /* Continue searching PATH for an executable. */
    }
  }
  throw new Error(
    'Missing executable ' + name + '. Check the native toolchain and PATH.'
  );
}

// Pin the MSVC linker Rust will invoke. In an ordinary terminal neither
// link.exe nor the Windows SDK is necessarily on PATH. Never pick Git's link.
export function msvcEnvironment(cwd: string, env: NodeJS.ProcessEnv) {
  const caller = process.env;
  const programs = caller['ProgramFiles(x86)'] ?? caller.ProgramFiles;
  if (!programs || !caller.SystemRoot)
    throw new Error('Missing Windows system paths for MSVC.');
  let tools = caller.VCToolsInstallDir;
  if (!tools) {
    const finder = join(
      programs,
      'Microsoft Visual Studio',
      'Installer',
      'vswhere.exe'
    );
    const installation = execFileSync(
      finder,
      [
        '-latest',
        '-products',
        '*',
        '-requires',
        'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-property',
        'installationPath',
        '-utf8',
      ],
      { cwd, encoding: 'utf8', windowsHide: true, timeout: 15000 }
    ).trim();
    if (!installation)
      throw new Error(
        'Install Visual Studio Build Tools with the MSVC x64 toolset.'
      );
    const vc = join(installation, 'VC');
    const version = readFileSync(
      join(vc, 'Auxiliary', 'Build', 'Microsoft.VCToolsVersion.default.txt'),
      'utf8'
    ).trim();
    tools = join(vc, 'Tools', 'MSVC', version);
  }
  const bin = join(tools, 'bin', 'Hostx64', 'x64');
  const sdk = caller.WindowsSdkDir ?? join(programs, 'Windows Kits', '10');
  const version =
    caller.WindowsSDKVersion?.replace(/[\\/]+$/, '') ||
    readdirSync(join(sdk, 'Lib'))
      .filter((v) => /^10\.\d+\.\d+\.\d+$/.test(v))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .find(
        (v) =>
          existsSync(join(sdk, 'Lib', v, 'um', 'x64', 'kernel32.lib')) &&
          existsSync(join(sdk, 'Lib', v, 'ucrt', 'x64', 'ucrt.lib'))
      );
  if (!version) throw new Error('Install the Windows SDK with x64 libraries.');
  const lib = join(sdk, 'Lib', version);
  const include = join(sdk, 'Include', version);
  Object.assign(env, {
    VCToolsInstallDir: tools,
    WindowsSdkDir: sdk,
    WindowsSDKVersion: version,
    CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER: join(bin, 'link.exe'),
    PATH: [bin, join(sdk, 'bin', version, 'x64'), env.PATH].join(delimiter),
    LIB: [
      join(tools, 'lib', 'x64'),
      join(lib, 'ucrt', 'x64'),
      join(lib, 'um', 'x64'),
    ].join(delimiter),
    INCLUDE: [
      join(tools, 'include'),
      ...['ucrt', 'shared', 'um', 'winrt'].map((d) => join(include, d)),
    ].join(delimiter),
  });
}
