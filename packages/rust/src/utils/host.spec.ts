import childProcess = require('node:child_process');
import os = require('node:os');
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  artifactName,
  checkAddon,
  checkNodeHost,
  hosts,
  rustHost,
  type Host,
} from './host';
import { compilerArtifacts } from './artifacts';
import { packageIdentity } from './native';

afterEach(() => jest.restoreAllMocks());

it('keeps the executor schema aligned with native toolchain recognition', () => {
  const schema = JSON.parse(
    readFileSync(join(__dirname, '../../schemas/cargo.json'), 'utf8')
  );
  expect(schema.properties.target.enum.sort()).toEqual(
    Object.keys(hosts).sort()
  );
});

it.each(Object.keys(hosts) as Host[])(
  'resolves %s from the active compiler and rejects cross targets',
  (host) => {
    const [osName, cpu] = hosts[host];
    jest.spyOn(os, 'platform').mockReturnValue(osName);
    jest.spyOn(os, 'arch').mockReturnValue(cpu);
    const probe = jest
      .spyOn(childProcess, 'execFileSync')
      .mockReturnValue('rustc 1.100.1\r\nhost: ' + host + '\r\n');
    expect(rustHost('space here')).toBe(host);
    expect(probe).toHaveBeenCalledWith(
      expect.any(String),
      ['-vV'],
      expect.objectContaining({
        cwd: 'space here',
        env: expect.objectContaining({ RUSTUP_AUTO_INSTALL: '0' }),
      })
    );
    expect(rustHost('.', host)).toBe(host);
    expect(() =>
      rustHost(
        '.',
        osName === 'linux' ? 'aarch64-apple-darwin' : 'x86_64-unknown-linux-gnu'
      )
    ).toThrow(/Cross-compilation/);
    expect(artifactName(host, 'bridge', 'lib')).toBe('libbridge.rlib');
    expect(artifactName(host, 'bridge', 'bin')).toBe(
      osName === 'win32' ? 'bridge.exe' : 'bridge'
    );
    expect(artifactName(host, 'bridge', 'cdylib')).toBe(
      osName === 'win32'
        ? 'bridge.dll'
        : osName === 'darwin'
        ? 'libbridge.dylib'
        : 'libbridge.so'
    );
    jest.spyOn(os, 'arch').mockReturnValue(cpu === 'arm64' ? 'x64' : 'arm64');
    expect(() => checkNodeHost(host)).toThrow(/architectures/);
  }
);

it('does not equate x64 glibc and musl or assume an unknown libc', () => {
  jest.spyOn(os, 'platform').mockReturnValue('linux');
  jest.spyOn(os, 'arch').mockReturnValue('x64');
  const report = jest.spyOn(process.report, 'getReport');
  report.mockReturnValue({
    header: { glibcVersionRuntime: '2.36' },
    sharedObjects: [],
  });
  checkNodeHost('x86_64-unknown-linux-gnu');
  expect(() => checkNodeHost('x86_64-unknown-linux-musl')).toThrow(/libc/);
  report.mockReturnValue({
    header: {},
    sharedObjects: ['/lib/ld-musl-x86_64.so.1'],
  });
  checkNodeHost('x86_64-unknown-linux-musl');
  expect(() => checkNodeHost('x86_64-unknown-linux-gnu')).toThrow(/libc/);
  report.mockReturnValue({ header: {}, sharedObjects: [] });
  expect(() => checkNodeHost('x86_64-unknown-linux-musl')).toThrow(/unknown/);
});

it('requires a 64-bit DLL for the selected PE machine and bounds the header offset', () => {
  const bytes = Buffer.alloc(384);
  bytes.write('MZ');
  bytes.writeUInt32LE(128, 60);
  bytes.write('PE', 128);
  bytes.writeUInt16LE(0x8664, 132);
  bytes.writeUInt16LE(0x2002, 150);
  bytes.writeUInt16LE(0x20b, 152);
  checkAddon(bytes, 'x86_64-pc-windows-msvc');
  expect(() => checkAddon(bytes, 'aarch64-pc-windows-msvc')).toThrow(
    /dynamic library/
  );
  bytes.writeUInt16LE(0xaa64, 132);
  checkAddon(bytes, 'aarch64-pc-windows-msvc');
  bytes.writeUInt16LE(2, 150);
  expect(() => checkAddon(bytes, 'aarch64-pc-windows-msvc')).toThrow(
    /dynamic library/
  );
  bytes.writeUInt32LE(0xffffffff, 60);
  expect(() => checkAddon(bytes, 'x86_64-pc-windows-msvc')).toThrow(
    /dynamic library/
  );
});

it('rejects foreign, truncated and non-shared ELF objects', () => {
  const bytes = Buffer.alloc(64);
  bytes.writeUInt32BE(0x7f454c46);
  bytes[4] = 2;
  bytes[5] = 1;
  bytes.writeUInt16LE(3, 16);
  bytes.writeUInt16LE(62, 18);
  checkAddon(bytes, 'x86_64-unknown-linux-gnu');
  expect(() => checkAddon(bytes, 'aarch64-unknown-linux-gnu')).toThrow(
    /dynamic library/
  );
  bytes.writeUInt16LE(183, 18);
  checkAddon(bytes, 'aarch64-unknown-linux-gnu');
  expect(() =>
    checkAddon(bytes.subarray(0, 20), 'aarch64-unknown-linux-gnu')
  ).toThrow(/dynamic library/);
  bytes.writeUInt16LE(2, 16);
  expect(() => checkAddon(bytes, 'aarch64-unknown-linux-gnu')).toThrow(
    /dynamic library/
  );
});

it('distinguishes x64 Mach-O from ARM64 and rejects executables', () => {
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32LE(0xfeedfacf);
  bytes.writeUInt32LE(0x01000007, 4);
  bytes.writeUInt32LE(6, 12);
  checkAddon(bytes, 'x86_64-apple-darwin');
  expect(() => checkAddon(bytes, 'aarch64-apple-darwin')).toThrow(/ARM64/);
  bytes.writeUInt32LE(2, 12);
  expect(() => checkAddon(bytes, 'x86_64-apple-darwin')).toThrow(
    /dynamic library/
  );
});

it('requires one Cargo-reported executable in the requested profile, even beside PDB files', () => {
  const host = 'x86_64-pc-windows-msvc';
  const file = 'probe.exe';
  const root = join(process.cwd(), 'with spaces');
  const member = join(root, 'Cargo.toml');
  const executable = join(root, host, 'release', file);
  const entries = compilerArtifacts(member, packageIdentity('id'), host, [
    { file, kind: 'bin', name: 'probe' },
  ]);
  const event = {
    reason: 'compiler-artifact',
    manifest_path: member,
    package_id: 'id',
    profile: { test: false },
    target: { name: 'probe', crate_types: ['bin'] },
    filenames: [executable, executable + '.pdb'],
    executable,
  };
  entries.message(JSON.stringify({ ...event, executable: null }));
  expect(() => entries.selected(root, true, file)).toThrow(/exactly one/);
  entries.message(JSON.stringify(event));
  expect(entries.selected(root, true, file)).toBe(executable);
  expect(() => entries.selected(root, false, file)).toThrow(/exactly one/);
  entries.message(JSON.stringify(event));
  expect(() => entries.selected(root, true, file)).toThrow(/exactly one/);
});
