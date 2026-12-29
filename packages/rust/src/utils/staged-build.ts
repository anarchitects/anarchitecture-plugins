import { constants, copyFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { compilerArtifacts, type Artifact } from './artifacts';
import type { CachePlan } from './local-policy';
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

export function stagedCache(root: string, plan: CachedBuild) {
  const cwd = dirname(join(root, plan.workspaceManifest));
  return localArtifacts(
    root,
    plan.outputPath,
    '-compiled',
    'stageBuilds',
    plan.artifacts.map((a) => a.file),
    () => bindingInputs(root, plan, localEnvironment(cwd, 'staged')),
    new Set(
      plan.artifacts
        .filter((a) => a.kind === 'bin' || a.kind === 'example')
        .map((a) => a.file)
    )
  );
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
      if (cache)
        writeFileSync(
          join(reservation.pending, receipt),
          cache.signature(reservation.pending),
          { flag: 'wx' }
        );
      reservation.commit();
    },
  };
}
