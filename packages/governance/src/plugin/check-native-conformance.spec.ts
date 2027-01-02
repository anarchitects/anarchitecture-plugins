import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkNativeConformance } from './check-native-conformance.js';

describe('workspace-local Nx Conformance invocation', () => {
  let root: string;
  const config = {
    conformance: {
      outputPath: 'proof.json',
      rules: [{ rule: 'local', projects: [{ matcher: 'web' }] }],
    },
  };
  const rule = {
    ruleSpecifier: 'local',
    resolvedStatus: 'enforced',
    severity: 'low',
    details: { violations: [] },
    runnerData: {
      countOfOriginalViolations: 0,
      countOfViolationsFilteredByProjects: 0,
      countOfViolationsFixedByGenerator: 0,
    },
  };
  function write(file: string, data: unknown) {
    writeFileSync(join(root, file), JSON.stringify(data));
  }
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'governance native '));
    write('nx.json', config);
    const version = '24.1.0';
    for (const pkg of ['nx', '@nx/conformance']) {
      mkdirSync(join(root, 'node_modules', pkg), { recursive: true });
      write('node_modules/' + pkg + '/package.json', {
        name: pkg,
        version,
        bin: { nx: 'cli.cjs' },
      });
    }
    writeFileSync(
      join(root, 'node_modules/nx/cli.cjs'),
      `
      const fs=require('node:fs');
      fs.appendFileSync('calls',process.argv.slice(2).join(' '));
      if(fs.existsSync('next.json')) fs.copyFileSync('next.json','proof.json');
      process.exitCode = fs.existsSync('error') ? 1 : 0;
    `
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('executes once without fixing and returns the configured scope', () => {
    write('next.json', { ruleResults: [rule] });
    expect(checkNativeConformance(root).native).toMatchObject({
      status: 'passed',
      rules: [{ projects: ['web'] }],
    });
    expect(readFileSync(join(root, 'calls'), 'utf8')).toBe('conformance:check');
  });

  it.each([true, false])(
    'rejects missing or stale output (existing: %s)',
    (existing) => {
      if (existing) write('proof.json', { ruleResults: [rule] });
      expect(() => checkNativeConformance(root)).toThrow('fresh results');
      if (existing)
        expect(
          JSON.parse(readFileSync(join(root, 'proof.json'), 'utf8'))
        ).toEqual({ ruleResults: [rule] });
    }
  );
  it('rejects inconsistent exit codes', () => {
    write('next.json', { ruleResults: [rule] });
    write('error', true);
    expect(() => checkNativeConformance(root)).toThrow('exit status');
  });
  it.each([
    { ruleResults: [] },
    { ruleResults: [{ ...rule, ruleSpecifier: 'other' }] },
    { ruleResults: [{ ...rule, resolvedStatus: 'evaluated' }] },
  ])('rejects incomplete or unrelated coverage %#', (report) => {
    write('next.json', report);
    expect(() => checkNativeConformance(root)).toThrow(/Incomplete|Unexpected/);
  });
  it.each([false, '../proof.json'])(
    'rejects an unsafe or disabled output path %s',
    (outputPath) => {
      write('nx.json', { conformance: { ...config.conformance, outputPath } });
      expect(() => checkNativeConformance(root)).toThrow(/inside|relative/);
    }
  );
  it('requires an active rule', () => {
    write('nx.json', {
      conformance: { rules: [{ rule: 'local', status: 'disabled' }] },
    });
    expect(() => checkNativeConformance(root)).toThrow('active');
  });
});
