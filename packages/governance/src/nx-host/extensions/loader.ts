import {
  GovernanceExtensionRegistrationError,
  type GovernanceLoadedExtension,
} from '../../extensions/runtime.js';
import type { GovernanceExtensionDiagnostic } from '../../extensions/diagnostics.js';

export interface GovernanceExtensionLoadRequest {
  sourceSpecifier: string;
  moduleSpecifier: string;
  options?: Record<string, unknown>;
  optional?: boolean;
}

export interface LoadGovernanceExtensionsOptions {
  loadRequests?: readonly GovernanceExtensionLoadRequest[];
  moduleLoader?: GovernanceExtensionModuleLoader;
}

export type GovernanceExtensionModuleLoader = (
  specifier: string
) => Promise<unknown>;

export async function loadGovernanceExtensions(
  options: LoadGovernanceExtensionsOptions = {}
): Promise<GovernanceLoadedExtension[]> {
  const result = await loadGovernanceExtensionsWithDiagnostics(options);
  return result.extensions;
}

export async function loadGovernanceExtensionsWithDiagnostics(
  options: LoadGovernanceExtensionsOptions = {}
): Promise<{
  extensions: GovernanceLoadedExtension[];
  diagnostics: GovernanceExtensionDiagnostic[];
}> {
  const moduleLoader = options.moduleLoader ?? defaultGovernanceModuleLoader;
  const extensions: GovernanceLoadedExtension[] = [];
  const diagnostics: GovernanceExtensionDiagnostic[] = [];
  const loadRequests = [...(options.loadRequests ?? [])];

  for (const loadRequest of loadRequests) {
    try {
      const loadedModule = await moduleLoader(loadRequest.moduleSpecifier);
      const governanceExtension = readGovernanceExtensionDefinition(
        loadedModule,
        loadRequest
      );

      extensions.push({
        sourceSpecifier: loadRequest.sourceSpecifier,
        moduleSpecifier: loadRequest.moduleSpecifier,
        legacy: false,
        definition: governanceExtension,
      });
      diagnostics.push({
        code: 'governance.extension.loaded',
        severity: 'notice',
        message: `Loaded governance extension from "${loadRequest.moduleSpecifier}".`,
        packageName: loadRequest.sourceSpecifier,
        moduleSpecifier: loadRequest.moduleSpecifier,
        extensionId: governanceExtension.id,
        legacy: false,
      });
    } catch (error) {
      if (isMissingDirectModuleLookup(error, loadRequest.moduleSpecifier)) {
        if (loadRequest.optional) {
          diagnostics.push(
            createMissingExtensionDiagnostic(
              loadRequest,
              'governance.extension.skipped_optional_missing'
            )
          );
          continue;
        }
        diagnostics.push(
          createMissingExtensionDiagnostic(
            loadRequest,
            'governance.extension.missing_required'
          )
        );
        throw new GovernanceExtensionRegistrationError(
          toErrorMessage(error),
          diagnostics
        );
      }

      if (isInvalidGovernanceExtensionDefinitionError(error)) {
        diagnostics.push({
          code: 'governance.extension.invalid_definition',
          severity: 'error',
          message: toErrorMessage(error),
          packageName: loadRequest.sourceSpecifier,
          moduleSpecifier: loadRequest.moduleSpecifier,
          legacy: false,
        });
        throw new GovernanceExtensionRegistrationError(
          toErrorMessage(error),
          diagnostics
        );
      }

      throw error;
    }
  }

  return {
    extensions,
    diagnostics,
  };
}

function createMissingExtensionDiagnostic(
  loadRequest: GovernanceExtensionLoadRequest,
  code:
    | 'governance.extension.skipped_optional_missing'
    | 'governance.extension.missing_required'
): GovernanceExtensionDiagnostic {
  const message =
    code === 'governance.extension.skipped_optional_missing'
      ? `Skipped optional governance extension "${loadRequest.moduleSpecifier}" because the package could not be resolved.`
      : `Required governance extension "${loadRequest.moduleSpecifier}" could not be resolved.`;

  return {
    code,
    severity:
      code === 'governance.extension.missing_required' ? 'error' : 'notice',
    message,
    packageName: loadRequest.sourceSpecifier,
    moduleSpecifier: loadRequest.moduleSpecifier,
    legacy: false,
  };
}

function readGovernanceExtensionDefinition(
  loadedModule: unknown,
  request: GovernanceExtensionLoadRequest
): GovernanceLoadedExtension['definition'] {
  const exports = loadedModule as {
    governanceExtension?: unknown;
    governanceExtensionNx?: unknown;
  };
  // The independently published Nx extension has a distinct named export.
  const governanceExtension =
    exports?.governanceExtension ??
    (request.moduleSpecifier === '@anarchitects/governance-extension-nx'
      ? exports?.governanceExtensionNx
      : undefined);
  if (
    !governanceExtension ||
    typeof governanceExtension !== 'object' ||
    typeof (governanceExtension as GovernanceLoadedExtension['definition'])
      .register !== 'function'
  ) {
    throw new Error(
      'Governance extension module must export a named "governanceExtension" definition.'
    );
  }

  const definition =
    governanceExtension as GovernanceLoadedExtension['definition'];
  if (!request.options) return definition;
  const extensionOptions = Object.freeze({ ...request.options });
  return {
    ...definition,
    register(host) {
      const options = Object.freeze({
        ...host.context.options,
        extensionOptions,
      });
      const context = Object.freeze({ ...host.context, options });
      return definition.register({
        context,
        registerEnricher: host.registerEnricher.bind(host),
        registerRulePack: host.registerRulePack.bind(host),
        registerSignalProvider: host.registerSignalProvider.bind(host),
        registerMetricProvider: host.registerMetricProvider.bind(host),
      });
    },
  };
}

async function defaultGovernanceModuleLoader(
  specifier: string
): Promise<unknown> {
  return import(specifier);
}

function isMissingDirectModuleLookup(
  error: unknown,
  moduleSpecifier: string
): boolean {
  const errorRecord =
    error && typeof error === 'object'
      ? (error as { code?: string; message?: string })
      : undefined;

  const message = errorRecord?.message;
  if (typeof message !== 'string') {
    return false;
  }

  const errorCode = errorRecord?.code;
  if (
    errorCode === 'ERR_MODULE_NOT_FOUND' ||
    errorCode === 'MODULE_NOT_FOUND'
  ) {
    return matchesGovernanceEntrypointLookup(message, moduleSpecifier);
  }

  return (
    message.startsWith('Cannot find module') &&
    matchesGovernanceEntrypointLookup(message, moduleSpecifier)
  );
}

function isInvalidGovernanceExtensionDefinitionError(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message ===
      'Governance extension module must export a named "governanceExtension" definition.'
  );
}

function matchesGovernanceEntrypointLookup(
  message: string,
  moduleSpecifier: string
): boolean {
  const normalizedSpecifier = normalizeLookupTarget(moduleSpecifier);
  const quotedTargets = extractQuotedValues(message);

  return quotedTargets.some((target) =>
    isMatchingGovernanceLookupTarget(target, normalizedSpecifier)
  );
}

function isMatchingGovernanceLookupTarget(
  target: string,
  normalizedSpecifier: string
): boolean {
  const normalizedTarget = normalizeLookupTarget(target);

  return (
    normalizedTarget === normalizedSpecifier ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}.js`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}.mjs`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}.cjs`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}/index.js`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}/index.mjs`) ||
    normalizedTarget.endsWith(`/${normalizedSpecifier}/index.cjs`)
  );
}

function extractQuotedValues(message: string): string[] {
  return [...message.matchAll(/['"]([^'"]+)['"]/g)].map(
    (match) => match[1] ?? ''
  );
}

function normalizeLookupTarget(target: string): string {
  return target
    .replace(/^file:\/\/\/?/, '/')
    .replaceAll('\\', '/')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
