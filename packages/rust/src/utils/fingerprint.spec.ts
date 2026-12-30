import childProcess = require('node:child_process');
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { toolchainKey } from './fingerprint';
import { hosts, rustHost, type Host } from './host';
import { executable } from './native-tools';

jest.mock('./host', () => ({
  ...jest.requireActual('./host'),
  rustHost: jest.fn(),
}));

let root: string;
let env: NodeJS.ProcessEnv;
const path = (name: string) => join(root, name);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'nx rust tools '));
  env = { PATH: root, SDKROOT: root, LIB: [root, root, root].join(delimiter) };
  for (const name of ['cl', 'link', 'cc', 'ld']) {
    writeFileSync(
      path(name + (process.platform === 'win32' ? '.exe' : '')),
      name,
      { mode: 0o755 }
    );
  }
  for (const name of [
    'SDKSettings.json',
    'libc.so.6',
    'kernel32.lib',
    'vcruntime.lib',
    'ucrt.lib',
  ])
    writeFileSync(path(name), name);
  jest.spyOn(childProcess, 'execFileSync').mockImplementation((tool, args) => {
    if (tool === 'cc' && args?.[0] === '-print-prog-name=ld') return 'ld';
    if (tool === 'cc' && args?.[0] === '-print-file-name=libc.so.6')
      return path('libc.so.6');
    return 'same tool version';
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function key(host: Host) {
  jest.mocked(rustHost).mockReturnValue(host);
  return toolchainKey(root, env, host);
}

it('isolates host architecture, platform and libc even with identical version strings', () => {
  const triples = Object.keys(hosts) as Host[];
  expect(new Set(triples.map(key)).size).toBe(triples.length);
});

it.each<[Host, string]>([
  ['aarch64-apple-darwin', 'SDKSettings.json'],
  ['x86_64-unknown-linux-gnu', 'libc.so.6'],
  ['x86_64-unknown-linux-gnu', 'ld'],
  ['x86_64-unknown-linux-gnu', 'cc'],
  ['x86_64-pc-windows-msvc', 'cl'],
  ['x86_64-pc-windows-msvc', 'link'],
  ['x86_64-pc-windows-msvc', 'kernel32.lib'],
  ['x86_64-pc-windows-msvc', 'ucrt.lib'],
  ['x86_64-pc-windows-msvc', 'vcruntime.lib'],
])('invalidates %s when %s changes in place', (host, name) => {
  const original = key(host);
  expect(key(host)).toBe(original);
  writeFileSync(
    name.includes('.') ? path(name) : executable(root, name, env),
    'new bytes'
  );
  expect(key(host)).not.toBe(original);
});
