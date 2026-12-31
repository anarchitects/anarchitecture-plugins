// SPDX-License-Identifier: MIT
import { readJson, type Tree } from '@nx/devkit';
import { posix } from 'node:path';
import {
  installedNestPackageResolver,
  type ResolveInstalledNestPackage,
} from './installed-nest-package';
import { httpPlatforms, type HttpPlatform } from './http-platform';
import { resolveHttpRuntime } from './http-runtime';
import type { PackageManifest } from './validate-dependencies';

export function validateHttpMemberOwner(
  tree: Tree,
  ownerRoot: string,
  resolveInstalled: ResolveInstalledNestPackage = installedNestPackageResolver(
    tree.root
  ),
  platform: HttpPlatform = 'node'
): string {
  const path = posix.join(ownerRoot, 'package.json');
  const manifest = readJson<PackageManifest>(tree, path);
  const { label, runtime } = httpPlatforms[platform];
  try {
    return resolveHttpRuntime(path, manifest, resolveInstalled, platform);
  } catch (error) {
    throw new Error(
      `${path}: cannot generate ${
        platform === 'express' ? 'an' : 'a'
      } ${label} sub-app: ${String(
        error
      )}. Install matching common/core/testing/adapters (${runtime}) and a stable v12 CLI in this owner. skipInstall does not bypass compatibility checks.`
    );
  }
}
