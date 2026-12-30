import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  cleanupTestProject,
  createInitializedGovernanceWorkspace,
  defaultProfileName,
  expectProfileExists,
  runYarn,
} from './test-utils';

describe('nx-governance repo-health', () => {
  let projectDirectory: string;

  beforeAll(() => {
    projectDirectory = createInitializedGovernanceWorkspace(
      'test-governance-project-repo-health'
    );
  });

  afterAll(() => {
    cleanupTestProject(projectDirectory);
  });

  it('initializes governance and runs repo-health', () => {
    expectProfileExists(projectDirectory);

    const workspaceGraphPath = join(projectDirectory, 'workspace graph.txt');
    runYarn(
      projectDirectory,
      ['nx', 'workspace-graph', '--skip-nx-cache'],
      workspaceGraphPath
    );
    expect(existsSync(workspaceGraphPath)).toBe(true);

    const workspaceGraph = readFileSync(workspaceGraphPath, 'utf-8');
    expect(workspaceGraph).toMatch(/^Nodes:\s+\d+$/m);
    expect(workspaceGraph).toMatch(/^Relations:\s+\d+$/m);
    expect(workspaceGraph).toMatch(/^Dependency Relations:\s+\d+$/m);

    const reportPath = join(projectDirectory, 'governance report.json');
    runYarn(
      projectDirectory,
      [
        'nx',
        'repo-health',
        '--profile=' + defaultProfileName,
        '--output=json',
        '--skip-nx-cache',
      ],
      reportPath
    );
    expect(existsSync(reportPath)).toBe(true);

    const raw = readFileSync(reportPath, 'utf-8');
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    const json = JSON.parse(raw.slice(start, end + 1)) as {
      profile?: string;
      workspace?: unknown;
      measurements?: unknown[];
      health?: unknown;
    };

    expect(json.profile).toBe(defaultProfileName);
    expect(json.workspace).toBeDefined();
    expect(Array.isArray(json.measurements)).toBe(true);
    expect(json.health).toBeDefined();
  });
});
