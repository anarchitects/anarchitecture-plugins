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
import { selectBuild } from '../../utils/local-stage';
import { nativePlan, receipt } from '../../utils/native';
import { nativeInputs, type LocalPlan } from '../../utils/native-inputs';
import stage from './executor';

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
  'pkg'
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
