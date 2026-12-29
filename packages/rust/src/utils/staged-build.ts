import { constants, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { compilerArtifacts, type Artifact } from './artifacts';
import { registryEnvironment } from './registry';
import type { CachePlan, CompilePlan } from './local-policy';
import type { CargoMember } from './cargo';
import { validateBuildOptions } from './command';
import { artifactName, rustHost, type Host } from './host';
import { localArtifacts } from './local-artifacts';
import { bindingInputs, localEnvironment } from './native-inputs';
import { receipt, packageIdentity, validateOutputPath } from './native';
import { reserveOutput, sourceFile } from './native-stage';
import { nxRelative, type StagedBuild } from './options';

interface Mapping {
  host: Host;
  artifacts: Artifact[];
  outputPath: string;
  options: ReturnType<typeof validateBuildOptions>;
  packageId: string;
}

export interface CachedBuild extends Mapping, CachePlan {
  sharedInputs: string[];
  reviewedRegistry?: string;
}

export type StagePlan = Mapping | CachedBuild;

function stagedName(host: Host, name: string, kind: Artifact['kind']) {
  if (typeof name !== 'string' || !/^[\w-]+$/.test(name))
    throw new Error('Invalid stageBuilds target name.');
  switch (kind) {
    case 'rlib':
    case 'lib':
      return artifactName(host, name, 'lib');
    case 'example':
    case 'bin':
      return artifactName(host, name, 'bin');
    case 'cdylib':
      return artifactName(host, name, kind);
    default:
      throw new Error('Invalid stageBuilds artifact kind.');
  }
}

export function stagedBuild(
  pkg: CargoMember,
  project: string,
  cwd: string,
  config: StagedBuild
): Mapping {
  const { outputPath } = config;
  validateOutputPath(project, outputPath, 'stageBuilds.outputPath');
  const options = validateBuildOptions(config);
  const host = rustHost(cwd, options.target);
  const targets = Array.isArray(pkg.targets) ? pkg.targets : [];
  const files = new Set<string>();
  const artifacts = config.artifacts.map(({ name, kind }): Artifact => {
    if (config.localCache && kind === 'cdylib')
      throw new Error(
        'stageBuilds.localCache supports rlib, bin and example. Remove localCache for dynamic libraries.'
      );
    // Default libraries are reported as "lib". Cargo examples use the bin
    // crate type but are selected by --example and live under examples/.
    const matches = targets.filter(
      (t) =>
        t.name === name &&
        Array.isArray(t.kind) &&
        Array.isArray(t.crate_types) &&
        ((t.kind.includes(kind) &&
          t.crate_types.includes(kind === 'example' ? 'bin' : kind)) ||
          (kind === 'rlib' &&
            t.kind.includes('lib') &&
            t.crate_types.includes('lib')))
    );
    if (matches.length !== 1)
      throw new Error(
        `${pkg.manifest_path}: stageBuilds expected one Cargo ${kind} target named ${name}. Check cargo metadata.`
      );
    const file = stagedName(host, name, kind);
    if (files.has(file.toLowerCase()))
      throw new Error(
        `${pkg.manifest_path}: multiple stageBuilds artifacts claim ${file}.`
      );
    files.add(file.toLowerCase());
    return {
      name,
      file,
      kind:
        kind === 'rlib' && matches[0].crate_types.includes('lib')
          ? 'lib'
          : kind,
    };
  });
  return {
    host,
    outputPath,
    options,
    artifacts,
    packageId: packageIdentity(pkg.id),
  };
}

export function stagedCache(root: string, plan: CompilePlan) {
  const cwd = dirname(join(root, plan.workspaceManifest));
  const addon = 'addon' in plan;
  function key() {
    const env = localEnvironment(cwd, 'staged');
    if (!plan.reviewedRegistry) return bindingInputs(root, plan, env);
    const scratch = mkdtempSync(join(tmpdir(), 'nx-rust-inputs-'));
    try {
      return bindingInputs(root, plan, env, registryEnvironment(env, scratch));
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  return localArtifacts(
    root,
    plan.outputPath,
    '-compiled',
    addon ? 'nodeApi.native' : 'stageBuilds',
    addon
      ? [plan.addon, ...plan.declarations.map((file) => basename(file))]
      : plan.artifacts.map((a) => a.file),
    key,
    addon
      ? undefined
      : new Set(
          plan.artifacts
            .filter((a) => a.kind === 'bin' || a.kind === 'example')
            .map((a) => a.file)
        )
  );
}

// A helper can be invoked directly. Check the actual isolated compilation
// environment before allowing Cargo to execute any reviewed dependency code.
export function compileEnvironment(
  root: string,
  cwd: string,
  plan: CompilePlan,
  scratch: string
) {
  const env = localEnvironment(cwd, 'staged');
  if (!plan.reviewedRegistry) return env;
  const isolated = registryEnvironment(env, scratch);
  stagedCache(root, plan).verifyKey(bindingInputs(root, plan, env, isolated));
  return isolated;
}

export function stageArtifacts(
  root: string,
  member: string,
  plan: StagePlan,
  release: boolean
) {
  const { host, outputPath, artifacts, packageId } = plan;
  validateOutputPath(
    nxRelative(root, dirname(member)) || '.',
    outputPath,
    'stageBuilds.outputPath'
  );
  const records = compilerArtifacts(member, packageId, host, artifacts, true);
  const names = artifacts.map(({ name, kind, file }) => {
    if (file !== stagedName(host, name, kind))
      throw new Error('Invalid stageBuilds filename. Refresh the Nx graph.');
    return file;
  });
  if (
    !names.length ||
    new Set(names.map((file) => file.toLowerCase())).size !== names.length
  )
    throw new Error('Expected distinct stageBuilds artifacts.');
  const cache = 'sharedInputs' in plan ? stagedCache(root, plan) : undefined;
  const reservation = reserveOutput(
    root,
    join(root, outputPath + (cache ? '-compiled' : '')),
    cache ? [...names, receipt] : names
  );
  return {
    cleanup: reservation.cleanup,
    message: records.message,
    publish(scratch: string) {
      reservation.checkReservation();
      for (const file of names) {
        const path = records.selected(scratch, release, file);
        copyFileSync(
          sourceFile(scratch, path, 'Cargo artifact'),
          join(reservation.pending, file),
          constants.COPYFILE_EXCL
        );
      }
      cache?.seal(
        reservation.pending,
        'reviewedRegistry' in plan ? scratch : undefined
      );
      reservation.commit();
    },
  };
}
