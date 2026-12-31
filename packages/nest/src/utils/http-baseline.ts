// SPDX-License-Identifier: MIT
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { satisfies } from 'semver';
import { httpPlatforms, type HttpPlatform } from './http-platform';

// The native template supplies ranges. Read the packed plugin's own managed
// versions, never a possibly hoisted framework installation or registry tag.
const manifest = JSON.parse(
  readFileSync(join(__dirname, '../../package.json'), 'utf8')
);
export const httpSchematicVersion: string =
  manifest.dependencies['@nestjs/schematics'];

export function freshHttpRuntime(platform: HttpPlatform): string {
  const version = manifest.devDependencies?.['@nestjs/common'];
  if (!satisfies(version, httpPlatforms[platform].runtime))
    throw new Error(
      `Invalid @anarchitects/nest scaffold baseline for ${platform}. Reinstall the plugin.`
    );
  return version;
}
