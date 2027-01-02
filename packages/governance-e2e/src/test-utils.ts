import { sync } from 'cross-spawn';
import {
  closeSync,
  openSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { dirname, join } from 'path';

export const defaultProfileName = 'frontend-layered';

export function createInitializedGovernanceWorkspace(
  projectName: string
): string {
  const projectDirectory = createTestProject(projectName);
  const workspaceRoot = join(__dirname, '../../..');
  const governancePackagePath = join(workspaceRoot, 'packages/governance');

  try {
    // Install only the host. Resolve its transitive adapter from this build
    // so the published adapter cannot silently supply an earlier Core.
    const manifestPath = join(projectDirectory, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const adapter = join(workspaceRoot, 'packages/governance-adapter-nx');
    manifest.resolutions = {
      ...manifest.resolutions,
      '@anarchitects/governance-adapter-nx':
        'file:' + adapter.replaceAll('\\', '/'),
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    runYarn(projectDirectory, [
      'add',
      '-D',
      '@nx/devkit@' + manifest.devDependencies.nx,
      '@anarchitects/nx-governance@file:' +
        governancePackagePath.replaceAll('\\', '/'),
    ]);
    runYarn(projectDirectory, [
      'nx',
      'g',
      '@anarchitects/nx-governance:init',
      '--no-interactive',
      '--targetPreset=full',
      '--profile=' + defaultProfileName,
    ]);
    return projectDirectory;
  } catch (error) {
    cleanupTestProject(projectDirectory);
    throw error;
  }
}

export function runYarn(
  cwd: string,
  args: string[],
  outputPath?: string
): void {
  // Stream to a real file descriptor. Large Nx reports can exceed a pipe buffer.
  const fd = outputPath ? openSync(outputPath, 'w') : undefined;
  try {
    // Nx's compact renderer hides successful output when stdout is a file.
    const result = sync(
      'yarn',
      outputPath ? [...args, '--output-style=static'] : args,
      {
        cwd,
        stdio: ['inherit', fd ?? 'inherit', 'inherit'],
        env: {
          ...createChildWorkspaceEnv(),
          ...(outputPath && {
            NX_NATIVE_COMMAND_RUNNER: 'false',
            NX_STREAM_OUTPUT: 'false',
          }),
        },
      }
    );
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        'yarn ' + args[0] + ' failed with ' + (result.signal ?? result.status)
      );
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function cleanupTestProject(projectDirectory: string | undefined): void {
  if (!projectDirectory) {
    return;
  }

  rmSync(projectDirectory, {
    recursive: true,
    force: true,
    maxRetries: 5,
  });
}

export function expectProfileExists(projectDirectory: string): void {
  const profilePath = join(
    projectDirectory,
    `tools/governance/profiles/${defaultProfileName}.json`
  );
  expect(existsSync(profilePath)).toBe(true);
}

export function runGovernanceCommand(
  projectDirectory: string,
  command: string,
  outputPath: string,
  args: readonly string[] = []
) {
  runYarn(
    projectDirectory,
    [
      'nx',
      command,
      '--profile=' + defaultProfileName,
      '--output=json',
      '--skip-nx-cache',
      ...args,
    ],
    outputPath
  );
  return readJsonFromCommandOutput(outputPath);
}

export function expectAiPayloadArtifacts(
  projectDirectory: string,
  useCase: string
): void {
  const payloadPath = join(
    projectDirectory,
    `.governance-metrics/ai/${useCase}.payload.json`
  );
  const promptPath = join(
    projectDirectory,
    `.governance-metrics/ai/${useCase}.prompt.md`
  );

  expect(existsSync(payloadPath)).toBe(true);
  expect(existsSync(promptPath)).toBe(true);

  const prompt = readFileSync(promptPath, 'utf-8');
  expect(prompt).toContain('## Grounding Constraints');

  const payload = JSON.parse(readFileSync(payloadPath, 'utf-8')) as {
    payloadScope?: Record<string, unknown>;
    request?: {
      inputs?: {
        metadata?: {
          payloadScope?: Record<string, unknown>;
        };
      };
    };
  };

  const scopeMetadata =
    payload.payloadScope ?? payload.request?.inputs?.metadata?.payloadScope;
  expect(scopeMetadata).toBeDefined();
}

function readJsonFromCommandOutput(filePath: string): {
  request?: { kind?: string };
  analysis?: {
    kind?: string;
    summary?: string;
    findings?: unknown[];
    recommendations?: unknown[];
  };
} {
  const raw = readFileSync(filePath, 'utf-8');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end < start)
    throw new Error('Missing Governance JSON report in ' + filePath);
  return JSON.parse(raw.slice(start, end + 1));
}

function createTestProject(projectName: string): string {
  const workspaceRoot = join(__dirname, '../../..');
  const projectDirectory = join(
    workspaceRoot,
    'tmp',
    'governance tests',
    projectName
  );
  cleanupTestProject(projectDirectory);
  mkdirSync(dirname(projectDirectory), { recursive: true });
  try {
    runYarn(dirname(projectDirectory), [
      'dlx',
      'create-nx-workspace@latest',
      projectName,
      '--preset',
      'apps',
      '--nxCloud=skip',
      '--no-interactive',
    ]);
    return projectDirectory;
  } catch (error) {
    cleanupTestProject(projectDirectory);
    throw error;
  }
}

function createChildWorkspaceEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NX_DAEMON: 'false',
    // Temp e2e workspaces need to generate their own lockfile during setup.
    YARN_ENABLE_IMMUTABLE_INSTALLS: 'false',
  };
}
