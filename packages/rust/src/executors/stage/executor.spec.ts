import type { ExecutorContext } from '@nx/devkit';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localArtifacts } from '../../utils/local-artifacts';
import type { AddonCachePlan } from '../../utils/local-policy';
import { verifySelection } from '../../utils/registry';
import { selectBuild } from '../../utils/local-stage';
import { nativePlan, receipt } from '../../utils/native';
import {
  digest,
  nativeInputs,
  type LocalPlan,
} from '../../utils/native-inputs';
import { wasmFiles } from '../../utils/wasm-cache';
import stage from './executor';

jest.mock('../../utils/host', () => ({
  ...jest.requireActual('../../utils/host'),
  rustHost: () => 'aarch64-apple-darwin',
}));

jest.mock('../../utils/native-inputs', () => ({
  ...jest.requireActual('../../utils/native-inputs'),
  nativeInputs: jest.fn(),
}));

const plan = nativePlan(
  {
    outputPath: 'dist/build',
    addon: 'addon.node',
    declarations: ['types.d.ts'],
    localStage: { outputPath: 'dist/replay' },
  },
  'node-build',
  'binding',
  'pkg',
  '.'
) as LocalPlan;

let root: string;
let snapshot: string;
let output: string;
function run(targetName = 'node-stage') {
  return stage({}, {
    root,
    projectName: 'binding',
    targetName,
    projectGraph: {
      nodes: {
        binding: {
          data: { metadata: { nxRust: { nodeTasks: { native: plan } } } },
        },
      },
    },
  } as unknown as ExecutorContext);
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'rust-stage-')));
  snapshot = join(root, plan.outputPath);
  output = join(root, plan.stage.outputPath);
  mkdirSync(snapshot, { recursive: true });
  // Minimal Mach-O header for the byte checks. The packed proof loads real addons.
  const bytes = Buffer.alloc(32);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(0x0100000c, 4);
  bytes.writeUInt32LE(6, 12);
  writeFileSync(join(snapshot, plan.addon), bytes);
  for (const dir of [root, snapshot])
    writeFileSync(join(dir, 'types.d.ts'), 'export {};');
  jest.mocked(nativeInputs).mockReturnValue('selected');
  selectBuild(root, plan)(snapshot);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('binds registry review to verified crates, features, manifests and build script', () => {
  const cache: AddonCachePlan = {
    host: plan.stage.host,
    build: 'node-build',
    addon: plan.addon,
    options: plan.options,
    declarations: [],
    sharedInputs: [],
    packageJson: 'package.json',
    manifest: 'binding/Cargo.toml',
    workspaceManifest: 'Cargo.toml',
    profile: 'release',
    outputPath: plan.outputPath,
    packageId: plan.packageId,
    dependencies: [],
    reviewedRegistry: 'inspect',
  };
  const dep = {
    id: 'helper@1.2.3',
    checksum: digest('archive'),
    features: ['first'],
    executables: ['proc-macro'],
  };
  const other = { ...dep, id: 'library@1.0.0', executables: [] };
  const check = (crate = dep, script = 'original', manifest = 'manifest') =>
    verifySelection(cache, [other, crate], [manifest], script);
  expect(() => check()).toThrow(/helper@1.2.3.*local build.rs/);
  cache.reviewedRegistry = digest(
    JSON.stringify([
      'release',
      plan.options,
      plan.addon,
      ['manifest'],
      'original',
      [dep, other],
    ])
  );
  expect(() => check()).not.toThrow();
  expect(() => check({ ...dep, checksum: digest('replacement') })).toThrow(
    /reviewedRegistry/
  );
  expect(() => check({ ...dep, features: ['second'] })).toThrow(
    /reviewedRegistry/
  );
  expect(() => check(dep, 'changed')).toThrow(/reviewedRegistry/);
  expect(() => check(dep, 'original', 'changed')).toThrow(/reviewedRegistry/);
});

it('refuses to seal an artifact that embeds a transient build directory', () => {
  const cache = localArtifacts(
    root,
    'dist/selected',
    '-compiled',
    'native',
    ['addon.node'],
    () => 'key'
  );
  cache.check();
  writeFileSync(join(snapshot, 'addon.node'), '/tmp/nx-rust-task-AbC123/out');
  expect(() =>
    cache.seal(snapshot, '/private/tmp/nx-rust-task-AbC123')
  ).toThrow(/temporary build path/);
});

it('preserves the Web receipt format and rejects changes after restoration', () => {
  const files = wasmFiles('demo');
  let key = 'original';
  const web = localArtifacts(
    root,
    'dist/web',
    '-generated',
    'WASM',
    files,
    () => key
  );
  web.check();
  const generated = join(root, 'dist/web-generated');
  mkdirSync(generated);
  for (const file of files) writeFileSync(join(generated, file), file);
  const marker = digest(
    JSON.stringify([key, files.map((file) => digest(file))])
  );
  expect(web.signature(generated)).toEqual(marker);
  writeFileSync(join(generated, receipt), marker);
  web.publish();
  for (const file of files)
    expect(readFileSync(join(root, 'dist/web', file), 'utf8')).toBe(file);
  key = 'changed';
  expect(web.publish).toThrow(/WASM inputs changed/);
  expect(existsSync(join(root, 'dist/web'))).toBe(false);
});

it('rejects a stale compile receipt, unexpected files and interrupted input checks', () => {
  const build = localArtifacts(
    root,
    'dist/dev',
    '-compiled',
    'stageBuilds',
    ['probe'],
    () => 'key'
  );
  build.check();
  const dir = join(root, 'dist/dev-compiled');
  mkdirSync(dir);
  writeFileSync(join(dir, 'probe'), 'binary');
  const signature = build.signature(dir);
  writeFileSync(join(dir, receipt), 'stale');
  expect(build.publish).toThrow(/digest mismatch/);
  writeFileSync(join(dir, receipt), signature);
  writeFileSync(join(dir, 'unexpected'), 'owned by another task');
  expect(build.publish).toThrow(/digest mismatch/);
  expect(build.check).toThrow(/Unexpected/);
  expect(existsSync(join(root, 'dist/dev'))).toBe(false);
  expect(existsSync(join(root, 'dist/dev-inputs'))).toBe(false);
  expect(existsSync(join(dir, 'unexpected'))).toBe(true);
});

it('rejects a changed snapshot before copying and removes stale files', async () => {
  await run('node-stage-copy');
  writeFileSync(join(snapshot, receipt), 'changed');
  await expect(run('node-stage-copy')).rejects.toThrow(/Changed native inputs/);
  expect(existsSync(output)).toBe(false);
});

it.each(['addon.node', 'types.d.ts'])(
  'rejects corrupted restored %s without losing the source',
  async (file) => {
    await run('node-stage-copy');
    await expect(run()).resolves.toEqual({ success: true });
    const path = join(output, file);
    writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.of(1)]));
    await expect(run()).rejects.toThrow(
      /digest mismatch|Changed native declaration/
    );
    expect(existsSync(output)).toBe(false);
    await expect(run('node-stage-copy')).resolves.toEqual({ success: true });
  }
);

it('refuses an alias of the selected build and preserves its files', async () => {
  symlinkSync(snapshot, output, 'dir');
  await expect(run('node-stage-copy')).rejects.toThrow(/symlink/);
  expect(existsSync(join(snapshot, plan.addon))).toBe(true);
});

it('does not select a build when its inputs change during compilation', () => {
  const finish = selectBuild(root, plan);
  jest.mocked(nativeInputs).mockReturnValueOnce('different');
  expect(() => finish(snapshot)).toThrow(/changed during compilation/);
});
