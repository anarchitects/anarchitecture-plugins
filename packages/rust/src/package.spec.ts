import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { satisfies } from 'semver';

const manifest = JSON.parse(
  readFileSync(join(__dirname, '../package.json'), 'utf8')
);

describe('consumer compatibility', () => {
  it.each(['nx', '@nx/devkit'])('uses the host copy of %s', (name) => {
    expect(manifest.dependencies).not.toHaveProperty(name);
    const range = manifest.peerDependencies[name];
    expect(range).toBe(manifest.peerDependencies.nx);
    for (const version of ['24.1.0', '24.1.1', '24.1.2', '24.2.0']) {
      expect(satisfies(version, range)).toBe(true);
    }
    for (const version of ['24.0.7', '24.2.0-beta.1', '25.0.0']) {
      expect(satisfies(version, range)).toBe(false);
    }
  });

  it('keeps the fixture package manager out of the consumer contract', () => {
    expect(manifest.packageManager).toBeUndefined();
    expect(manifest.engines?.yarn).toBeUndefined();
    expect(manifest.peerDependencies.yarn).toBeUndefined();
  });
});
