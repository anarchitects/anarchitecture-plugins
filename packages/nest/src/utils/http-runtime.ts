// SPDX-License-Identifier: MIT
import { intersects, minVersion, satisfies, subset, validRange } from 'semver';
import { httpPlatforms, type HttpPlatform } from './http-platform';
import type { ResolveInstalledNestPackage } from './installed-nest-package';

export interface PackageManifest {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

export const supportedHost = '>=12.0.0 <13';
const supportedPeers = '>=11.0.0 <13';
const adapters = Object.values(httpPlatforms);
export const sections = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

export function declarationBound(
  name: string,
  section: (typeof sections)[number]
): string {
  if (name === httpPlatforms.node.packageName)
    return httpPlatforms.node.runtime;
  return section === 'peerDependencies' && name !== '@nestjs/cli'
    ? supportedPeers
    : supportedHost;
}

export function supportsDeclaration(range: string, bound: string): boolean {
  return (
    typeof range === 'string' &&
    range.length <= 1024 &&
    !!validRange(range) &&
    !!minVersion(range) &&
    subset(range, bound) &&
    intersects(range, supportedHost) &&
    !/\d+\.\d+\.\d+-[\da-z]/i.test(range)
  );
}

export function declaresHttpAdapter(manifest: PackageManifest): boolean {
  return adapters.some(({ packageName }) =>
    sections.some((section) => manifest[section]?.[packageName] !== undefined)
  );
}

const framework = ['@nestjs/core', '@nestjs/common', '@nestjs/testing'];
const runtimePackages = [...framework, ...adapters.map((a) => a.packageName)];

/** Resolve only from this owner. An absent, undeclared selected adapter is
 * the one dependency a member can add. All existing declarations survive. */
export function resolveHttpRuntime(
  path: string,
  manifest: PackageManifest,
  resolve: ResolveInstalledNestPackage,
  platform?: HttpPlatform
): string {
  const selected = platform && httpPlatforms[platform];
  const core = resolve(path, '@nestjs/core');
  const required = selected?.runtime ?? supportedHost;
  if (!core || !satisfies(core.version, required))
    throw new Error(
      `@nestjs/core resolves ${
        core?.version ?? 'no installed package'
      } instead of ${required}`
    );
  const version = core.version;

  for (const name of [...runtimePackages, '@nestjs/cli']) {
    const cli = name === '@nestjs/cli';
    const adapter = adapters.find((a) => a.packageName === name);
    const declarations = sections.flatMap((section) => {
      const range = manifest[section]?.[name];
      return range === undefined ? [] : [{ section, range }];
    });
    if (!declarations.length && !cli) {
      if (adapter || (name === '@nestjs/testing' && !selected)) continue;
      throw new Error(`${name} has no owner declaration`);
    }
    if (
      selected &&
      declarations.length &&
      (name === selected.packageName || name === '@nestjs/platform-node') &&
      !manifest.dependencies?.[name]
    )
      throw new Error(`${name} must be declared in owner dependencies`);
    const installed = name === '@nestjs/core' ? core : resolve(path, name);
    if (
      !installed ||
      !satisfies(installed.version, adapter?.runtime ?? supportedHost) ||
      (!cli && installed.version !== version)
    )
      throw new Error(
        `${name} resolves ${
          installed?.version ?? 'no installed package'
        } instead of ${cli ? supportedHost : version}${
          adapter ? ' (requires ' + adapter.runtime + ')' : ''
        }`
      );
    for (const { section, range } of declarations) {
      if (
        !supportsDeclaration(range, declarationBound(name, section)) ||
        !satisfies(installed.version, range)
      )
        throw new Error(
          `${name} has incompatible declaration ${String(
            range
          )} in ${section} for installed ${installed.version}`
        );
    }
    // CLI build-tool peers have their own builder-specific checks.
    if (cli) continue;
    for (const [peer, range] of Object.entries(
      installed.peerDependencies ?? {}
    )) {
      if (
        !/^(?:@[a-z\d_-][\w.-]*\/)?[a-z\d_-][\w.-]*$/i.test(peer) ||
        typeof range !== 'string' ||
        range.length > 1024 ||
        !validRange(range)
      )
        throw new Error(
          `${name} has invalid peer requirement ${peer}@${String(range)}`
        );
      const dependency = resolve(path, peer);
      if (!dependency && installed.peerDependenciesMeta?.[peer]?.optional)
        continue;
      if (
        !dependency ||
        !satisfies(dependency.version, range) ||
        (runtimePackages.includes(peer) && dependency.version !== version)
      )
        throw new Error(
          `${name} requires ${peer}@${range}, but this owner resolves ${
            dependency?.version ?? 'nothing'
          } (runtime ${version})`
        );
    }
  }
  return version;
}
