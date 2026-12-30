import { execFileSync } from 'node:child_process';
import { arch, platform } from 'node:os';

const appleArm = 'aarch64-apple-darwin';

export const hosts = {
  [appleArm]: ['darwin', 'arm64'],
  'x86_64-apple-darwin': ['darwin', 'x64'],
  'x86_64-unknown-linux-gnu': ['linux', 'x64'],
  'aarch64-unknown-linux-gnu': ['linux', 'arm64'],
  'x86_64-unknown-linux-musl': ['linux', 'x64'],
  'x86_64-pc-windows-msvc': ['win32', 'x64'],
  'aarch64-pc-windows-msvc': ['win32', 'arm64'],
} as const;

export type Host = keyof typeof hosts;

// Qualification is per capability. A valid Rust host can always run fresh.
// Keep the check and publication tasks even when the middle task cannot replay.
export function cacheableHost(
  host: Host,
  profile: 'native' | 'registry' | 'wasm' = 'native'
) {
  return (
    host === appleArm ||
    (profile === 'native' &&
      (host === 'x86_64-unknown-linux-gnu' ||
        host === 'x86_64-pc-windows-msvc'))
  );
}

export function nativeTarget(value: string): Host {
  if (typeof value !== 'string' || !Object.hasOwn(hosts, value))
    throw new Error(
      `Unsupported native target ${value}. Use the installed Rust host or an explicit Nx command.`
    );
  return value as Host;
}

// Resolve in the workspace so rustup respects its toolchain file. Never install
// a missing toolchain as a side effect of discovery or task execution.
export function rustHost(
  cwd: string,
  requested?: string,
  env = process.env
): Host {
  const compiler = env.RUSTC || 'rustc';
  let version: string;
  try {
    version = execFileSync(compiler, ['-vV'], {
      cwd,
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
      env: { ...env, RUSTUP_AUTO_INSTALL: '0', CARGO_NET_OFFLINE: 'true' },
    });
  } catch (cause) {
    throw new Error(
      `Cannot determine the native Rust host with ${compiler} -vV in ${cwd}. Check the toolchain and PATH.`,
      { cause }
    );
  }
  const triple = nativeTarget(
    /^host: (\S+)\s*$/m.exec(version)?.[1] ?? 'unknown'
  );
  if (hosts[triple][0] !== platform())
    throw new Error(
      `Unsupported nx-rust host ${platform()} for Rust toolchain ${triple}.`
    );
  if (requested !== undefined && requested !== triple)
    throw new Error(
      `Expected native target ${triple}, received ${requested}. Omit target to follow the active toolchain. Cross-compilation requires an explicit command.`
    );
  return triple;
}

export function checkNodeHost(host: Host) {
  const [os, cpu] = hosts[host];
  if (platform() !== os || arch() !== cpu)
    throw new Error(
      `Node ${platform()} ${arch()} cannot load an addon for ${host}. Match Node and Rust architectures.`
    );
  if (os === 'linux') {
    const report = process.report.getReport() as {
      header: { glibcVersionRuntime?: string };
      sharedObjects: string[];
    };
    const libc = report.header.glibcVersionRuntime
      ? 'gnu'
      : report.sharedObjects.some((file) =>
          /(?:ld-musl-|libc\.musl-)/.test(file)
        )
      ? 'musl'
      : 'unknown';
    if (!host.endsWith('-' + libc))
      throw new Error(
        `Node libc (${libc}) does not match Rust target ${host}. Check glibc and musl separately.`
      );
  }
}

export function artifactName(
  host: Host,
  name: string,
  kind: 'bin' | 'lib' | 'cdylib'
) {
  const [os] = hosts[host];
  if (kind === 'bin') return os === 'win32' ? name + '.exe' : name;
  if (kind === 'lib') return 'lib' + name + '.rlib';
  if (os === 'win32') return name + '.dll';
  return 'lib' + name + (os === 'darwin' ? '.dylib' : '.so');
}

// Validate the container, library type and CPU without loading untrusted code.
// ELF machine IDs alone cannot distinguish glibc from musl.
export function checkAddon(bytes: Buffer, host: Host) {
  const [os, cpu] = hosts[host];
  const arm = cpu === 'arm64';
  if (os === 'darwin') {
    if (
      bytes.length >= 32 &&
      bytes.readUInt32LE(0) === 0xfeedfacf &&
      bytes.readUInt32LE(4) === (arm ? 0x0100000c : 0x01000007) &&
      bytes.readUInt32LE(12) === 6
    )
      return;
  } else if (os === 'linux') {
    if (
      bytes.length >= 64 &&
      bytes.readUInt32BE(0) === 0x7f454c46 &&
      bytes[4] === 2 &&
      bytes[5] === 1 &&
      bytes.readUInt16LE(16) === 3 &&
      bytes.readUInt16LE(18) === (arm ? 183 : 62)
    )
      return;
  } else if (bytes.length >= 64 && bytes.readUInt16LE(0) === 0x5a4d) {
    const pe = bytes.readUInt32LE(0x3c);
    if (
      pe >= 64 &&
      pe + 26 <= bytes.length &&
      bytes.readUInt32LE(pe) === 0x4550 &&
      bytes.readUInt16LE(pe + 4) === (arm ? 0xaa64 : 0x8664) &&
      bytes.readUInt16LE(pe + 22) & 0x2000 &&
      bytes.readUInt16LE(pe + 24) === 0x20b
    )
      return;
  }
  throw new Error(
    `Expected a ${host === appleArm ? 'macOS ARM64' : host} dynamic library.`
  );
}
