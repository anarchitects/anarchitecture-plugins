import { ConformanceAdapter } from './conformance-adapter.js';

const adapter = new ConformanceAdapter();
const read = (...ruleResults: unknown[]) =>
  adapter.readSnapshotFromParsedInput({ ruleResults });
const violation = {
  sourceProject: 'web',
  message: 'Dependency forbidden',
  file: 'apps/web/main.ts',
};
function rule(
  violations: unknown[],
  resolvedStatus = 'enforced',
  severity: string | null = 'medium'
) {
  return {
    ruleSpecifier: '@nx/conformance/enforce-project-boundaries',
    resolvedStatus,
    severity,
    details: { violations },
    runnerData: {
      countOfOriginalViolations: violations.length + 1,
      countOfViolationsFilteredByProjects: 1,
      countOfViolationsFixedByGenerator: 0,
    },
  };
}

describe('Nx native results', () => {
  it('distinguishes coverage from freshness and deduplicates across policies and platforms', () => {
    const enforced = rule([violation]);
    const advisory = rule(
      [{ ...violation, file: 'apps\\web\\main.ts' }],
      'evaluated',
      'low'
    );
    const snapshot = read(advisory, enforced);
    expect(snapshot.native).toMatchObject({
      revision: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
      status: 'unverified',
      rules: [
        { status: 'evaluated', filtered: 1, reported: 1 },
        { status: 'enforced', filtered: 1, reported: 1 },
      ],
    });
    expect(snapshot.findings).toEqual([
      expect.objectContaining({
        nodeId: 'web',
        category: 'boundary',
        severity: 'warning',
        metadata: expect.objectContaining({
          resolvedStatus: 'enforced',
          file: violation.file,
        }),
      }),
    ]);
    expect(read(enforced, advisory).findings).toEqual(snapshot.findings);
    expect(read(advisory).findings[0].id).toBe(snapshot.findings[0].id);
  });
  it('keeps distinct workspace and file violations stable when order changes', () => {
    const items = [
      violation,
      { ...violation, file: 'apps/web/test.ts' },
      { workspaceViolation: true, message: violation.message },
    ];
    const findings = read(rule(items, 'evaluated', 'high')).findings;
    expect(findings).toHaveLength(3);
    expect(findings.every((f) => f.severity === 'error')).toBe(true);
    expect(read(rule(items.reverse(), 'evaluated', 'high')).findings).toEqual(
      findings
    );
  });
  it('distinguishes disabled rules from clean checks', () => {
    const disabled = rule([], 'disabled', null);
    disabled.runnerData.countOfOriginalViolations = 0;
    disabled.runnerData.countOfViolationsFilteredByProjects = 0;
    expect(read(disabled).native?.rules[0].status).toBe('disabled');
  });
  it.each([
    null,
    {},
    rule([{}]),
    rule([violation], 'disabled', null),
    rule([], 'unknown'),
    rule([], 'enforced', 'other'),
    { ...rule([violation]), details: { violations: [] } },
  ])('rejects invalid or incomplete results %#', (item) => {
    expect(() => read(item)).toThrow('ruleResults');
  });
});
