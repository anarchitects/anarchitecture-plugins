// SPDX-License-Identifier: MIT
import { readJson, writeJson } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { validateHttpMemberOwner } from './http-member-dependencies';
import type { ResolveInstalledNestPackage } from './installed-nest-package';

const host = () => {
  const tree = createTreeWithEmptyWorkspace();
  writeJson(tree, 'services/api/package.json', {
    dependencies: {
      '@nestjs/common': '^12.0.1',
      '@nestjs/core': '12.3.0',
      '@nestjs/platform-express': '12.3.0',
    },
    devDependencies: { '@nestjs/testing': '12.3.0' },
  });
  return tree;
};
const installed: ResolveInstalledNestPackage = (path, name) =>
  name === '@nestjs/platform-node'
    ? undefined
    : {
        version: name === '@nestjs/cli' ? '12.0.0' : '12.3.0',
        path: `${path}/node_modules/${name}/package.json`,
      };

it('checks the selected owner, permits adding a missing adapter and preserves declarations', () => {
  const tree = host();
  const before = tree.listChanges();
  const resolver = jest.fn(installed);
  validateHttpMemberOwner(tree, 'services/api', resolver);
  expect(
    resolver.mock.calls.every(([path]) => path === 'services/api/package.json')
  ).toBe(true);
  expect(tree.listChanges()).toEqual(before);
});

it.each(['11.1.0', '12.1.2', '12.3.1', '13.0.0', '12.3.0-beta.1', undefined])(
  'rejects a stale or incompatible selected install %s',
  (version) => {
    const tree = host();
    expect(() =>
      validateHttpMemberOwner(tree, 'services/api', (path, name) =>
        name === '@nestjs/core'
          ? version
            ? { version, path }
            : undefined
          : installed(path, name)
      )
    ).toThrow('services/api/package.json');
  }
);

it.each([
  '^11 || ^12',
  '12.1.2',
  '^13',
  'workspace:*',
  'next',
  '^12.3.0-beta.1',
])('rejects incompatible host declarations %s', (range) => {
  const tree = host();
  const manifest = readJson(tree, 'services/api/package.json');
  manifest.dependencies['@nestjs/common'] = range;
  writeJson(tree, 'services/api/package.json', manifest);
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', installed)
  ).toThrow('incompatible declaration');
});

it('does not hide a conflicting section or silently move a dev-only adapter', () => {
  const tree = host();
  const manifest = readJson(tree, 'services/api/package.json');
  manifest.peerDependencies = { '@nestjs/core': '^11' };
  writeJson(tree, 'services/api/package.json', manifest);
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', installed)
  ).toThrow('incompatible declaration');
  delete manifest.peerDependencies;
  manifest.devDependencies['@nestjs/platform-node'] = '12.3.0';
  writeJson(tree, 'services/api/package.json', manifest);
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', installed)
  ).toThrow('owner dependencies');
});

it('rejects malformed nearer evidence and incompatible installed peer requirements', () => {
  const tree = host();
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', () => {
      throw new Error('broken nearer install');
    })
  ).toThrow('broken nearer install');
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', (path, name) => {
      const value = installed(path, name);
      return value && name === '@nestjs/core'
        ? { ...value, peerDependencies: { '@nestjs/common': '^13' } }
        : value;
    })
  ).toThrow('requires @nestjs/common@^13');
});

it('preserves verified bounded library peers while requiring a current installed host', () => {
  const tree = host();
  const manifest = readJson(tree, 'services/api/package.json');
  manifest.peerDependencies = {
    '@nestjs/common': '^11 || ^12',
    '@nestjs/core': '>=11 <13',
  };
  writeJson(tree, 'services/api/package.json', manifest);
  const before = tree.listChanges();
  expect(() =>
    validateHttpMemberOwner(tree, 'services/api', installed)
  ).not.toThrow();
  expect(tree.listChanges()).toEqual(before);
});

it.each(['11.1.0', '13.0.0', '12.0.0-beta.1'])(
  'rejects an unsupported installed CLI %s',
  (version) => {
    expect(() =>
      validateHttpMemberOwner(host(), 'services/api', (path, name) =>
        name === '@nestjs/cli' ? { version, path } : installed(path, name)
      )
    ).toThrow('@nestjs/cli');
  }
);

describe.each(['express', 'fastify'] as const)(
  'explicit %s members',
  (platform) => {
    it('preserves existing ranges and bounded library peers', () => {
      const tree = host();
      const manifest = readJson(tree, 'services/api/package.json');
      manifest.dependencies['@nestjs/platform-' + platform] = '^12.0.1';
      manifest.peerDependencies = { '@nestjs/core': '^11 || ^12' };
      writeJson(tree, 'services/api/package.json', manifest);
      const before = tree.listChanges();
      validateHttpMemberOwner(tree, 'services/api', installed, platform);
      expect(tree.listChanges()).toEqual(before);
    });
    it('permits an absent selected adapter but rejects dev-only declarations', () => {
      const tree = host();
      const manifest = readJson(tree, 'services/api/package.json');
      delete manifest.dependencies['@nestjs/platform-' + platform];
      writeJson(tree, 'services/api/package.json', manifest);
      const resolver: ResolveInstalledNestPackage = (path, name) =>
        name === '@nestjs/platform-' + platform
          ? undefined
          : installed(path, name);
      expect(() =>
        validateHttpMemberOwner(tree, 'services/api', resolver, platform)
      ).not.toThrow();
      manifest.devDependencies['@nestjs/platform-' + platform] = '12.3.0';
      writeJson(tree, 'services/api/package.json', manifest);
      expect(() =>
        validateHttpMemberOwner(tree, 'services/api', installed, platform)
      ).toThrow('owner dependencies');
    });
    it.each(['node', 'express', 'fastify'])(
      'rejects a stale retained %s adapter before mutation',
      (adapter) => {
        const tree = host();
        const manifest = readJson(tree, 'services/api/package.json');
        const name = '@nestjs/platform-' + adapter;
        manifest.dependencies[name] = '12.3.0';
        writeJson(tree, 'services/api/package.json', manifest);
        const before = tree.listChanges();
        expect(() =>
          validateHttpMemberOwner(
            tree,
            'services/api',
            (path, dependency) =>
              dependency === name
                ? { version: '12.1.2', path }
                : installed(path, dependency),
            platform
          )
        ).toThrow(name);
        expect(tree.listChanges()).toEqual(before);
      }
    );
  }
);

it.each(['12.3.0', '12.5.0', '12.7.3', '12.99.1'] as const)(
  'selects the installed %s owner baseline without upgrading declarations',
  (version) => {
    const tree = host();
    const manifest = readJson(tree, 'services/api/package.json');
    manifest.dependencies['@nestjs/core'] = version;
    manifest.dependencies['@nestjs/platform-express'] = version;
    manifest.devDependencies['@nestjs/testing'] = version;
    writeJson(tree, 'services/api/package.json', manifest);
    const before = tree.listChanges();
    expect(
      validateHttpMemberOwner(
        tree,
        'services/api',
        (path, name) => ({
          path,
          version: name === '@nestjs/cli' ? '12.0.13' : version,
        }),
        'fastify'
      )
    ).toBe(version);
    expect(tree.listChanges()).toEqual(before);
    expect(() =>
      validateHttpMemberOwner(
        tree,
        'services/api',
        (path, name) => ({
          path,
          version:
            name === '@nestjs/cli'
              ? '12.0.13'
              : name === '@nestjs/core'
              ? version
              : version === '12.3.0'
              ? '12.5.0'
              : '12.3.0',
        }),
        'fastify'
      )
    ).toThrow('instead of');
  }
);

it.each(['express', 'fastify', 'node'] as const)(
  'uses the %s capability floor, independent of CLI versions',
  (platform) => {
    const tree = host();
    const path = 'services/api/package.json';
    writeJson(tree, path, {
      dependencies: { '@nestjs/core': '^12', '@nestjs/common': '^12' },
      devDependencies: { '@nestjs/testing': '^12', '@nestjs/cli': '^12' },
    });
    const before = tree.listChanges();
    const select = (version: string) =>
      validateHttpMemberOwner(
        tree,
        'services/api',
        (path, name) => ({
          path,
          version: name === '@nestjs/cli' ? '12.0.0' : version,
        }),
        platform
      );
    expect(() => select('12.0.0')).toThrow('@nestjs/core');
    if (platform === 'node') expect(() => select('12.2.9')).toThrow('>=12.3.0');
    else expect(select('12.0.1')).toBe('12.0.1');
    expect(select('12.7.3')).toBe('12.7.3');
    expect(tree.listChanges()).toEqual(before);
  }
);
