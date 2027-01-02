import type { GovernanceExtensionHostContext } from '../../extensions/contracts.js';
import {
  type GovernanceExtensionRegistry,
  type GovernanceExtensionRegistrationResult,
  registerLoadedGovernanceExtensionsWithDiagnostics,
} from '../../extensions/runtime.js';
import {
  type GovernanceExtensionLoadRequest,
  type GovernanceExtensionModuleLoader,
  loadGovernanceExtensionsWithDiagnostics,
} from './loader.js';
import {
  loadGovernanceExtensionConfig,
  type LoadGovernanceExtensionConfigOptions,
} from './config.js';

export interface DiscoverGovernanceExtensionsOptions
  extends LoadGovernanceExtensionConfigOptions {
  moduleLoader?: GovernanceExtensionModuleLoader;
}

export type RegisterGovernanceExtensionsOptions =
  DiscoverGovernanceExtensionsOptions;

export async function registerNxGovernanceExtensions(
  context: GovernanceExtensionHostContext,
  options: RegisterGovernanceExtensionsOptions = {}
): Promise<GovernanceExtensionRegistry> {
  const result = await registerNxGovernanceExtensionsWithDiagnostics(
    context,
    options
  );
  return result.registry;
}

export async function registerNxGovernanceExtensionsWithDiagnostics(
  context: GovernanceExtensionHostContext,
  options: RegisterGovernanceExtensionsOptions = {}
): Promise<GovernanceExtensionRegistrationResult> {
  const loadRequests = await discoverNxGovernanceExtensionLoadRequests(options);
  const { extensions, diagnostics } =
    await loadGovernanceExtensionsWithDiagnostics({
      loadRequests,
      moduleLoader: options.moduleLoader,
    });
  return registerLoadedGovernanceExtensionsWithDiagnostics(
    context,
    extensions,
    { diagnostics }
  );
}

export async function discoverNxGovernanceExtensionLoadRequests(
  options: DiscoverGovernanceExtensionsOptions = {}
): Promise<GovernanceExtensionLoadRequest[]> {
  return loadGovernanceExtensionConfig(options).extensions.map(
    (registration) => ({
      sourceSpecifier: registration.package,
      moduleSpecifier: registration.package,
      optional: registration.optional ?? false,
      options: registration.options,
    })
  );
}
