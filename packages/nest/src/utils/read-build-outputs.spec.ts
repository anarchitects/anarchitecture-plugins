// SPDX-License-Identifier: MIT
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readBuildOutputs } from './read-build-outputs';

describe('effective Nest build outputs', () => {
  let workspace: string;
  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'nest-outputs-'));
    write('apps/api/nest-cli.json', {});
  });
  afterEach(() => rmSync(workspace, { recursive: true, force: true }));
  function write(path: string, value: unknown) {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(
      join(workspace, path),
      typeof value === 'string' ? value : JSON.stringify(value)
    );
  }
  const output = () => readBuildOutputs(workspace, 'apps/api');

  it('retains dist for missing configs or configs without outDir', () => {
    expect(output().outputs).toEqual(['{projectRoot}/dist']);
    write('apps/api/tsconfig.json', {});
    expect(output().outputs).toEqual(['{projectRoot}/dist']);
  });

  describe('standalone Nest bundles', () => {
    beforeEach(() => {
      write('apps/api/tsconfig.build.json', { extends: './tsconfig.json' });
      write('apps/api/tsconfig.json', {
        compilerOptions: { outDir: 'compiled' },
      });
    });

    it.each([
      { builder: 'rspack' },
      { builder: { type: 'rspack' } },
      { builder: 'webpack' },
      { builder: { type: 'webpack' } },
      { webpack: true },
    ])(
      'tracks the default bundle instead of unused outDir for %j',
      (compilerOptions) => {
        write('apps/api/nest-cli.json', { compilerOptions });
        expect(output()).toEqual({
          outputs: ['{projectRoot}/dist'],
          configInputs: [
            '{workspaceRoot}/apps/api/tsconfig.build.json',
            '{workspaceRoot}/apps/api/tsconfig.json',
          ],
          hashAllExternalDependencies: true,
        });
      }
    );

    it.each(['rspack', 'webpack'])(
      'keeps %s asset and bundle outputs distinct',
      (builder) => {
        const assets = [
          'assets/**/*',
          { include: 'public/**/*', outDir: 'other' },
        ];
        write('apps/api/nest-cli.json', {
          compilerOptions: { builder, assets },
        });
        expect(output().outputs).toEqual([
          '{projectRoot}/dist',
          '{projectRoot}/compiled',
        ]);
        for (const outDir of ['dist', 'dist/nested']) {
          write('apps/api/tsconfig.json', { compilerOptions: { outDir } });
          expect(output().outputs).toEqual(['{projectRoot}/dist']);
        }
      }
    );

    it.each([
      ['elsewhere', ['{projectRoot}/dist']],
      ['./compiled', ['{projectRoot}/dist', '{projectRoot}/compiled']],
      ['compiled/files', ['{projectRoot}/dist', '{projectRoot}/compiled']],
    ] as const)(
      'checks whether assets redirected to %s use the TypeScript directory',
      (outDir, expected) => {
        write('apps/api/nest-cli.json', {
          compilerOptions: {
            builder: 'rspack',
            assets: [{ include: 'public/**/*', outDir }],
          },
        });
        expect(output().outputs).toEqual(expected);
      }
    );

    it.each(['webpack', 'rspack'])(
      'does not evaluate or assume outputs for a custom %s config',
      (type) => {
        write('apps/api/nest-cli.json', {
          compilerOptions: {
            builder: { type, options: { configPath: 'custom.js' } },
          },
        });
        expect(output().outputs).toEqual(['{projectRoot}/compiled']);
        write('apps/api/nest-cli.json', { compilerOptions: { builder: type } });
        write(
          'apps/api/' + type + '.config.js',
          'throw new Error("never execute")'
        );
        expect(output().outputs).toEqual(['{projectRoot}/compiled']);
      }
    );

    it('preserves legacy custom Webpack configs and SWC output selection', () => {
      for (const compilerOptions of [
        { webpack: true, webpackConfigPath: 'custom.js' },
        { builder: 'swc' },
      ]) {
        write('apps/api/nest-cli.json', { compilerOptions });
        expect(output().outputs).toEqual(['{projectRoot}/compiled']);
      }
    });

    it('does not claim a shared dist for libraries, owners or named members', () => {
      const compilerOptions = { builder: 'rspack' };
      for (const config of [
        { type: 'library' },
        { monorepo: true },
        { projects: { api: {} } },
      ]) {
        write('apps/api/nest-cli.json', { ...config, compilerOptions });
        expect(output().outputs).toEqual(['{projectRoot}/compiled']);
      }
      write('apps/api/nest-cli.json', { compilerOptions });
      for (const options of [
        { nativeProjectName: 'api' },
        { projectType: 'library' as const },
      ]) {
        expect(
          readBuildOutputs(workspace, 'apps/api', options).outputs
        ).toEqual(['{projectRoot}/compiled']);
      }
    });
  });
  it('selects tsconfig.build.json before tsconfig.json', () => {
    write('apps/api/tsconfig.json', {
      compilerOptions: { outDir: 'fallback' },
    });
    expect(output().outputs).toEqual(['{projectRoot}/fallback']);
    write('apps/api/tsconfig.build.json', {
      compilerOptions: { outDir: 'build' },
    });
    expect(output().outputs).toEqual(['{projectRoot}/build']);
  });
  it.each(['explicit', 'builder'])(
    'reads a nested %s config relative to the Nest directory',
    (kind) => {
      const compilerOptions =
        kind === 'explicit'
          ? { tsConfigPath: 'configs/custom.json' }
          : {
              builder: {
                type: 'tsc',
                options: { configPath: 'configs/custom.json' },
              },
            };
      write('apps/api/nest-cli.json', { compilerOptions });
      write('apps/api/configs/custom.json', {
        compilerOptions: { outDir: '../custom-dist' },
      });
      write('apps/api/tsconfig.build.json', {
        compilerOptions: { outDir: 'ignored' },
      });
      expect(output()).toEqual({
        hashDependencyDeclarations: true,
        outputs: ['{projectRoot}/custom-dist'],
        configInputs: ['{workspaceRoot}/apps/api/configs/custom.json'],
      });
    }
  );
  it('does not silently select a different tsconfig when the explicit one is absent', () => {
    write('apps/api/nest-cli.json', {
      compilerOptions: { tsConfigPath: 'missing.json' },
    });
    write('apps/api/tsconfig.build.json', {
      compilerOptions: { outDir: 'wrong' },
    });
    expect(output().outputs).toEqual(['{projectRoot}/dist']);
  });
  it('resolves a multi-level extends chain from each declaring directory', () => {
    write('config/base.json', { compilerOptions: { outDir: '../dist/api' } });
    write('config/intermediate.json', { extends: './base.json' });
    write('apps/api/tsconfig.build.json', {
      extends: '../../config/intermediate.json',
    });
    expect(output()).toEqual({
      hashDependencyDeclarations: true,
      outputs: ['{workspaceRoot}/dist/api'],
      configInputs: [
        '{workspaceRoot}/apps/api/tsconfig.build.json',
        '{workspaceRoot}/config/base.json',
        '{workspaceRoot}/config/intermediate.json',
      ],
    });
    write('config/base.json', {
      compilerOptions: { outDir: '../changed-output' },
    });
    expect(output().outputs).toEqual(['{workspaceRoot}/changed-output']);
    write('apps/api/tsconfig.build.json', {
      extends: '../../config/intermediate.json',
      compilerOptions: { outDir: './override' },
    });
    expect(output().outputs).toEqual(['{projectRoot}/override']);
  });
  it('supports package-based and multiple extends using TypeScript resolution', () => {
    write('node_modules/example-config/package.json', {
      name: 'example-config',
      tsconfig: 'base.json',
    });
    write('node_modules/example-config/base.json', {
      compilerOptions: { strict: true, outDir: '../../package-output' },
    });
    write('apps/api/tsconfig.json', { extends: 'example-config' });
    expect(output().outputs).toEqual(['{workspaceRoot}/package-output']);
    expect(output().hashAllExternalDependencies).toBe(true);
    write('config/last.json', {
      compilerOptions: { outDir: '../last-output' },
    });
    write('apps/api/tsconfig.json', {
      extends: ['example-config', '../../config/last.json'],
    });
    expect(output().outputs).toEqual(['{workspaceRoot}/last-output']);
  });
  describe('tsc incremental metadata', () => {
    const dist = '{projectRoot}/dist';
    function config(options: Record<string, unknown> = {}) {
      write('apps/api/tsconfig.build.json', {
        compilerOptions: {
          incremental: true,
          rootDir: 'src',
          outDir: 'dist',
          ...options,
        },
      });
    }
    it('resolves the generated sibling path from the build config through a workspace alias', () => {
      config();
      const alias = workspace + '-alias';
      symlinkSync(workspace, alias, 'junction');
      try {
        expect(readBuildOutputs(alias, 'apps/api')).toMatchObject({
          buildInfoFile: '{projectRoot}/tsconfig.build.tsbuildinfo',
          outputs: [dist, '{projectRoot}/tsconfig.build.tsbuildinfo'],
        });
      } finally {
        rmSync(alias);
      }
    });
    it('uses the selected config and resolves inherited explicit paths from their declaring file', () => {
      write('apps/api/nest-cli.json', {
        compilerOptions: {
          builder: {
            type: 'tsc',
            options: { configPath: 'configs/build.json' },
          },
        },
      });
      write('apps/api/configs/build.json', {
        extends: '../../../config/shared.json',
      });
      write('config/shared.json', {
        compilerOptions: {
          composite: true,
          outDir: '../apps/api/dist',
          tsBuildInfoFile: '../apps/api/cache/custom.info',
        },
      });
      expect(output()).toMatchObject({
        buildInfoFile: '{projectRoot}/cache/custom.info',
        outputs: [dist, '{projectRoot}/cache/custom.info'],
      });
    });
    it('covers an in-directory metadata file with the existing directory output', () => {
      config({ tsBuildInfoFile: 'dist/cache/compiler.info' });
      expect(output()).toMatchObject({
        buildInfoFile: '{projectRoot}/dist/cache/compiler.info',
        outputs: [dist],
      });
    });
    it.each([
      { incremental: false },
      { tsBuildInfoFile: '../sibling/shared.info' },
      { tsBuildInfoFile: '../../../external.info' },
      { tsBuildInfoFile: 'cache/*.info' },
      { tsBuildInfoFile: 'node_modules/.cache/api.info' },
      { tsBuildInfoFile: 'nested/compiler.info' },
      { tsBuildInfoFile: 'tsconfig.build.json' },
      { tsBuildInfoFile: 'package.json' },
    ])('preserves consumer ownership for %j', (options) => {
      write('apps/api/nested/project.json', {});
      config(options);
      expect(output().buildInfoFile).toBeUndefined();
      expect(output().outputs).toEqual([dist]);
    });
    it('leaves symlinked metadata paths with the consumer', () => {
      mkdirSync(join(workspace, 'shared'));
      symlinkSync(
        join(workspace, 'shared'),
        join(workspace, 'apps/api/cache'),
        'junction'
      );
      config({ tsBuildInfoFile: 'cache/compiler.info' });
      expect(output().buildInfoFile).toBeUndefined();
    });
    it.each([
      { compilerOptions: { builder: 'swc' } },
      { compilerOptions: { builder: { type: 'rspack' } } },
      { compilerOptions: { webpack: true } },
      { monorepo: true },
      { projects: { api: {} } },
    ])(
      'keeps existing outputs for other builders and native monorepos %j',
      (nest) => {
        config();
        write('apps/api/nest-cli.json', nest);
        expect(output().outputs).toEqual([dist]);
        expect(output().buildInfoFile).toBeUndefined();
      }
    );
  });
  it('handles JSON comments, trailing commas, and solution-style configs', () => {
    write('tsconfig.json', { files: [], references: [{ path: './apps/api' }] });
    write('tsconfig.base.json', {
      compilerOptions: { outDir: './dist/shared' },
    });
    write('apps/api/tsconfig.json', {
      files: [],
      references: [{ path: './tsconfig.app.json' }],
    });
    write(
      'apps/api/tsconfig.app.json',
      '// selected app config\n{ "extends": "../../tsconfig.base.json", "files": [], }'
    );
    write('apps/api/nest-cli.json', {
      compilerOptions: { tsConfigPath: 'tsconfig.app.json' },
    });
    expect(output().outputs).toEqual(['{workspaceRoot}/dist/shared']);
    write('nest-cli.json', {});
    expect(readBuildOutputs(workspace, '.').outputs).toEqual([
      '{projectRoot}/dist',
    ]);
  });
  it('normalizes absolute and external output directories', () => {
    write('apps/api/tsconfig.json', {
      compilerOptions: { outDir: join(workspace, 'absolute') },
    });
    expect(output().outputs).toEqual(['{workspaceRoot}/absolute']);
    write('apps/api/tsconfig.json', {
      compilerOptions: { outDir: '../../dist/apps/api' },
    });
    expect(output().outputs).toEqual(['{workspaceRoot}/dist/apps/api']);
  });

  it('keeps output paths inside a workspace accessed through a symlink', () => {
    const alias = `${workspace}-alias`;
    symlinkSync(workspace, alias, 'junction');
    try {
      write('node_modules/example-config/package.json', {
        name: 'example-config',
        tsconfig: 'base.json',
      });
      write('node_modules/example-config/base.json', {
        compilerOptions: { outDir: '../../dist/api' },
      });
      write('apps/api/tsconfig.json', { extends: 'example-config' });
      expect(readBuildOutputs(alias, 'apps/api').outputs).toEqual([
        '{workspaceRoot}/dist/api',
      ]);
      write('apps/api/tsconfig.json', {
        compilerOptions: { outDir: join(alias, 'absolute') },
      });
      expect(readBuildOutputs(alias, 'apps/api').outputs).toEqual([
        '{workspaceRoot}/absolute',
      ]);
    } finally {
      rmSync(alias);
    }
  });
  it.each([
    '{ invalid',
    { extends: './missing.json' },
    { compilerOptions: { outDir: 12 } },
  ])('reports invalid existing configuration %j', (config) => {
    write('apps/api/tsconfig.json', config);
    expect(output).toThrow('Cannot resolve Nest TypeScript configuration');
  });
  it('rejects invalid Nest JSON', () => {
    write('apps/api/nest-cli.json', '{');
    expect(output).toThrow();
  });
});
