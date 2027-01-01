// SPDX-License-Identifier: MIT
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Real Node exercises native ESM factories and the emitted generator, avoiding
// Jest's CommonJS transform of import(). Host side effects are forbidden.
function runApplication(assertions: string, eslintWorkspace = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'nest-application-'));
  try {
    const output = execFileSync(
      process.execPath,
      [
        '-e',
        `
      const assert = require('node:assert/strict');
      const fs = require('node:fs');
      const cp = require('node:child_process');
      const { createRequire, syncBuiltinESMExports } = require('node:module');
      const local = createRequire(${JSON.stringify(
        resolve(__dirname, '../../../package.json')
      )});
      const { createTreeWithEmptyWorkspace } = local('@nx/devkit/testing');
      const { applicationGenerator } = local('./dist/generators/application/generator.js');
      const { runNestSchematic } = local('./dist/generation-adapter/run-nest-schematic.js');
      const { snapshotNxTree } = local('./dist/generation-adapter/tree-snapshot.js');
      const tree = createTreeWithEmptyWorkspace();
      if (${eslintWorkspace}) {
        // Nx stores workspace-context data here when it sees a physical root.
        fs.mkdirSync('.nx');
        // Model the supported consumer install independently of the test runner.
        Object.defineProperty(tree, 'root', { value: process.cwd() });
        for (const [name, version] of [['nx','24.1.0'],['@nx/js','24.1.0'],['@nx/eslint','24.1.0'],['eslint','10.9.1']]) {
          const dir = 'node_modules/' + name;
          fs.mkdirSync(dir,{recursive:true});
          fs.writeFileSync(dir+'/package.json',JSON.stringify({name,version}));
          fs.writeFileSync(dir+'/index.js','');
          if (name==='@nx/eslint') fs.writeFileSync(dir+'/plugin.js','');
        }
        tree.write('nx.json','{}');
        tree.write('package.json','{"name":"consumer","private":true,"workspaces":["apps/*"]}');
      }
      const forbidden = operation => () => { throw new Error('Forbidden host side effect: ' + operation); };
      for (const key of ['exec','execSync','execFile','execFileSync','spawn','spawnSync','fork']) cp[key] = forbidden(key);
      for (const key of ['writeFile','appendFile','mkdir','rm','rmdir','unlink','rename','copyFile','symlink']) {
        fs[key] = forbidden(key);
        fs[key + 'Sync'] = forbidden(key);
        fs.promises[key] = forbidden(key);
      }
      process.exit = forbidden('exit');
      process.chdir = forbidden('chdir');
      syncBuiltinESMExports();
      (async () => {
        ${assertions}
        console.log('APPLICATION_OK');
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `,
      ],
      {
        cwd,
        encoding: 'utf8',
        timeout: 30_000,
        env: {
          ...process.env,
          NODE_OPTIONS: '',
          NX_DAEMON: 'false',
          NX_ISOLATE_PLUGINS: 'false',
          NX_NO_CLOUD: 'true',
          // An explicit path keeps Nx from opening its repo database on import.
          NX_WORKSPACE_DATA_DIRECTORY: join(cwd, '.nx', 'workspace-data'),
        },
      }
    );
    expect(output).toContain('APPLICATION_OK');
    expect(readdirSync(cwd)).toEqual(
      eslintWorkspace ? ['.nx', 'node_modules'] : []
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

describe('native Nest application generator', () => {
  it('keeps its public option surface and defaults aligned with the pinned native schema', () => {
    const nativeRoot = dirname(
      require.resolve('@nestjs/schematics/package.json')
    );
    const native = JSON.parse(
      readFileSync(join(nativeRoot, 'dist/lib/application/schema.json'), 'utf8')
    );
    const wrapper = JSON.parse(
      readFileSync(
        resolve(__dirname, '../../../schemas/application.json'),
        'utf8'
      )
    );
    const {
      skipInstall,
      e2eProject,
      e2eCi,
      e2eTestRunner,
      e2eDirectory,
      platform,
      linter,
      oxlintSharedConfig,
      unitTestRunner,
      vitestSharedConfig,
      typescriptProject,
      ...properties
    } = wrapper.properties;
    expect(e2eProject.enum).toEqual(['native', 'separate']);
    expect(e2eProject.default).toBeUndefined();
    expect(e2eCi.type).toBe('boolean');
    expect(e2eTestRunner.enum).toEqual(['vitest', 'jest']);
    expect(e2eDirectory.type).toBe('string');
    expect(typescriptProject.enum).toEqual(['standalone', 'solution']);
    expect(typescriptProject.default).toBeUndefined();
    expect(unitTestRunner.enum).toEqual(['native', 'vitest']);
    expect(unitTestRunner.default).toBeUndefined();
    expect(vitestSharedConfig.type).toBe('string');
    expect(linter.enum).toEqual(['native', 'eslint', 'oxlint']);
    expect(oxlintSharedConfig.type).toBe('string');
    expect(oxlintSharedConfig.default).toBeUndefined();
    expect(linter.default).toBeUndefined();
    expect(skipInstall.type).toBe('boolean');
    expect(platform.enum).toEqual(['node', 'express', 'fastify']);
    expect(platform.default).toBeUndefined();
    expect(properties).toEqual(native.properties);
    expect(wrapper.required).toEqual(native.required);
  });

  it('rejects conflicting HTTP options and runner or directory conflicts atomically', () => {
    runApplication(`
      const app = {name:'api',directory:'apps/api',skipInstall:true};
      const separate = {...app,e2eProject:'separate'};
      const before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,{...app,e2eDirectory:'checks'}),/separate/);
      await assert.rejects(applicationGenerator(tree,{...app,e2eCi:true}),/separate/);
      await assert.rejects(applicationGenerator(tree,{...app,e2eTestRunner:'jest'}),/separate/);
      await assert.rejects(applicationGenerator(tree,{...separate,spec:false}),/no-spec/);
      await assert.rejects(applicationGenerator(tree,{...separate,e2eTestRunner:'jest',type:'esm'}),/Declare jest/);
      await assert.rejects(applicationGenerator(tree,{...separate,e2eDirectory:'apps/api/e2e'}),/Cannot add/);
      assert.deepEqual(snapshotNxTree(tree),before);
    `);
  });

  it('enrolls a fresh app without writing root references and preserves edits on repeat', () => {
    runApplication(
      `
      const solution={extends:'./tsconfig.base.json',files:[],references:[]};
      tree.write('tsconfig.json',JSON.stringify(solution));
      tree.write('tsconfig.base.json',JSON.stringify({compilerOptions:{composite:true}}));
      tree.write('nx.json',JSON.stringify({plugins:[{plugin:'@nx/js/typescript',options:{typecheck:false}},'@nx/js/typescript']}));
      const opts={name:'api',directory:'apps/api',type:'esm',typescriptProject:'solution',skipInstall:true};
      const read=f=>JSON.parse(tree.read(f,'utf8'));
      await applicationGenerator(tree,opts);
      assert.deepEqual(read('tsconfig.json'),solution);
      const project=read('apps/api/tsconfig.json');
      const build=read('apps/api/tsconfig.build.json');
      assert.equal(project.compilerOptions.composite,true);
      assert.equal(project.compilerOptions.emitDeclarationOnly,true);
      assert.ok(project.compilerOptions.types.includes('vitest/globals'));
      assert.notEqual(project.compilerOptions.outDir,build.compilerOptions.outDir);
      assert.deepEqual(build.compilerOptions.types,['node']);
      assert.equal(build.compilerOptions.emitDeclarationOnly,false);
      tree.write('apps/api/src/main.ts','// owned by consumer');
      const before=snapshotNxTree(tree);
      await applicationGenerator(tree,opts);
      await assert.rejects(()=>applicationGenerator(tree,{...opts,typescriptProject:'standalone'}),/explicit rollback/);
      assert.deepEqual(snapshotNxTree(tree),before);
    `,
      true
    );
  });

  it('rejects incompatible solution requests without writing to the caller Tree', () => {
    runApplication(
      `
      const opts={name:'api',directory:'apps/api',typescriptProject:'solution',skipInstall:true};
      const rejects=async (patch,pattern)=>{
        const before=snapshotNxTree(tree);
        await assert.rejects(()=>applicationGenerator(tree,{...opts,...patch}),pattern);
        assert.deepEqual(snapshotNxTree(tree),before);
      };
      await rejects({},/root tsconfig/);
      tree.write('tsconfig.json',JSON.stringify({extends:'./tsconfig.base.json',files:[]}));
      tree.write('tsconfig.base.json',JSON.stringify({compilerOptions:{composite:true}}));
      for(const patch of [{type:'cjs'},{minimal:true},{language:'js'}])
        await rejects(patch,/TypeScript ESM/);
      await rejects({directory:'other/api'},/already include/);
      for(const nx of [{plugins:[]},{plugins:[{plugin:'@nx/js/typescript',exclude:['apps/**']}]},
          {plugins:[{plugin:'@nx/js/typescript',options:{typecheck:false}}]},
          {plugins:['@nx/js/typescript'],sync:{disabledTaskSyncGenerators:['@nx/js:typescript-sync']}}]){
        tree.write('nx.json',JSON.stringify(nx));
        await rejects({},/active @nx|Enable @nx/);
      }
      tree.write('nx.json',JSON.stringify({plugins:[{plugin:'@nx/js/typescript',options:{typecheck:{targetName:'build'}}}]}));
      await rejects({},/collides/);
      tree.write('apps/api/keep','consumer file');
      await rejects({},/fresh destination/);
    `,
      true
    );
  });

  it.each([
    { options: { name: 'MyApi' }, root: 'my-api', name: 'my-api' },
    {
      options: { name: 'minimal', minimal: true },
      root: 'minimal',
      name: 'minimal',
    },
    {
      options: { name: 'api', directory: 'apps/backend', type: 'cjs' },
      root: 'apps/backend',
      name: 'api',
    },
    {
      options: {
        name: '@team/api',
        directory: 'services/api',
        observe: true,
        strict: false,
        spec: false,
        packageManager: 'yarn',
        skills: ['claude'],
        author: 'Team',
        description: 'API',
        version: '1.2.3',
      },
      root: 'services/api',
      name: '@team/api',
    },
    {
      options: {
        name: 123,
        directory: 'apps/numeric',
        specFileSuffix: 'test',
        packageManager: 'pnpm',
      },
      root: 'apps/numeric',
      name: '123',
    },
    {
      options: { name: 'formatted', directory: 'apps/formatted', format: true },
      root: 'apps/formatted',
      name: 'formatted',
    },
  ])(
    'preserves native output and selects lifecycle targets for $options',
    ({ options, root, name }) => {
      runApplication(String.raw`
      const options = ${JSON.stringify(options)};
      const expected = createTreeWithEmptyWorkspace();
      const unrelated = 'export  const   untouched={value:1}';
      for (const target of [tree, expected]) target.write('existing/source.ts', unrelated);
      const originalRootManifest = tree.read('package.json');
      const originalOptions = structuredClone(options);
      await runNestSchematic(expected, {schematic:'application', options});
      const callback = await applicationGenerator(tree, options);
      assert.equal(typeof callback,'function');
      assert.deepEqual(options, originalOptions);
      const root = ${JSON.stringify(root)};
      for (const [path, bytes] of snapshotNxTree(expected)) {
        if (path === root+'/package.json' && !options.minimal) {
          const native=JSON.parse(bytes);
          assert.deepEqual(JSON.parse(tree.read(path)), {...native,nx:{includedScripts:Object.keys(native.scripts).filter(s=>s!=='build' && s!=='start')}});
        } else if (!['nx.json','package.json'].includes(path)) assert.deepEqual(tree.read(path), bytes, path);
      }
      assert.equal(tree.read('existing/source.ts','utf8'), unrelated);
      if(options.packageManager==='pnpm') {
        assert.deepEqual(tree.read('package.json'), originalRootManifest);
        assert.ok(tree.read('pnpm-workspace.yaml','utf8').includes(${JSON.stringify(
          root
        )}));
      } else assert.deepEqual(JSON.parse(tree.read('package.json','utf8')), {...JSON.parse(originalRootManifest),workspaces:[${JSON.stringify(
        root
      )}]});
      assert.deepEqual(JSON.parse(tree.read(root+'/project.json','utf8')), {
        name: ${JSON.stringify(
          name
        )}, projectType:'application', sourceRoot:root+'/src'
      });
      const manifest = JSON.parse(tree.read(root+'/package.json','utf8'));
      assert.equal(manifest.name, ${JSON.stringify(name)});
      if(options.skills) assert.ok(tree.read(root+'/CLAUDE.md','utf8').includes('@AGENTS.md'));
      assert.equal(manifest.type, options.type === 'cjs' ? undefined : 'module');
      if(options.minimal || options.spec===false) assert.equal(manifest.scripts.test,undefined);
      else assert.match(manifest.scripts.test, options.type === 'cjs' ? /jest/ : /vitest/);
      if(options.minimal) assert.equal(manifest.scripts.lint,undefined);
      else assert.match(manifest.scripts.lint, /oxlint/);
      assert.equal(JSON.parse(tree.read(root+'/tsconfig.json','utf8')).compilerOptions.module, 'nodenext');
      if (options.observe) {
        assert.ok(manifest.dependencies['@nestjs/observe']);
        assert.match(tree.read(root+'/src/main.ts','utf8'), /ObserveInstrument/);
      }
      assert.deepEqual(JSON.parse(tree.read('nx.json','utf8')).plugins, ['@anarchitects/nest/plugin']);
      const beforeRepeat = snapshotNxTree(tree);
      assert.equal(await applicationGenerator(tree, options),undefined);
      assert.deepEqual(snapshotNxTree(tree), beforeRepeat);
    `);
    }
  );

  it.each(
    ['esm', 'cjs'].flatMap((mode) =>
      [false, true].map((observe) => ({ mode, observe }))
    )
  )(
    'retains the native cross-generator tooling contract in $mode (observe=$observe)',
    ({ mode, observe }) => {
      runApplication(String.raw`
      const mode=${JSON.stringify(mode)}, observe=${observe};
      // Omitting type exercises Nest's ESM default, not our choice of a default.
      const options={name:'api',directory:'apps/api',observe,...(mode==='cjs'?{type:'cjs'}:{})};
      const expected=createTreeWithEmptyWorkspace();
      await runNestSchematic(expected,{schematic:'application',options});
      await applicationGenerator(tree,options);
      const json=path=>JSON.parse(tree.read('apps/api/'+path,'utf8'));
      const manifest=json('package.json');
      assert.equal(manifest.type,mode==='esm'?'module':undefined);
      assert.equal(manifest.scripts.lint,'oxlint --type-aware src/ test/');
      assert.ok(manifest.devDependencies.oxlint);
      assert.ok(manifest.devDependencies['oxlint-tsgolint']);
      assert.equal(manifest.devDependencies[mode==='esm'?'jest':'vitest'],undefined);
      assert.ok(manifest.devDependencies[mode==='esm'?'vitest':'jest']);
      assert.equal(tree.exists('apps/api/vitest.config.ts'),mode==='esm');
      assert.equal(tree.exists('apps/api/jest.config.ts'),mode==='cjs');
      if(mode==='esm') {
        assert.equal(manifest.scripts.test,'vitest run');
        assert.match(tree.read('apps/api/vitest.config.ts','utf8'),/tsconfigPaths: true/);
        assert.match(tree.read('apps/api/vitest.config.e2e.ts','utf8'),/defineConfig/);
      } else {
        assert.match(manifest.scripts.test,/--experimental-vm-modules.*jest/);
        assert.match(tree.read('apps/api/jest.config.ts','utf8'),/pathsToModuleNameMapper/);
        assert.ok(manifest.devDependencies['ts-jest']);
      }
      assert.equal(json('tsconfig.json').compilerOptions.module,'nodenext');
      assert.equal(json('tsconfig.json').compilerOptions.moduleResolution,'nodenext');
      assert.equal(json('tsconfig.json').compilerOptions.resolvePackageJsonExports,true);
      assert.equal(json('.oxlintrc.json').rules['typescript/no-floating-promises'],'error');
      assert.equal(Boolean(manifest.dependencies['@nestjs/observe']),observe);
      for(const file of ['src/main.ts','src/app.module.ts'])
        assert.equal(/Observe/.test(tree.read('apps/api/'+file,'utf8')),observe);

      const parity=()=>{
        const filtered=target=>new Map([...snapshotNxTree(target)]
          .filter(([path])=>path!=='nx.json' && !path.endsWith('/project.json') && !path.endsWith('/rspack.config.cjs') && !path.endsWith('/tsconfig.spec.json'))
          .map(([path,bytes])=>{
            if(path==='apps/api/package.json' || path==='package.json') {
              const json=JSON.parse(bytes);
              if(path==='apps/api/package.json' && target===tree) {
                assert.deepEqual(json.nx, {includedScripts:Object.keys(json.scripts).filter(s=>s!=='build' && s!=='start')});
                delete json.nx;
              }
              if(path==='package.json') delete json.workspaces;
              if([local('./dist/utils/setup-lint').nestMemberLintScript,'oxlint --type-aware apps/ libs/'].includes(json.scripts?.lint)) json.scripts.lint='oxlint --type-aware src/ test/';
              for(const dep of ['webpack','@rspack/core','webpack-node-externals','tsconfig-paths-webpack-plugin','@swc/core','unplugin-swc',...(path==='package.json'?['@nx/vitest','vite','vitest']:[])]) delete json.devDependencies?.[dep];
              if(path==='package.json' && json.dependencies && !Object.keys(json.dependencies).length) delete json.dependencies;
              return [path,json];
            }
            if(path==='apps/api/nest-cli.json') {
              const json=JSON.parse(bytes);
              if(json.compilerOptions?.builder?.type==='rspack') json.compilerOptions.builder='rspack';
              return [path,json];
            }
            if(path.startsWith('apps/api/vitest.config')) return [path,local('./dist/utils/setup-vitest').addNestTransform(bytes.toString())];
            return [path,bytes];
          }));
        assert.deepEqual(filtered(tree),filtered(expected));
      };
      parity();
      for(const [schematic,name] of [['sub-app','worker'],['library','shared']]) {
        await runNestSchematic(expected,{schematic,workingDirectory:'apps/api',isolateHostReads:true,options:{name}});
        await local('./dist/generators/'+schematic+'/generator.js').default(tree,{name,project:'api'});
        parity();
      }
      assert.deepEqual(json('nest-cli.json').compilerOptions.builder,{type:'rspack',options:{configPath:'rspack.config.cjs'}});
      assert.ok(json('tsconfig.json').compilerOptions.paths['@app/shared']);
      const memberManifest=json('package.json');
      const resourceOptions={name:'users',type:'rest',crud:true};
      await runNestSchematic(expected,{schematic:'resource',workingDirectory:'apps/api',options:{...resourceOptions,sourceRoot:'apps/worker/src'}});
      await local('./dist/generators/resource/generator.js').default(tree,{...resourceOptions,project:'api-worker'});
      parity();
      for(const schematic of ['class','interface','module','provider','service','controller','decorator','filter','gateway','guard','interceptor','middleware','pipe','resolver']) {
        await runNestSchematic(expected,{schematic,workingDirectory:'apps/api',options:{name:'feature-'+schematic,sourceRoot:'apps/worker/src'}});
        await local('./dist/generators/'+schematic+'/generator.js').default(tree,{name:'feature-'+schematic,project:'api-worker'});
        parity();
      }
      // Later generators must not switch the owning application's toolchain.
      const after=json('package.json');
      assert.deepEqual(after.scripts,memberManifest.scripts);
      assert.deepEqual(after.devDependencies,memberManifest.devDependencies);
      for(const [path,bytes] of snapshotNxTree(tree)) {
        if(!path.endsWith('.ts') || !path.includes('/src/')) continue;
        for(const match of bytes.toString().matchAll(/from ['"](\.[^'"]+)['"]/g))
          assert.equal(match[1].endsWith('.js'),mode==='esm',path+': '+match[1]);
      }
    `);
    }
  );

  it('stages dependencies and registration with skipInstall without returning a callback', () => {
    runApplication(String.raw`
      assert.equal(await applicationGenerator(tree,{name:'api',skipInstall:true}),undefined);
      assert.ok(JSON.parse(tree.read('api/package.json','utf8')).dependencies['@nestjs/core']);
      assert.deepEqual(JSON.parse(tree.read('package.json','utf8')).workspaces,['api']);
    `);
  });

  it('does not stage native files when the workspace excludes the requested destination', () => {
    runApplication(String.raw`
      tree.write('package.json',JSON.stringify({workspaces:['apps/*','!apps/api']}));
      const before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,{name:'api',directory:'apps/api'}),/excluded/);
      assert.deepEqual(snapshotNxTree(tree),before);
    `);
  });

  it('preserves existing registration options and additive metadata', () => {
    runApplication(String.raw`
      const plugins = [{plugin:'@anarchitects/nest/plugin',options:{buildTargetName:'compile',startTargetName:'serve'}}];
      tree.write('nx.json', JSON.stringify({plugins, defaultBase:'develop'}));
      tree.write('apps/api/project.json',JSON.stringify({name:'api',tags:['existing']}));
      await applicationGenerator(tree, {name:'api',directory:'apps/api'});
      assert.deepEqual(JSON.parse(tree.read('nx.json','utf8')), {plugins,defaultBase:'develop'});
      assert.deepEqual(JSON.parse(tree.read('apps/api/project.json','utf8')).tags, ['existing']);
    `);
  });

  it('honors scoped and partially renamed registrations without hiding unrelated scripts', () => {
    runApplication(String.raw`
      const plugin='@anarchitects/nest/plugin';
      const plugins=[
        {plugin,include:['apps/**','!apps/legacy/**'],options:{buildTargetName:'compile'}},
        {plugin,include:['apps/legacy/**'],options:{buildTargetName:'compile',startTargetName:'serve'}},
        {plugin,include:['services/**'],exclude:['services/external/**']}
      ];
      tree.write('nx.json',JSON.stringify({plugins}));
      for(const [name,root,hidden] of [
        ['api','apps/product/api',['start']], ['old','apps/legacy/old',[]],
        ['ext','services/external/ext',[]], ['svc','services/svc',['build','start']]
      ]) {
        await applicationGenerator(tree,{name,directory:root,skipInstall:true});
        const manifest=JSON.parse(tree.read(root+'/package.json'));
        assert.deepEqual(manifest.nx?.includedScripts,hidden.length ? Object.keys(manifest.scripts).filter(n=>!hidden.includes(n)) : undefined);
      }
      assert.deepEqual(JSON.parse(tree.read('nx.json')).plugins,plugins);
    `);
  });

  it('preserves legacy ownership on repeat and rejects competing owners before mutation', () => {
    runApplication(String.raw`
      const options={name:'api',directory:'apps/api',skipInstall:true};
      await runNestSchematic(tree,{schematic:'application',options:{name:'api',directory:'apps/api'}});
      const old=tree.read('apps/api/package.json');
      await applicationGenerator(tree,options);
      assert.deepEqual(tree.read('apps/api/package.json'),old);
      tree.write('apps/other/project.json',JSON.stringify({name:'other',targets:{build:{command:'custom'}}}));
      let before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,{name:'other',directory:'apps/other'}),/build.*explicit owner/);
      assert.deepEqual(snapshotNxTree(tree),before);
      tree.write('nx.json',JSON.stringify({plugins:[{plugin:'@anarchitects/nest/plugin',options:{buildTargetName:'lint'}}]}));
      before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,{name:'fresh'}),/lint.*oxlint/);
      assert.deepEqual(snapshotNxTree(tree),before);
      tree.write('nx.json',JSON.stringify({plugins:['@anarchitects/nest/plugin']}));
      const manifest=JSON.parse(tree.read('apps/api/package.json'));
      manifest.nx={includedScripts:['lint']};
      tree.write('apps/api/package.json',JSON.stringify(manifest));
      before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,options),/Conflicting nx.includedScripts/);
      assert.deepEqual(snapshotNxTree(tree),before);
    `);
  });

  it('preserves existing native documentation and ignore files on generation and repeat', () => {
    runApplication(`
      const options={name:'api',directory:'apps/api',skills:['claude'],skipInstall:true};
      const files=['README.md','.gitignore','CLAUDE.md'];
      for (const file of files) tree.write('apps/api/'+file,'owned '+file);
      await applicationGenerator(tree,options);
      for (const file of files) assert.equal(tree.read('apps/api/'+file,'utf8'),'owned '+file);
      const before=snapshotNxTree(tree);
      await applicationGenerator(tree,options);
      assert.deepEqual(snapshotNxTree(tree),before);
    `);
  });

  it('rejects invalid paths, duplicate names, and native conflicts without partial changes', () => {
    runApplication(String.raw`
      tree.write('existing/project.json',JSON.stringify({name:'taken'}));
      tree.write('apps/conflict/src/main.ts','user-owned');
      const before = snapshotNxTree(tree);
      for (const options of [
        {name:''}, {name:'.'}, {name:'api',directory:'.'},
        {name:'api',directory:'../outside'}, {name:'api',directory:'/absolute'},
        {name:'taken',directory:'apps/taken'}, {name:'bad',type:'invalid'},
        {name:'conflict',directory:'apps/conflict'}
      ]) {
        await assert.rejects(applicationGenerator(tree,options));
        assert.deepEqual(snapshotNxTree(tree),before);
      }
    `);
  });
});

describe.each([
  {
    platform: 'node',
    adapter: 'NodeAdapter',
    application: 'NestNodeApplication',
  },
  {
    platform: 'express',
    adapter: 'ExpressAdapter',
    application: 'NestExpressApplication',
  },
  {
    platform: 'fastify',
    adapter: 'FastifyAdapter',
    application: 'NestFastifyApplication',
  },
])(
  'explicit $platform HTTP application',
  ({ platform, adapter, application }) => {
    it.each(
      ['esm', 'cjs'].flatMap((type) =>
        [false, true].map((observe) => ({ type, observe }))
      )
    )(
      'stages native $type output with explicit bootstraps (observe=$observe)',
      ({ type, observe }) => {
        runApplication(String.raw`
        const options={name:'api',directory:'apps/api',platform:'${platform}',type:${JSON.stringify(
          type
        )},observe:${observe},packageManager:'yarn'};
        const original=structuredClone(options);
        const expected=createTreeWithEmptyWorkspace();
        const {platform,...native}=options;
        await runNestSchematic(expected,{schematic:'application',options:native});
        assert.equal(typeof await applicationGenerator(tree,options),'function');
        assert.deepEqual(options,original);
        const overlay=local('./dist/generation-adapter/http-application');
        for(const file of ['src/main.ts','test/app.e2e-spec.ts']) {
          const path='apps/api/'+file;
          const text=tree.read(path,'utf8');
          assert.match(text,/new ${adapter}\(\)/);
          assert.match(text,/import type \{ ${application} \}/);
          assert.equal(overlay.httpSource(text,path,file.startsWith('src')?'bootstrap':'test','${platform}'),text);
          assert.doesNotMatch(text,/INestApplication|supertest\/types/);
          if(file.startsWith('test')) assert.equal(text.includes('await app.getHttpAdapter().getInstance().ready();'),'${platform}'==='fastify');
          if(file.startsWith('src')) {
            assert.equal(text.includes('instrument: ObserveInstrument'),options.observe);
            assert.ok(text.includes(options.type==='esm'?'await bootstrap()':'void bootstrap()'));
          }
        }
        const manifest=JSON.parse(tree.read('apps/api/package.json','utf8'));
        for(const name of ['common','core','platform-${platform}']) assert.equal(manifest.dependencies['@nestjs/'+name],'12.7.3');
        assert.equal(manifest.devDependencies['@nestjs/testing'],'12.7.3');
        assert.equal(manifest.devDependencies.webpack,options.type==='cjs'?'^5.105.4':undefined);
        assert.equal(manifest.dependencies['@nestjs/platform-express'], '12.7.3');
        if('${platform}'!=='node') assert.equal(manifest.dependencies['@nestjs/platform-node'],undefined);
        assert.ok(manifest.devDependencies['@types/express']);
        assert.equal(manifest.dependencies['@nestjs/platform-fastify'],'${platform}'==='fastify'?'12.7.3':undefined);
        for(const name of ['fastify','express','@fastify/multipart','@fastify/static','@fastify/view','@nestjs/swagger','zod']) assert.equal(manifest.dependencies[name],undefined);
        for(const [path,bytes] of snapshotNxTree(expected)) {
          if(!['nx.json','package.json','apps/api/package.json','apps/api/src/main.ts','apps/api/test/app.e2e-spec.ts'].includes(path)) assert.deepEqual(tree.read(path),bytes,path);
        }
        const before=snapshotNxTree(tree);
        const reapplied=new Map(before);
        overlay.transformHttpApplication(reapplied,'apps/api','12.0.17','${platform}');
        assert.deepEqual(reapplied,before);
        assert.equal(await applicationGenerator(tree,options),undefined);
        assert.deepEqual(snapshotNxTree(tree),before);
        const preview=createTreeWithEmptyWorkspace();
        const initial=snapshotNxTree(preview);
        const result=await runNestSchematic(preview,{schematic:'application',options:native,httpPlatform:'${platform}',dryRun:true});
        assert.ok(result.changes.some(c=>c.path==='apps/api/src/main.ts'));
        assert.deepEqual(snapshotNxTree(preview),initial);
        await local('./dist/generators/resource/generator').default(tree,{name:'orders',project:'api',type:'rest',crud:true,skipInstall:true});
        assert.match(tree.read('apps/api/src/app.module.ts','utf8'),/OrdersModule/);
        assert.deepEqual(tree.read('apps/api/src/main.ts'),before.get('apps/api/src/main.ts'));
        await local('./dist/generators/library/generator').default(tree,{name:'domain',directory:'libs/domain',skipInstall:true});
        const domain=JSON.parse(tree.read('libs/domain/package.json','utf8'));
        for(const section of ['dependencies','devDependencies','peerDependencies'])
          assert.equal(domain[section]?.['@nestjs/platform-node'],undefined);
        await local('./dist/generators/resource/generator').default(tree,{name:'events',project:'domain',type:'microservice',crud:true,skipInstall:true});
        assert.doesNotMatch(tree.read('libs/domain/package.json','utf8'),/platform-${platform}/);
      `);
      }
    );

    it.each([
      { spec: false, packageManager: 'pnpm' },
      { specFileSuffix: 'http-test', packageManager: 'npm' },
      { format: true, packageManager: 'yarn' },
    ])('preserves optional native output and skipInstall: %j', (options) => {
      runApplication(String.raw`
        const options={name:'api',platform:'${platform}',skipInstall:true,...${JSON.stringify(
        options
      )}};
        assert.equal(await applicationGenerator(tree,options),undefined);
        const tests=[...snapshotNxTree(tree)].filter(([path])=>path.startsWith('api/test/')&&path.endsWith('.ts'));
        assert.equal(tests.length,options.spec===false?0:1);
        if(options.spec===false) {
          const app=JSON.parse(tree.read('api/package.json','utf8'));
          assert.equal(app.devDependencies['@nestjs/testing'],undefined);
          assert.equal(app.scripts['test:e2e'],undefined);
          assert.equal(tree.exists('api/vitest.config.ts'),false);
        }
        for(const [path,bytes] of tests) {
          assert.match(bytes.toString(),/createNestApplication<${application}>\(new ${adapter}\(\)\)/);
          if(options.specFileSuffix) assert.ok(path.includes(options.specFileSuffix));
        }
        const before=snapshotNxTree(tree);
        await applicationGenerator(tree,options);
        assert.deepEqual(snapshotNxTree(tree),before);
      `);
    });

    it('rejects unsupported selections, language and conflicting destinations atomically', () => {
      runApplication(String.raw`
      for(const platform of [null,'',false,true,'Fastify','unknown','Express','toString']) {
        const before=snapshotNxTree(tree);
        await assert.rejects(applicationGenerator(tree,{name:'api',platform}),/Unsupported HTTP platform/);
        assert.deepEqual(snapshotNxTree(tree),before);
      }
      await assert.rejects(applicationGenerator(tree,{name:'api',platform:'${platform}',language:'js'}),/requires TypeScript/);
      await assert.rejects(applicationGenerator(tree,{name:'api',platform:'${platform}',minimal:true}),/full native application template/);
      const options={name:'api',platform:'${platform}',skipInstall:true};
      await applicationGenerator(tree,options);
      tree.write('api/src/main.ts',tree.read('api/src/main.ts','utf8')+'\n// user change\n');
      const before=snapshotNxTree(tree);
      await assert.rejects(applicationGenerator(tree,options),/conflicting file api\/src\/main.ts/);
      assert.deepEqual(snapshotNxTree(tree),before);
      const native=createTreeWithEmptyWorkspace();
      await applicationGenerator(native,{name:'api',skipInstall:true});
      const original=snapshotNxTree(native);
      await assert.rejects(applicationGenerator(native,options),/conflicting file/);
      assert.deepEqual(snapshotNxTree(native),original);
    `);
    });
  }
);

describe('explicit ESLint application ownership', () => {
  it('rejects unsupported routes and explicit Oxlint additions without changing pending Tree writes', () => {
    runApplication(`
      tree.write('occupied/keep.txt','consumer');
      const before = snapshotNxTree(tree), changes = tree.listChanges();
      for (const options of [{minimal:true}, {language:'js'}, {directory:'occupied'},
        {dependencies:'oxlint@1.58.0'}, {devDependencies:'{"oxlint-tsgolint":"^7.0.2001"}'}]) {
        await assert.rejects(() => applicationGenerator(tree, {name:'api', linter:'eslint', ...options}),
          /empty destination|Explicit Oxlint dependencies/);
        assert.deepEqual(snapshotNxTree(tree),before);
        assert.deepEqual(tree.listChanges(),changes);
      }
    `);
  });

  it('omits only recognized scaffold tooling and preserves consumer metadata', () => {
    runApplication(`
      const { prepareEslintManifest } = local('./dist/generators/application/eslint.js');
      await applicationGenerator(tree,{name:'api',spec:false,skipInstall:true});
      const original=tree.read('api/.oxlintrc.json');
      tree.write('api/.oxlintrc.json','{"rules":{}}');
      const before=snapshotNxTree(tree);
      assert.throws(() => prepareEslintManifest(tree,'api'), /Unrecognized native Oxlint/);
      assert.deepEqual(snapshotNxTree(tree),before);
      tree.write('api/.oxlintrc.json', original);
      const project=JSON.parse(tree.read('api/project.json'));
      project.metadata={'@anarchitects/nest':{custom:true},owner:'consumer'};
      tree.write('api/project.json',JSON.stringify(project));
      prepareEslintManifest(tree,'api');
      assert.deepEqual(JSON.parse(tree.read('api/project.json')).metadata,
        {'@anarchitects/nest':{custom:true,linter:'eslint'},owner:'consumer'});
      assert.equal(tree.exists('api/.oxlintrc.json'),false);
      const pkg=JSON.parse(tree.read('api/package.json'));
      assert.equal(pkg.scripts.lint,undefined);
      assert.equal(pkg.devDependencies.oxlint,undefined);
      assert.ok(pkg.devDependencies.prettier);
    `);
  });

  it('rejects scoped exclusions and late target collisions without committing the staged application', () => {
    runApplication(
      `
      tree.write('eslint.config.mjs','export default []');
      const nx = JSON.parse(tree.read('nx.json'));
      for (const registration of [
        {plugin:'@nx/eslint/plugin',exclude:['apps/api/**']},
        {plugin:'@nx/eslint/plugin',options:{targetName:'format'}},
      ]) {
        nx.plugins=[registration];tree.write('nx.json',JSON.stringify(nx));
        const before=snapshotNxTree(tree), changes=tree.listChanges();
        await assert.rejects(() => applicationGenerator(tree,{name:'api',directory:'apps/api',linter:'eslint',skipInstall:true}),/registration|competing owner/);
        assert.deepEqual(snapshotNxTree(tree),before);
        assert.deepEqual(tree.listChanges(),changes);
      }
      nx.plugins=[{plugin:'@nx/eslint/plugin',options:{targetName:'quality'}}];
      tree.write('nx.json',JSON.stringify(nx));
      const config=tree.read('eslint.config.mjs');
      assert.equal(await applicationGenerator(tree,{name:'api',directory:'apps/api',linter:'eslint',skipInstall:true}),undefined);
      assert.equal(tree.exists('apps/api/eslint.config.mjs'),false);
      assert.deepEqual(tree.read('eslint.config.mjs'),config);
      assert.equal(JSON.parse(tree.read('apps/api/project.json')).metadata['@anarchitects/nest'].linter,'eslint');
    `,
      true
    );
  });
});

describe('explicit Nx Vitest selection', () => {
  it('resolves scoped targets, retains direct scripts and composes an explicit shared policy', () => {
    runApplication(String.raw`
      local('./dist/utils/installed-nest-package').installedNestPackageResolver=()=> (_,name)=>({
        version: {'nx':'24.1.1','@nx/vitest':'24.1.1','vitest':'4.1.12','vite':'8.4.1'}[name]
      });
      const plugins=[{plugin:'@nx/vitest',include:['apps/**'],options:{testTargetName:'unit',cwd:'workspaceRoot'}}];
      tree.write('nx.json',JSON.stringify({plugins}));
      tree.write('package.json',JSON.stringify({private:true,workspaces:['apps/*'],devDependencies:{vitest:'4.1.12',vite:'8.4.1'}}));
      tree.write('tools/shared.mjs','export default {test:{env:{EXAMPLE:"ok"}}};');
      const options={name:'api',directory:'apps/api',unitTestRunner:'vitest',vitestSharedConfig:'tools/shared.mjs',skipInstall:true};
      await applicationGenerator(tree,options);
      const project=JSON.parse(tree.read('apps/api/project.json'));
      assert.deepEqual(project.targets.unit.inputs,['...','{workspaceRoot}/tools/shared.mjs']);
      const config=tree.read('apps/api/vitest.config.ts','utf8');
      assert.match(config,/mergeConfig\(defaults, mergeConfig\(shared, nativeConfig\)\)/);
      assert.ok(config.includes("reportsDirectory: './coverage'"));
      assert.match(config,/root: import.meta.dirname/);
      const manifest=JSON.parse(tree.read('apps/api/package.json'));
      assert.equal(manifest.scripts.test,'vitest run');
      assert.ok(manifest.nx.includedScripts.includes('test'));
      const before=snapshotNxTree(tree);
      await applicationGenerator(tree,options);
      assert.deepEqual(snapshotNxTree(tree),before);
      await assert.rejects(()=>local('./dist/generators/sub-app/generator').default(tree,{name:'other',project:'api'}),/Vitest-selected/);
      for(const value of [{directory:'other',name:'other'},{type:'cjs'}, {minimal:true}, {vitestSharedConfig:'absent.ts'}]) {
        await assert.rejects(()=>applicationGenerator(tree,{...options,...value}));
        assert.deepEqual(snapshotNxTree(tree),before);
      }
    `);
  });
});

describe('Nx Vitest workspace compatibility', () => {
  it('rejects ambiguous ownership and incompatible versions without changing the Tree', () => {
    runApplication(String.raw`
      const versions={'nx':'24.1.1','@nx/vitest':'24.1.1','vitest':'4.1.12','vite':'8.4.1','@vitest/coverage-v8':'4.1.12'};
      local('./dist/utils/installed-nest-package').installedNestPackageResolver=()=> (_,n)=>({version:versions[n]});
      tree.write('package.json',JSON.stringify({name:'root',private:true,workspaces:['apps/*'],devDependencies:{vitest:'^4.1.2',vite:'^8.0.0','@vitest/coverage-v8':'^4.1.2'}}));
      const options={name:'api',directory:'apps/api',unitTestRunner:'vitest',skipInstall:true};
      const rejects=async(pattern)=>{
        const before=snapshotNxTree(tree);
        await assert.rejects(()=>applicationGenerator(tree,options),pattern);
        assert.deepEqual(snapshotNxTree(tree),before);
      };
      const initial=snapshotNxTree(tree);
      await assert.rejects(()=>applicationGenerator(tree,{...options,spec:false}),/needs generated tests/);
      assert.deepEqual(snapshotNxTree(tree),initial);
      tree.write('nx.json',JSON.stringify({plugins:['@nx/vitest','@nx/vitest']}));
      await rejects(/exactly one/);
      tree.write('nx.json',JSON.stringify({plugins:[{plugin:'@nx/vitest',options:{testTargetName:'start:prod'}}]}));
      await rejects(/Competing package script/);
      tree.write('nx.json',JSON.stringify({plugins:['@nx/vitest']}));
      tree.write('vitest.config.ts','export default {test:{env:{POLICY:"strict"}}};');
      await rejects(/vitestSharedConfig/);
      await assert.rejects(()=>applicationGenerator(tree,{...options,vitestSharedConfig:'vitest.config.ts',type:'cjs'}),/TypeScript ESM/);
      tree.write('vitest.config.ts','export default () => ({test:{}});');
      const before=snapshotNxTree(tree);
      await assert.rejects(()=>applicationGenerator(tree,{...options,vitestSharedConfig:'vitest.config.ts'}),/config object/);
      assert.deepEqual(snapshotNxTree(tree),before);
      tree.delete('vitest.config.ts');
      versions['@vitest/coverage-v8']='4.1.10';
      await rejects(/Align workspace Vitest/);
    `);
  });
});

describe('joint workspace ESLint and Vitest selection', () => {
  it.each(['24.1.1', '24.2.1', '24.3.0'])(
    'keeps target owners distinct on generation and repeat, including the Vitest CI target on Nx %s',
    (version) => {
      runApplication(
        `
      const versions = {
        nx: '${version}', '@nx/eslint': '${version}', eslint: '10.17.0',
        '@nx/vitest': '${version}', vitest: '4.1.12', vite: '8.4.1'
      };
      local('./dist/utils/installed-nest-package').installedNestPackageResolver =
        () => (_, name) => versions[name] && {version: versions[name]};
      tree.write('eslint.config.mjs', 'export default []');
      tree.write('package.json', JSON.stringify({
        name: 'root', private: true, workspaces: ['apps/*'],
        devDependencies: {vitest: versions.vitest, vite: versions.vite}
      }));
      function select(lintTarget) {
        tree.write('nx.json', JSON.stringify({plugins: [
          '@anarchitects/nest/plugin',
          {plugin: '@nx/eslint/plugin', options: {targetName: lintTarget}},
          {plugin: '@nx/vitest', options: {testTargetName: 'unit', ciTargetName: 'unit-ci'}}
        ]}));
      }
      const options = {
        name: 'api', directory: 'apps/api', linter: 'eslint', unitTestRunner: 'vitest', skipInstall: true
      };
      async function expectConflict(target) {
        select(target);
        const before = snapshotNxTree(tree);
        await assert.rejects(() => applicationGenerator(tree, options),
          error => error.message.includes('ESLint and Vitest both claim "' + target + '"'));
        assert.deepEqual(snapshotNxTree(tree), before);
      }
      for (const target of ['unit', 'unit-ci', 'unit-ci--src/app.controller.spec.ts']) {
        await expectConflict(target);
      }
      select('quality');
      await applicationGenerator(tree, options);
      const project = JSON.parse(tree.read('apps/api/project.json'));
      assert.equal(project.metadata['@anarchitects/nest'].linter, 'eslint');
      assert.equal(project.metadata['@anarchitects/nest'].vitestTarget, 'unit');
      assert.ok(tree.read('apps/api/vitest.config.ts','utf8').includes("reportsDirectory: './coverage'"));
      const before = snapshotNxTree(tree);
      await applicationGenerator(tree, options);
      assert.deepEqual(snapshotNxTree(tree), before);
      await expectConflict('unit');
    `,
        true
      );
    }
  );

  it('checks the installed host and each selected plugin before staging files', () => {
    runApplication(
      String.raw`
      const versions = { nx: '24.2.1', '@nx/eslint': '24.2.1', '@nx/vitest': '24.2.1' };
      local('./dist/utils/installed-nest-package').installedNestPackageResolver =
        () => (_, name) => versions[name] && {version: versions[name]};
      const before = snapshotNxTree(tree);
      async function reject(options, pattern) {
        await assert.rejects(() => applicationGenerator(tree, {
          name: 'api', directory: 'apps/api', skipInstall: true, ...options
        }), pattern);
        assert.deepEqual(snapshotNxTree(tree), before);
      }
      const lint = {linter:'eslint'};
      const unit = {unitTestRunner:'vitest'};
      for (const nx of ['24.0.7','24.2.1-beta.0','24.3.0-rc.1','25.0.0']) {
        versions.nx = versions['@nx/eslint'] = versions['@nx/vitest'] = nx;
        await reject(lint, /ESLint generator path/);
        await reject(unit, /Nx Vitest selection requires matching/);
      }
      versions.nx = versions['@nx/vitest'] = '24.1.0';
      await reject(unit, /Nx Vitest selection requires matching/);
      versions.nx = '24.2.1';
      versions['@nx/eslint'] = versions['@nx/vitest'] = '24.1.1';
      await reject(lint, /Align @nx\/eslint/);
      await reject(unit, /matching Nx and @nx\/vitest/);
      delete versions['@nx/eslint'];
      delete versions['@nx/vitest'];
      await reject(lint, /@nx\/eslint@24\.2\.1/);
      await reject(unit, /@nx\/vitest@24\.2\.1/);
    `,
      true
    );
  });
});

describe('shared Oxlint application policy', () => {
  it('extends the policy chain while keeping the native typed script and consumer edits', () => {
    runApplication(`
      const read=f=>JSON.parse(tree.read(f,'utf8'));
      const policy={extends:['./tools/rules.jsonc','./tools/base.json']};
      tree.write('.oxlintrc.json',JSON.stringify(policy));
      tree.write('tools/rules.jsonc','/* shared */ {"extends":["./base.json"]}');
      tree.write('tools/base.json','{"rules":{"no-debugger":"error"}}');
      const plugins=[{plugin:'@nx/oxlint',exclude:['apps/**']},{plugin:'@nx/eslint/plugin',options:{targetName:'quality'}}];
      tree.write('nx.json',JSON.stringify({plugins}));
      const options={name:'api',directory:'apps/product/api',linter:'oxlint',skipInstall:true};
      assert.equal(await applicationGenerator(tree,options),undefined);
      const project=read('apps/product/api/project.json');
      const config=read('apps/product/api/.oxlintrc.json');
      const manifest=read('apps/product/api/package.json');
      assert.deepEqual(read('.oxlintrc.json'),policy);
      assert.deepEqual(read('nx.json').plugins,[...plugins,'@anarchitects/nest/plugin']);
      assert.deepEqual(config.extends,['../../../.oxlintrc.json']);
      assert.equal(config.rules['typescript/no-floating-promises'],'error');
      assert.equal(config.env.node,true);
      assert.equal(manifest.scripts.lint,'oxlint --type-aware src/ test/');
      assert.ok(manifest.nx.includedScripts.includes('lint'));
      assert.ok(manifest.devDependencies.oxlint && manifest.devDependencies['oxlint-tsgolint']);
      const lint=project.targets.lint;
      assert.equal(lint.cache,true);
      assert.equal(lint.executor,undefined);
      assert.equal(lint.command,undefined);
      for(const path of ['.oxlintrc.json','tools/rules.jsonc','tools/base.json'])
        assert.equal(lint.inputs.filter(input=>input==='{workspaceRoot}/'+path).length,1);
      assert.deepEqual(project.metadata['@anarchitects/nest'],{linter:'oxlint',oxlintSharedConfig:'.oxlintrc.json'});
      tree.write('apps/product/api/src/main.ts','// user edit');
      const before=snapshotNxTree(tree);
      await applicationGenerator(tree,options);
      for(const changes of [{oxlintSharedConfig:'tools/base.json'},{type:'cjs'}])
        await assert.rejects(()=>applicationGenerator(tree,{...options,...changes}),/same previously selected/);
      assert.deepEqual(snapshotNxTree(tree),before);
      tree.write('tools/base.json','{"extends":["./more.json"]}');
      tree.write('tools/more.json','{}');
      await assert.rejects(()=>applicationGenerator(tree,options),/lint inputs/);
    `);
  });

  it('honors native overrides, a custom CJS policy, spec scope and disabled caching', () => {
    runApplication(`
      tree.write('nx.json','{"targetDefaults":{"lint":{"cache":false}}}');
      tree.write('tools/shared.json','{}');
      const opts={name:'api',type:'cjs',spec:false,oxlintSharedConfig:'tools/shared.json',linter:'oxlint',skipInstall:true};
      await applicationGenerator(tree,opts);
      await applicationGenerator(tree,opts);
      const read=f=>JSON.parse(tree.read(f,'utf8'));
      assert.equal(read('api/project.json').targets.lint.cache,false);
      assert.deepEqual(read('api/.oxlintrc.json').extends,['../tools/shared.json']);
      await applicationGenerator(tree,{...opts,name:'native',linter:'native'});
      assert.equal(read('api/package.json').scripts.lint,read('native/package.json').scripts.lint);
      assert.deepEqual(read('api/package.json').devDependencies,read('native/package.json').devDependencies);
      assert.equal(read('native/.oxlintrc.json').extends,undefined);
      assert.equal(read('native/project.json').targets,undefined);
      await assert.rejects(()=>applicationGenerator(tree,{...opts,name:'native'}),/empty destination/);
    `);
  });

  it('rejects unsafe inputs and competing lint owners without committing any Tree changes', () => {
    runApplication(`
      const opts={name:'api',directory:'apps/api',linter:'oxlint',skipInstall:true};
      const rejects=async(extra,pattern)=>{
        const before=snapshotNxTree(tree),changes=tree.listChanges();
        await assert.rejects(()=>applicationGenerator(tree,{...opts,...extra}),pattern);
        assert.deepEqual(snapshotNxTree(tree),before);
        assert.deepEqual(tree.listChanges(),changes);
      };
      await rejects({},/existing workspace/);
      await rejects({minimal:true},/full TypeScript/);
      await rejects({language:'js'},/full TypeScript/);
      await rejects({oxlintSharedConfig:'policy.json',linter:undefined},/requires/);
      for (const oxlintSharedConfig of ['/abs.json','../escape.json','*.json','node_modules/tool.json'])
        await rejects({oxlintSharedConfig},/workspace|runtime state/);
      for(const config of [[],{extends:['.oxlintrc.json']},{extends:['../escape.json']},{extends:['/outside.json']},
          {extends:'./file.json'},{jsPlugins:['dynamic']},{overrides:[{jsPlugins:['dynamic']}]}]){
        tree.write('.oxlintrc.json',JSON.stringify(config));
        await rejects({},/Oxlint|workspace-relative/);
      }
      tree.write('.oxlintrc.json','{}');
      for(const plugin of ['@nx/oxlint','@nx/eslint/plugin',
        {plugin:'@nx/vitest',options:{ciTargetName:'lint'}},
        {plugin:'@nx/js/typescript',options:{typecheck:{targetName:'lint'}}},
        {plugin:'@anarchitects/nest/plugin',options:{buildTargetName:'lint'}}]){
        tree.write('nx.json',JSON.stringify({plugins:[plugin]}));
        await rejects({},/own "lint"/);
      }
      for(const lint of [{command:'other'},{options:{fix:true}},{configurations:{ci:{args:['--fix']}}}]){
        tree.write('nx.json',JSON.stringify({targetDefaults:{lint}}));
        await rejects({},/own "lint"/);
      }
    `);
  });

  it('composes with explicit Nx Vitest and solution enrollment on generation and repeat', () => {
    runApplication(
      `
      const versions={nx:'24.1.1','@nx/js':'24.1.1','@nx/vitest':'24.1.1',vitest:'4.1.12',vite:'8.4.1'};
      local('./dist/utils/installed-nest-package').installedNestPackageResolver=()=> (_,name)=>({version:versions[name]});
      tree.write('package.json',JSON.stringify({private:true,workspaces:['apps/*'],devDependencies:{vitest:'4.1.12',vite:'8.4.1'}}));
      tree.write('nx.json',JSON.stringify({plugins:['@nx/js/typescript','@nx/vitest']}));
      tree.write('tsconfig.json','{"extends":"./tsconfig.base.json","files":[],"references":[]}');
      tree.write('tsconfig.base.json','{"compilerOptions":{"composite":true}}');
      tree.write('.oxlintrc.json','{}');
      const opts={name:'api',directory:'apps/api',linter:'oxlint',unitTestRunner:'vitest',typescriptProject:'solution',skipInstall:true};
      await applicationGenerator(tree,opts);
      const meta=JSON.parse(tree.read('apps/api/project.json')).metadata['@anarchitects/nest'];
      assert.equal(meta.linter,'oxlint');
      assert.equal(meta.unitTestRunner,'vitest');
      assert.equal(meta.typescriptProject,'solution');
      const before=snapshotNxTree(tree);
      await applicationGenerator(tree,opts);
      await assert.rejects(()=>applicationGenerator(tree,{...opts,linter:'native'}),/fresh destination/);
      assert.deepEqual(snapshotNxTree(tree),before);
    `,
      true
    );
  });
});
