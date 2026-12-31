// SPDX-License-Identifier: MIT
import {
  ensurePackage,
  globAsync,
  readJson,
  readNxJson,
  updateJson,
  type Tree,
} from '@nx/devkit';
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';
import ts = require('typescript');
import { satisfies } from 'semver';
import { treePath } from '../../generation-adapter/tree-snapshot';
import { installedNestPackageResolver } from '../../utils/installed-nest-package';
import {
  matchesScope,
  nestLifecycleTargets,
} from '../../utils/plugin-registration';
import { applicationLintTarget } from './eslint';
import type { ApplicationGeneratorSchema } from './schema';

const supportedNx = '>=24.1.1 <25';
const pluginName = '@nx/vitest';
const verified = {
  vitest: '4.1.12',
  '@vitest/coverage-v8': '4.1.12',
  vite: '8.4.1',
};

function selectedRegistration(tree: Tree, root: string, lintTarget?: string) {
  const nx = readNxJson(tree);
  const registrations = (nx?.plugins ?? [])
    .map((entry) => (typeof entry === 'string' ? { plugin: entry } : entry))
    .filter((entry) => entry.plugin === pluginName);
  if (!registrations.length) return;
  const config = root + '/vitest.config.ts';
  const applicable = registrations.filter(
    (entry) =>
      matchesScope(config, entry.include, true) &&
      !matchesScope(config, entry.exclude, false)
  );
  if (applicable.length !== 1)
    throw new Error(
      'Expected exactly one @nx/vitest registration covering ' + config
    );
  const options = applicable[0].options as
    | { testTargetName?: string; ciTargetName?: string }
    | undefined;
  const target = options?.testTargetName ?? 'test';
  const ciTarget = options?.ciTargetName;
  if (
    lintTarget &&
    (lintTarget === target ||
      lintTarget === ciTarget ||
      (ciTarget && lintTarget.startsWith(ciTarget + '--')))
  ) {
    throw new Error(
      'ESLint and Vitest both claim "' +
        lintTarget +
        '" at ' +
        root +
        '. Give the registrations distinct target names.'
    );
  }
  const defaults = nx?.targetDefaults?.[target];
  if (
    typeof target !== 'string' ||
    !target.trim() ||
    target === options?.ciTargetName ||
    nestLifecycleTargets(nx?.plugins ?? [], root).has(target) ||
    (Array.isArray(defaults) ? defaults : [defaults]).some(
      (d) =>
        d?.executor || d?.command || d?.options?.command || d?.options?.commands
    )
  )
    throw new Error(
      'Conflicting Vitest target owner at ' + root + ': ' + target
    );
  return { target };
}

function exportedConfigObject(source: string) {
  const file = ts.createSourceFile(
    'vitest.config.ts',
    source,
    ts.ScriptTarget.Latest,
    true
  );
  const statement = file.statements.find(ts.isExportAssignment);
  if (!statement) return;
  let value = statement.expression;
  if (ts.isCallExpression(value)) {
    if (
      value.arguments.length !== 1 ||
      value.expression.getText(file) !== 'defineConfig'
    )
      return;
    value = value.arguments[0];
  }
  if (ts.isObjectLiteralExpression(value)) return value;
  return;
}

// A projects-only root config selects suites. Other root settings may be
// consumer policy that the app-local Vitest config would otherwise shadow.
function isProjectList(source: string) {
  const config = exportedConfigObject(source);
  function soleProperty(object: ts.Node | undefined, key: string) {
    if (
      !object ||
      !ts.isObjectLiteralExpression(object) ||
      object.properties.length !== 1
    )
      return;
    const property = object.properties[0];
    if (ts.isPropertyAssignment(property) && property.name.getText() === key)
      return property.initializer;
    return;
  }
  const projects = soleProperty(soleProperty(config, 'test'), 'projects');
  return (
    !!projects &&
    ts.isArrayLiteralExpression(projects) &&
    projects.elements.every(ts.isStringLiteral)
  );
}

function prepareAppManifest(
  tree: Tree,
  root: string,
  target: string,
  versions: typeof verified
) {
  updateJson(tree, root + '/package.json', (app) => {
    if (
      app.type !== 'module' ||
      app.scripts?.test !== 'vitest run' ||
      (target !== 'test' && Object.hasOwn(app.scripts, target))
    )
      throw new Error(
        'Competing package script or unfamiliar native Vitest scaffold at ' +
          root
      );
    if (target === 'test') {
      app.nx ??= {};
      const included: string[] =
        app.nx.includedScripts ?? Object.keys(app.scripts);
      app.nx.includedScripts = included.filter((s) => s !== target);
    }
    for (const [tool, version] of Object.entries(versions)) {
      if (
        app.dependencies?.[tool] ||
        !satisfies(version, app.devDependencies?.[tool] ?? '<0')
      )
        throw new Error(
          'Native app and workspace require incompatible ' + tool + ' versions.'
        );
      app.devDependencies[tool] = version;
    }
    return app;
  });
}

function composeUnitConfig(tree: Tree, root: string, shared?: string) {
  const config = root + '/vitest.config.ts';
  let source = tree.read(config, 'utf8');
  if (
    !source?.includes("root: './'") ||
    !source.includes('export default defineConfig({') ||
    !source.trimEnd().endsWith('});')
  )
    throw new Error('Unrecognized native Vitest unit config at ' + config);
  // Without a reportsDirectory, Nx infers workspace coverage while Vitest
  // writes under the app root. Keep an explicit shared policy authoritative.
  source = source.replace(
    "root: './'",
    shared
      ? 'root: import.meta.dirname'
      : "root: import.meta.dirname,\n    coverage: { reportsDirectory: './coverage' }"
  );
  if (shared) {
    const path = posix.relative(root, shared);
    const specifier = JSON.stringify(
      path.startsWith('../') ? path : './' + path
    );
    source =
      'import shared from ' +
      specifier +
      ";\nimport { mergeConfig } from 'vitest/config';\n" +
      source.replace(
        'export default defineConfig({',
        'const nativeConfig = defineConfig({'
      ) +
      "\nconst defaults = { test: { coverage: { reportsDirectory: './coverage' } } };\n" +
      'export default mergeConfig(defaults, mergeConfig(shared, nativeConfig));\n';
  }
  tree.write(config, source);
}

export async function planApplicationVitest(
  tree: Tree,
  root: string,
  name: string,
  options: ApplicationGeneratorSchema
) {
  if (options.spec === false)
    throw new Error(
      'Nx Vitest needs generated tests. Omit --no-spec or use the native test selection.'
    );
  if (
    !tree.exists('package.json') ||
    !tree.exists('nx.json') ||
    options.type === 'cjs' ||
    options.minimal ||
    (options.language && options.language !== 'ts')
  )
    throw new Error(
      'Nx Vitest selection requires a new independent full TypeScript ESM app.'
    );
  const shared =
    options.vitestSharedConfig && treePath(options.vitestSharedConfig);
  if (
    shared &&
    (!tree.isFile(shared) ||
      !/\.m?[jt]s$/.test(shared) ||
      /[{}*?![\]]/.test(shared))
  )
    throw new Error(
      'Expected an existing workspace-relative Vitest shared config module: ' +
        shared
    );
  if (shared && !exportedConfigObject(tree.read(shared, 'utf8') ?? ''))
    throw new Error(
      'The selected Vitest policy must default-export a config object literal or defineConfig({...}): ' +
        shared
    );
  const installed = installedNestPackageResolver(tree.root);
  const resolveVersion = (name: string) =>
    installed('package.json', name)?.version;
  const nxVersion = resolveVersion('nx');
  const plugin = resolveVersion(pluginName);
  if (
    !nxVersion ||
    !satisfies(nxVersion, supportedNx) ||
    (plugin && plugin !== nxVersion)
  )
    throw new Error(
      'Nx Vitest selection requires matching Nx and @nx/vitest versions in ' +
        supportedNx
    );
  const pkg = readJson(tree, 'package.json');
  const declared = (name: string): string | undefined =>
    pkg.dependencies?.[name] ?? pkg.devDependencies?.[name];
  const pluginRange = declared(pluginName);
  if (pluginRange && (!plugin || !satisfies(plugin, pluginRange)))
    throw new Error(
      'Resolve the declared @nx/vitest version before generating.'
    );
  const registration = selectedRegistration(tree, root);
  if (registration && !plugin)
    throw new Error(
      'Install the registered @nx/vitest integration before generating.'
    );
  if (registration && (!declared('vitest') || !declared('vite')))
    throw new Error(
      'Declare the configured workspace Vitest and Vite versions before reuse.'
    );
  if (registration && !shared) {
    for (let dir = posix.dirname(root); ; dir = posix.dirname(dir)) {
      for (const file of tree.children(dir === '.' ? '' : dir)) {
        if (!/^(?:vitest|vite)\.config\.[cm]?[jt]s$/.test(file)) continue;
        const path = posix.join(dir, file);
        if (!isProjectList(tree.read(path, 'utf8') ?? ''))
          throw new Error(
            'Select the shared Vitest policy with --vitestSharedConfig for workspace config ' +
              path
          );
      }
      if (dir === '.') break;
    }
  }
  if (
    !registration &&
    (
      await globAsync(tree, [
        '**/vitest.config.*',
        '**/vite.config.*',
        '**/vitest.workspace.*',
      ])
    ).length
  )
    throw new Error(
      'Existing Vite or Vitest configuration needs an explicit applicable @nx/vitest registration before setup.'
    );
  if (
    !plugin &&
    (options.skipInstall ||
      (process.env.NX_DRY_RUN && process.env.NX_DRY_RUN !== 'false'))
  )
    throw new Error(
      'Preview and --skipInstall require @nx/vitest@' +
        nxVersion +
        ' installed. Install it first or run normal generation.'
    );

  const versions = { ...verified };
  for (const name of Object.keys(versions) as (keyof typeof versions)[]) {
    const range = declared(name);
    if (!range) continue;
    const version = resolveVersion(name);
    if (
      !version ||
      !satisfies(version, range) ||
      !satisfies(version, name === 'vite' ? '^8.0.0' : '^4.1.2')
    )
      throw new Error(
        'Resolve a compatible workspace ' +
          name +
          ' before selecting Nx Vitest.'
      );
    versions[name] = version;
  }
  if (!declared('vitest') && declared('@vitest/coverage-v8'))
    versions.vitest = versions['@vitest/coverage-v8'];
  if (!declared('@vitest/coverage-v8'))
    versions['@vitest/coverage-v8'] = versions.vitest;
  if (versions.vitest !== versions['@vitest/coverage-v8'])
    throw new Error(
      'Align workspace Vitest and @vitest/coverage-v8 versions before generating.'
    );

  if (tree.children(root).length || tree.isFile(root)) {
    if (options.linter === 'eslint')
      selectedRegistration(tree, root, applicationLintTarget(tree, root));
    const projectFile = root + '/project.json';
    const project = tree.isFile(projectFile) && readJson(tree, projectFile);
    const previous = project?.metadata?.['@anarchitects/nest'];
    const manifestFile = root + '/package.json';
    const manifest = tree.isFile(manifestFile) && readJson(tree, manifestFile);
    const target = registration?.target;
    const configured = target && project?.targets?.[target];
    const exposedScript =
      target &&
      manifest?.scripts?.[target] &&
      (!manifest.nx?.includedScripts ||
        manifest.nx.includedScripts.includes(target));
    if (
      target &&
      project?.name === name &&
      previous?.unitTestRunner === 'vitest' &&
      previous.vitestTarget === target &&
      previous.vitestSharedConfig === shared &&
      previous.linter ===
        (options.linter === 'native' ? undefined : options.linter) &&
      manifest &&
      tree.isFile(root + '/nest-cli.json') &&
      tree.isFile(root + '/vitest.config.ts') &&
      !exposedScript &&
      !configured?.command &&
      !configured?.executor &&
      !configured?.options?.command &&
      !configured?.options?.commands
    )
      return;
    throw new Error(
      'Nx Vitest selection requires an empty destination or the same previously selected app and target owner.'
    );
  }

  return async (staged: Tree) => {
    const target = registration?.target ?? 'test';
    prepareAppManifest(staged, root, target, versions);
    if (!registration) {
      updateJson(staged, 'package.json', (manifest) => {
        manifest.devDependencies ??= {};
        for (const [tool, version] of Object.entries(versions))
          if (!declared(tool)) manifest.devDependencies[tool] = version;
        return manifest;
      });
      if (!plugin) ensurePackage(pluginName, nxVersion);
      const load = createRequire(join(tree.root, 'package.json'));
      const { configurationGenerator } = load('@nx/vitest/generators');
      // Nx defers dependency installation. The enclosing generator returns one
      // callback for tooling and app dependencies after committing the staged Tree.
      await configurationGenerator(staged, {
        project: name,
        uiFramework: 'none',
        testEnvironment: 'node',
        runtimeTsconfigFileName: 'tsconfig.json',
        skipViteConfig: true,
        skipFormat: true,
      });
    }
    const selected = selectedRegistration(
      staged,
      root,
      options.linter === 'eslint'
        ? applicationLintTarget(staged, root)
        : undefined
    );
    if (selected?.target !== target)
      throw new Error(
        'Nx setup did not give the selected Vitest target ownership at ' + root
      );
    composeUnitConfig(staged, root, shared);
    updateJson(staged, root + '/project.json', (project) => {
      project.metadata ??= {};
      project.metadata['@anarchitects/nest'] = {
        ...project.metadata['@anarchitects/nest'],
        unitTestRunner: 'vitest',
        vitestTarget: target,
        ...(shared && { vitestSharedConfig: shared }),
      };
      if (shared) {
        project.targets ??= {};
        project.targets[target] ??= {};
        project.targets[target].inputs = ['...', '{workspaceRoot}/' + shared];
      }
      return project;
    });
    return target;
  };
}
