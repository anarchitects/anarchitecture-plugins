import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

// Runs last in the disposable packed consumer, never in the plugin checkout.
const require = createRequire(import.meta.url);
const cli = resolve(
  dirname(require.resolve('nx/package.json')),
  require('nx/package.json').bin.nx
);
const report = 'dist/conformance-result.json';
const owners = '.github/CODEOWNERS';
const boundary = '@nx/conformance/enforce-project-boundaries';
const ownership = '@nx/owners/ensure-owners';
const write = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
};
function nx(args, status = 0) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    timeout: 60000,
  });
  if (result.error) throw result.error;
  const output = stripVTControlCharacters(result.stdout).replaceAll(
    '\r\n',
    '\n'
  );
  assert.equal(result.status, status, output + result.stderr);
  return output;
}
const pkg = require('./package.json');
pkg.nx.targets.verify = {
  executor: '@anarchitects/nx-governance:repo-health',
  cache: false,
  options: { nativeConformance: true, output: 'json' },
};
write('package.json', pkg);
const profilePath = 'tools/governance/profiles/frontend-layered.json';
const profile = JSON.parse(readFileSync(profilePath, 'utf8'));
write(profilePath, {
  ...profile,
  rules: {
    ...profile.rules,
    'layer-boundary': { enabled: false },
    'ownership-presence': { enabled: false },
  },
});
write('apps/web/project.json', {
  name: 'web',
  tags: ['layer:ui'],
  implicitDependencies: ['rules'],
});
writeFileSync('apps/web/main.ts', 'export const enabled = true;\n');

function configure(broken, status = 'enforced') {
  write('libs/rules/project.json', {
    name: 'rules',
    tags: [broken ? 'layer:core' : 'layer:api'],
  });
  writeFileSync('libs/rules/check.py', 'enabled = True\n');
  write('nx.json', {
    plugins: ['@nx/owners', '@anarchitects/nx-governance/plugin'],
    owners: {
      format: 'github',
      patterns: [
        { projects: broken ? ['*', '!rules'] : ['*'], owners: ['@example/ui'] },
      ],
    },
    sync: { globalGenerators: ['@nx/owners:sync-codeowners-file'] },
    conformance: {
      rules: [
        {
          rule: boundary,
          status,
          options: {
            depConstraints: [
              {
                sourceTag: 'layer:ui',
                onlyDependOnProjectsWithTags: ['layer:api'],
              },
            ],
          },
        },
        { rule: ownership, status },
      ],
    },
  });
  nx(['sync']);
  nx(['sync:check']);
  assert.match(readFileSync(owners, 'utf8'), /@example\/ui/);
}

function check(status) {
  const before = ['nx.json', owners].map((f) => readFileSync(f, 'utf8'));
  const output = nx(
    ['run', 'consumer:verify', '--output-style=static'],
    status === 'failed' ? 1 : 0
  );
  assert.deepEqual(
    ['nx.json', owners].map((f) => readFileSync(f, 'utf8')),
    before
  );
  const start = output.indexOf('{\n');
  const end = output.lastIndexOf('}');
  const {
    nativeConformance: evidence,
    signals,
    violations,
  } = JSON.parse(output.slice(start, end + 1));
  assert.equal(evidence.source, 'nx-conformance');
  assert.equal(evidence.nxVersion, require('nx/package.json').version);
  assert.equal(evidence.status, status);
  assert.equal(
    evidence.revision,
    'sha256:' + createHash('sha256').update(readFileSync(report)).digest('hex')
  );
  assert.deepEqual(
    evidence.rules.map((r) => r.ruleId),
    [boundary, ownership]
  );
  assert(!signals.some((signal) => signal.source === 'conformance'));
  assert(
    !violations.some((v) =>
      ['layer-boundary', 'ownership-presence'].includes(v.ruleId)
    )
  );
  return evidence.findings;
}

configure(false);
nx(['show', 'project', 'web', '--json']);
assert(!existsSync(report));
assert.deepEqual(check('passed'), []);
const imported = nx(
  [
    'run',
    'consumer:repo-health',
    '--conformanceJson=' + report,
    '--output-style=static',
  ],
  1
);
assert.match(imported, /Nx Conformance: unverified/);
configure(true);
const findings = check('failed');
assert.equal(findings.length, 2);
assert(findings.every((f) => f.severity === 'warning'));
assert(findings.some((f) => f.ruleId === boundary && f.nodeId === 'web'));
assert(findings.some((f) => f.ruleId === ownership && f.nodeId === 'rules'));
configure(true, 'evaluated');
assert.deepEqual(
  check('advisory').map((f) => f.id),
  findings.map((f) => f.id)
);
configure(false);
assert.deepEqual(check('passed'), []);
