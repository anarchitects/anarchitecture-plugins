import { readJsonFile } from '@nx/devkit';
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { readConformanceSnapshot } from '../conformance-adapter/conformance-adapter.js';

// Keep this optional feature independent of types absent on older host devkits.
interface NativeConfiguration {
  outputPath?: string | false;
  rules: Array<{
    rule: string;
    status?: 'enforced' | 'evaluated' | 'disabled';
    projects?: (string | { matcher: string })[];
  }>;
}

// Nx owns the output. Never delete an existing report or accept one left
// behind by a failed command. A clean rerun can legitimately emit equal bytes.
function fileStamp(file: string) {
  const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat && [stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':');
}

export function checkNativeConformance(root: string) {
  const { conformance } = readJsonFile<{ conformance?: NativeConfiguration }>(
    join(root, 'nx.json')
  );
  if (!conformance?.rules?.some((rule) => rule.status !== 'disabled')) {
    throw new Error(
      'Configure at least one active Nx Conformance rule in nx.json.'
    );
  }
  const output = conformance.outputPath ?? 'dist/conformance-result.json';
  if (!output || isAbsolute(output)) {
    throw new Error(
      'Native checks require a workspace-relative conformance.outputPath.'
    );
  }
  const file = resolve(root, output);
  const path = relative(root, file);
  if (
    !path ||
    path === '..' ||
    path.startsWith('..' + sep) ||
    isAbsolute(path)
  ) {
    throw new Error('Conformance output must be inside the workspace.');
  }

  const local = createRequire(join(root, 'package.json'));
  const manifest = local.resolve('nx/package.json');
  const { bin, version } = local(manifest);
  if (
    !/^24\.[1-9]\d*\.\d+$/.test(version) ||
    local('@nx/conformance/package.json').version !== version ||
    (conformance.rules.some(
      ({ rule }) => rule === '@nx/owners/ensure-owners'
    ) &&
      local('@nx/owners/package.json').version !== version)
  ) {
    throw new Error('Native checks require matching Nx packages >=24.1.0 <25.');
  }
  const head = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const before = fileStamp(file);
  const result = spawnSync(
    process.execPath,
    [resolve(dirname(manifest), bin.nx), 'conformance:check'],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 120_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );
  if (result.error) throw result.error;
  const after = fileStamp(file);
  if (
    !after ||
    after === before ||
    (result.status !== 0 && result.status !== 1)
  ) {
    throw new Error(
      `Nx Conformance did not produce fresh results at ${path}. ${
        result.stderr || result.stdout
      }`
    );
  }

  const snapshot = readConformanceSnapshot({ conformanceJson: file });
  const native = snapshot.native;
  if (!native || native.rules.length !== conformance.rules.length) {
    throw new Error('Incomplete Nx Conformance coverage.');
  }
  for (const [index, rule] of native.rules.entries()) {
    const config = conformance.rules[index];
    if (
      rule.ruleId !== config.rule ||
      rule.status !== (config.status ?? 'enforced')
    ) {
      throw new Error(`Unexpected Nx Conformance result for ${config.rule}.`);
    }
    rule.projects = config.projects?.map((p) =>
      typeof p === 'string' ? p : p.matcher
    ) ?? ['*'];
  }
  native.nxVersion = version;
  if (head.status === 0) native.workspaceRevision = head.stdout.trim();
  const failed = native.rules.some(
    (rule) => rule.status === 'enforced' && rule.reported > 0
  );
  if (result.status !== Number(failed)) {
    throw new Error(
      'Nx Conformance exit status disagrees with the rule results.'
    );
  }
  native.status = failed
    ? 'failed'
    : snapshot.findings.length
    ? 'advisory'
    : 'passed';
  return snapshot;
}
