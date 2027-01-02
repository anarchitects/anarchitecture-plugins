import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  AllowedLayerDependencies,
  GovernanceException,
  GovernanceProfile,
  GovernanceRuleConfig,
  HealthStatusThresholds,
  Measurement,
  ProfileOverrides,
  normalizeGovernanceException,
} from '@anarchitects/governance-core';
import {
  GovernanceBoundaryPolicySource,
  GovernanceProfileFile,
  GovernanceLegacyProfileComposition,
  GovernanceProfileRuntimeConfig,
  GovernanceProfileRendererId,
  GOVERNANCE_DEFAULT_ESLINT_HELPER_PATH,
  GOVERNANCE_DEFAULT_PROFILE_NAME,
  GOVERNANCE_LEGACY_PROFILE_NAME,
  resolveGovernanceProfilePath,
} from './runtime-profile.js';
import { resolveBuiltInGovernanceProfile } from '../presets/registry.js';

const LEGACY_PROFILE_METRIC_KEY_MAP = {
  architecturalEntropyWeight: 'architectural-entropy',
  dependencyComplexityWeight: 'dependency-complexity',
  domainIntegrityWeight: 'domain-integrity',
  ownershipCoverageWeight: 'ownership-coverage',
  documentationCompletenessWeight: 'documentation-completeness',
  layerIntegrityWeight: 'layer-integrity',
} as const;

const SUPPORTED_PROFILE_RENDERERS = [
  'cli',
  'json',
  'governance-graph',
  'management-report',
  'ai-handoff',
] as const satisfies GovernanceProfileRendererId[];

const DEFAULT_BOUNDARY_POLICY_SOURCE: GovernanceBoundaryPolicySource =
  'profile';

export interface ResolvedProfileOverrides extends ProfileOverrides {
  boundaryPolicySource: GovernanceBoundaryPolicySource;
  runtimeConfig: GovernanceProfileRuntimeConfig;
  exceptions: GovernanceException[];
  eslintHelperPath: string;
  runtimeWarnings: string[];
}

export async function loadProfileOverrides(
  workspaceRoot: string,
  profileName: string
): Promise<ResolvedProfileOverrides> {
  const builtInProfile = resolveBuiltInGovernanceProfile(profileName);
  const filePath =
    resolveExistingProfilePath(workspaceRoot, profileName) ??
    resolveGovernanceProfilePath(workspaceRoot, profileName);

  if (!existsSync(filePath)) {
    return buildDefaultResolvedOverrides(builtInProfile);
  }

  const raw = JSON.parse(
    readFileSync(filePath, 'utf8')
  ) as GovernanceProfileFile & {
    allowedLayerDependencies?: unknown;
    exceptions?: unknown;
    rules?: unknown;
  };
  const layers =
    raw.layers && raw.layers.length > 0 ? raw.layers : builtInProfile.layers;

  const boundaryPolicySource =
    raw.boundaryPolicySource ?? DEFAULT_BOUNDARY_POLICY_SOURCE;
  const eslintHelperPath =
    raw.eslint?.helperPath ?? GOVERNANCE_DEFAULT_ESLINT_HELPER_PATH;

  const eslintAllowedDependencies =
    boundaryPolicySource === 'eslint'
      ? await loadAllowedDomainDependenciesFromEslint(
          workspaceRoot,
          eslintHelperPath
        )
      : undefined;

  const runtimeWarnings =
    boundaryPolicySource === 'eslint'
      ? [
          `Boundary policy source is ESLint constraints (${eslintHelperPath}). Profile allowedDomainDependencies is treated as fallback.`,
        ]
      : [];

  const exceptions = normalizeProfileExceptions(raw.exceptions, filePath);
  const runtimeConfig = normalizeProfileRuntimeConfig(
    raw.runtime,
    raw.composition,
    filePath
  );
  const allowedLayerDependencies = normalizeAllowedLayerDependencies(
    raw.allowedLayerDependencies,
    layers,
    filePath
  );

  return {
    boundaryPolicySource,
    layers,
    allowedLayerDependencies,
    allowedDomainDependencies: {
      ...builtInProfile.allowedDomainDependencies,
      ...(eslintAllowedDependencies ?? {}),
      ...(raw.allowedDomainDependencies ?? {}),
    },
    ownership: {
      ...builtInProfile.ownership,
      ...(raw.ownership ?? {}),
    },
    rules: normalizeRuleConfigs(raw.rules),
    health: {
      statusThresholds: normalizeHealthStatusThresholds(
        raw.health?.statusThresholds,
        builtInProfile
      ),
    },
    metrics: {
      ...builtInProfile.metrics,
      ...normalizeMetricWeights(raw.metrics),
    },
    runtimeConfig: runtimeConfig.config,
    exceptions,
    eslintHelperPath,
    nodeOverrides: raw.nodeOverrides ?? {},
    runtimeWarnings: [...runtimeWarnings, ...runtimeConfig.warnings],
  };
}

function resolveExistingProfilePath(
  workspaceRoot: string,
  profileName: string
): string | null {
  for (const candidate of resolveProfileAliasCandidates(profileName)) {
    const filePath = resolveGovernanceProfilePath(workspaceRoot, candidate);

    if (existsSync(filePath)) {
      return filePath;
    }
  }

  return null;
}

function resolveProfileAliasCandidates(profileName: string): string[] {
  if (profileName === GOVERNANCE_DEFAULT_PROFILE_NAME) {
    return [GOVERNANCE_DEFAULT_PROFILE_NAME, GOVERNANCE_LEGACY_PROFILE_NAME];
  }

  if (profileName === GOVERNANCE_LEGACY_PROFILE_NAME) {
    return [GOVERNANCE_LEGACY_PROFILE_NAME, GOVERNANCE_DEFAULT_PROFILE_NAME];
  }

  return [profileName];
}

function buildDefaultResolvedOverrides(
  profile: GovernanceProfile
): ResolvedProfileOverrides {
  return {
    boundaryPolicySource: DEFAULT_BOUNDARY_POLICY_SOURCE,
    layers: profile.layers,
    allowedLayerDependencies: profile.allowedLayerDependencies,
    allowedDomainDependencies: profile.allowedDomainDependencies,
    ownership: profile.ownership,
    rules: profile.rules,
    health: profile.health,
    metrics: profile.metrics,
    runtimeConfig: {},
    exceptions: [],
    eslintHelperPath: GOVERNANCE_DEFAULT_ESLINT_HELPER_PATH,
    nodeOverrides: {},
    runtimeWarnings: [],
  };
}

function normalizeProfileRuntimeConfig(
  rawRuntime: unknown,
  rawComposition: unknown,
  filePath: string
): {
  config: GovernanceProfileRuntimeConfig;
  warnings: string[];
} {
  const warnings: string[] = [];
  const runtimeConfig =
    rawRuntime === undefined
      ? {}
      : normalizeRuntimeConfigObject(rawRuntime, filePath, 'runtime');

  if (rawComposition === undefined) {
    return {
      config: runtimeConfig,
      warnings,
    };
  }

  const legacyComposition = normalizeLegacyProfileComposition(
    rawComposition,
    filePath
  );

  if (
    legacyComposition.extensions !== undefined ||
    legacyComposition.legacyPluginProbing !== undefined
  ) {
    warnings.push(
      `Governance profile at ${filePath} contains deprecated composition-based extension activation. Move extensions into the Governance plugin options.extensions in nx.json and remove legacyPluginProbing. Profile-level extension loading is ignored.`
    );
  }

  if (
    runtimeConfig.renderers === undefined &&
    legacyComposition.renderers !== undefined
  ) {
    runtimeConfig.renderers = legacyComposition.renderers;
    warnings.push(
      `Governance profile at ${filePath} uses deprecated composition.renderers. Move renderer defaults under runtime.renderers.`
    );
  } else if (
    rawRuntime !== undefined &&
    legacyComposition.renderers !== undefined
  ) {
    warnings.push(
      `Governance profile at ${filePath} defines both runtime.renderers and deprecated composition.renderers. runtime.renderers takes precedence.`
    );
  }

  if (
    runtimeConfig.settings === undefined &&
    legacyComposition.settings !== undefined
  ) {
    runtimeConfig.settings = legacyComposition.settings;
    warnings.push(
      `Governance profile at ${filePath} uses deprecated composition.settings. Move host runtime settings under runtime.settings.`
    );
  } else if (
    rawRuntime !== undefined &&
    legacyComposition.settings !== undefined
  ) {
    warnings.push(
      `Governance profile at ${filePath} defines both runtime.settings and deprecated composition.settings. runtime.settings takes precedence.`
    );
  }

  return {
    config: runtimeConfig,
    warnings,
  };
}

function normalizeRuntimeConfigObject(
  raw: unknown,
  filePath: string,
  pathLabel: 'runtime' | 'composition'
): GovernanceProfileRuntimeConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(
      `Governance profile at ${filePath} has invalid ${pathLabel}: expected an object.`
    );
  }

  const candidate = raw as Record<string, unknown>;
  const runtimeConfig: GovernanceProfileRuntimeConfig = {};

  if (candidate.renderers !== undefined) {
    runtimeConfig.renderers = normalizeProfileRuntimeRenderers(
      candidate.renderers,
      filePath,
      pathLabel
    );
  }

  if (candidate.settings !== undefined) {
    if (
      !candidate.settings ||
      typeof candidate.settings !== 'object' ||
      Array.isArray(candidate.settings)
    ) {
      throw new Error(
        `Governance profile at ${filePath} has invalid ${pathLabel}.settings: expected an object.`
      );
    }

    runtimeConfig.settings = {
      ...(candidate.settings as Record<string, unknown>),
    };
  }

  return runtimeConfig;
}

function normalizeLegacyProfileComposition(
  raw: unknown,
  filePath: string
): GovernanceLegacyProfileComposition {
  const candidate = raw as Record<string, unknown>;
  const legacyComposition = normalizeRuntimeConfigObject(
    raw,
    filePath,
    'composition'
  ) as GovernanceLegacyProfileComposition;

  if (candidate.legacyPluginProbing !== undefined) {
    if (typeof candidate.legacyPluginProbing !== 'boolean') {
      throw new Error(
        `Governance profile at ${filePath} has invalid composition.legacyPluginProbing: expected a boolean.`
      );
    }

    legacyComposition.legacyPluginProbing = candidate.legacyPluginProbing;
  }

  if (candidate.extensions !== undefined) {
    legacyComposition.extensions = normalizeProfileCompositionExtensions(
      candidate.extensions,
      filePath
    );
  }

  return legacyComposition;
}

function normalizeProfileCompositionExtensions(
  raw: unknown,
  filePath: string
): GovernanceLegacyProfileComposition['extensions'] {
  if (!Array.isArray(raw)) {
    throw new Error(
      `Governance profile at ${filePath} has invalid composition.extensions: expected an array.`
    );
  }

  const seenPackages = new Set<string>();
  return raw.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(
        `Governance profile at ${filePath} has invalid composition.extensions[${index}]: expected an object.`
      );
    }

    const candidate = entry as Record<string, unknown>;
    const packageName = candidate.package;
    if (typeof packageName !== 'string' || packageName.trim().length === 0) {
      throw new Error(
        `Governance profile at ${filePath} has invalid composition.extensions[${index}].package: expected a non-empty string.`
      );
    }

    if (seenPackages.has(packageName)) {
      throw new Error(
        `Governance profile at ${filePath} has duplicate composition extension package "${packageName}".`
      );
    }
    seenPackages.add(packageName);

    const optional = candidate.optional;
    if (optional !== undefined && typeof optional !== 'boolean') {
      throw new Error(
        `Governance profile at ${filePath} has invalid composition.extensions[${index}].optional: expected a boolean.`
      );
    }

    const options = candidate.options;
    if (
      options !== undefined &&
      (!options || typeof options !== 'object' || Array.isArray(options))
    ) {
      throw new Error(
        `Governance profile at ${filePath} has invalid composition.extensions[${index}].options: expected an object.`
      );
    }

    return {
      package: packageName,
      ...(optional !== undefined ? { optional } : {}),
      ...(options !== undefined
        ? { options: { ...(options as Record<string, unknown>) } }
        : {}),
    };
  });
}

function normalizeProfileRuntimeRenderers(
  raw: unknown,
  filePath: string,
  pathLabel: 'runtime' | 'composition'
): GovernanceProfileRuntimeConfig['renderers'] {
  if (!Array.isArray(raw)) {
    throw new Error(
      `Governance profile at ${filePath} has invalid ${pathLabel}.renderers: expected an array.`
    );
  }

  const supportedRenderers = new Set<string>(SUPPORTED_PROFILE_RENDERERS);
  const seenRenderers = new Set<string>();

  return raw.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(
        `Governance profile at ${filePath} has invalid ${pathLabel}.renderers[${index}]: expected an object.`
      );
    }

    const candidate = entry as Record<string, unknown>;
    const id = candidate.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new Error(
        `Governance profile at ${filePath} has invalid ${pathLabel}.renderers[${index}].id: expected a non-empty string.`
      );
    }

    if (!supportedRenderers.has(id)) {
      throw new Error(
        `Governance profile at ${filePath} has unknown ${pathLabel} renderer "${id}".`
      );
    }

    if (seenRenderers.has(id)) {
      throw new Error(
        `Governance profile at ${filePath} has duplicate ${pathLabel} renderer "${id}".`
      );
    }
    seenRenderers.add(id);

    const enabled = candidate.enabled;
    if (enabled !== undefined && typeof enabled !== 'boolean') {
      throw new Error(
        `Governance profile at ${filePath} has invalid ${pathLabel}.renderers[${index}].enabled: expected a boolean.`
      );
    }

    const options = candidate.options;
    if (
      options !== undefined &&
      (!options || typeof options !== 'object' || Array.isArray(options))
    ) {
      throw new Error(
        `Governance profile at ${filePath} has invalid ${pathLabel}.renderers[${index}].options: expected an object.`
      );
    }

    return {
      id: id as GovernanceProfileRendererId,
      ...(enabled !== undefined ? { enabled } : {}),
      ...(options !== undefined
        ? { options: { ...(options as Record<string, unknown>) } }
        : {}),
    };
  });
}

function normalizeRuleConfigs(
  raw: unknown
): Record<string, GovernanceRuleConfig> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }

  const normalizedEntries = Object.entries(raw).flatMap(([ruleId, value]) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return [];
    }

    const candidate = value as Record<string, unknown>;
    const config: GovernanceRuleConfig = {
      ...(typeof candidate.enabled === 'boolean'
        ? { enabled: candidate.enabled }
        : {}),
      ...(candidate.severity === 'error' ||
      candidate.severity === 'warning' ||
      candidate.severity === 'info'
        ? { severity: candidate.severity }
        : {}),
      ...(candidate.options !== undefined
        ? { options: candidate.options }
        : {}),
    };

    return [[ruleId, config] as const];
  });

  return normalizedEntries.length > 0
    ? Object.fromEntries(normalizedEntries)
    : undefined;
}

function normalizeMetricWeights(
  raw: Partial<Record<string, number>> | undefined
): Record<Measurement['id'], number> {
  if (!raw) {
    return {};
  }

  const normalized: Record<string, number> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      continue;
    }

    const normalizedKey =
      LEGACY_PROFILE_METRIC_KEY_MAP[
        key as keyof typeof LEGACY_PROFILE_METRIC_KEY_MAP
      ] ?? key;

    normalized[normalizedKey] = value;
  }

  return normalized;
}

function normalizeAllowedLayerDependencies(
  raw: unknown,
  layers: string[],
  filePath: string
): AllowedLayerDependencies | undefined {
  if (raw === undefined) {
    return undefined;
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(
      `Governance profile at ${filePath} has invalid allowedLayerDependencies: expected an object.`
    );
  }

  const declaredLayers = new Set(layers);
  const candidates = raw as Record<string, unknown>;

  for (const sourceLayer of Object.keys(candidates)) {
    if (!declaredLayers.has(sourceLayer)) {
      throw new Error(
        `Governance profile at ${filePath} has invalid allowedLayerDependencies source layer "${sourceLayer}": layer is not declared in layers.`
      );
    }
  }

  const normalized: AllowedLayerDependencies = {};

  for (const sourceLayer of layers) {
    if (!Object.prototype.hasOwnProperty.call(candidates, sourceLayer)) {
      continue;
    }

    const rawTargets = candidates[sourceLayer];

    if (!Array.isArray(rawTargets)) {
      throw new Error(
        `Governance profile at ${filePath} has invalid allowedLayerDependencies target list for source layer "${sourceLayer}": expected an array.`
      );
    }

    const targetSet = new Set<string>();

    for (const targetLayer of rawTargets) {
      if (typeof targetLayer !== 'string') {
        throw new Error(
          `Governance profile at ${filePath} has invalid allowedLayerDependencies target entry for source layer "${sourceLayer}": expected a layer name string.`
        );
      }

      if (!declaredLayers.has(targetLayer)) {
        throw new Error(
          `Governance profile at ${filePath} has invalid allowedLayerDependencies target layer "${targetLayer}" for source layer "${sourceLayer}": layer is not declared in layers.`
        );
      }

      targetSet.add(targetLayer);
    }

    normalized[sourceLayer] = layers.filter((layer) => targetSet.has(layer));
  }

  return normalized;
}

async function loadAllowedDomainDependenciesFromEslint(
  workspaceRoot: string,
  helperPath: string
): Promise<Record<string, string[]> | undefined> {
  const resolvedHelperPath = join(workspaceRoot, helperPath);

  if (!existsSync(resolvedHelperPath)) {
    return undefined;
  }

  try {
    const moduleUrl = pathToFileURL(resolvedHelperPath).href;
    const mod = (await import(moduleUrl)) as {
      governanceDepConstraints?: unknown;
      default?: {
        governanceDepConstraints?: unknown;
      };
    };
    const governanceDepConstraints = Array.isArray(mod.governanceDepConstraints)
      ? mod.governanceDepConstraints
      : Array.isArray(mod.default?.governanceDepConstraints)
      ? mod.default.governanceDepConstraints
      : undefined;

    if (!Array.isArray(governanceDepConstraints)) {
      const parsedConstraints = readGovernanceDepConstraintsFromSource(
        readFileSync(resolvedHelperPath, 'utf8')
      );

      if (!Array.isArray(parsedConstraints)) {
        return undefined;
      }

      return depConstraintsToAllowedDomainDependencies(parsedConstraints);
    }

    return depConstraintsToAllowedDomainDependencies(governanceDepConstraints);
  } catch {
    const parsedConstraints = readGovernanceDepConstraintsFromSource(
      readFileSync(resolvedHelperPath, 'utf8')
    );

    if (!Array.isArray(parsedConstraints)) {
      return undefined;
    }

    return depConstraintsToAllowedDomainDependencies(parsedConstraints);
  }
}

function readGovernanceDepConstraintsFromSource(
  helperSource: string
): unknown[] | undefined {
  try {
    const evaluationResult = Function(
      `"use strict";
const exports = {};
${helperSource
  .replace(
    /export\s+const\s+governanceDepConstraints\s*=/g,
    'const governanceDepConstraints ='
  )
  .replace(/export\s+default\s+/g, 'const __governanceDefaultExport = ')}
return {
  governanceDepConstraints:
    typeof governanceDepConstraints !== 'undefined'
      ? governanceDepConstraints
      : undefined,
  default:
    typeof __governanceDefaultExport !== 'undefined'
      ? __governanceDefaultExport
      : undefined,
};
`
    )() as {
      governanceDepConstraints?: unknown;
      default?: {
        governanceDepConstraints?: unknown;
      };
    };

    return Array.isArray(evaluationResult.governanceDepConstraints)
      ? evaluationResult.governanceDepConstraints
      : Array.isArray(evaluationResult.default?.governanceDepConstraints)
      ? evaluationResult.default.governanceDepConstraints
      : undefined;
  } catch {
    return undefined;
  }
}

function depConstraintsToAllowedDomainDependencies(
  depConstraints: unknown[]
): Record<string, string[]> {
  const mapped: Record<string, string[]> = {};

  for (const constraint of depConstraints) {
    if (!constraint || typeof constraint !== 'object') {
      continue;
    }

    const sourceTag = (constraint as { sourceTag?: unknown }).sourceTag;
    const allowed =
      (constraint as { onlyDependOnLibsWithTags?: unknown })
        .onlyDependOnLibsWithTags ?? [];

    if (typeof sourceTag !== 'string' || !sourceTag.startsWith('domain:')) {
      continue;
    }

    if (!Array.isArray(allowed)) {
      continue;
    }

    const sourceDomain = sourceTag.replace(/^domain:/, '');
    const targetDomains = allowed
      .filter((tag): tag is string => typeof tag === 'string')
      .filter((tag) => tag.startsWith('domain:'))
      .map((tag) => tag.replace(/^domain:/, ''));

    mapped[sourceDomain] = Array.from(new Set(targetDomains)).sort();
  }

  return mapped;
}

function normalizeHealthStatusThresholds(
  rawThresholds: Partial<HealthStatusThresholds> | undefined,
  profile: GovernanceProfile
): HealthStatusThresholds {
  const goodMinScore = normalizeThresholdValue(
    rawThresholds?.goodMinScore,
    profile.health.statusThresholds.goodMinScore
  );
  const warningMinScore = normalizeThresholdValue(
    rawThresholds?.warningMinScore,
    profile.health.statusThresholds.warningMinScore
  );

  if (goodMinScore <= warningMinScore) {
    return profile.health.statusThresholds;
  }

  return {
    goodMinScore,
    warningMinScore,
  };
}

function normalizeThresholdValue(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(0, Math.min(100, value));
}

function normalizeProfileExceptions(
  raw: unknown,
  filePath: string
): GovernanceException[] {
  if (raw === undefined) {
    return [];
  }

  if (!Array.isArray(raw)) {
    throw new Error(
      `Governance profile at ${filePath} has invalid exceptions: expected an array.`
    );
  }

  const normalized = raw.map((entry, index) =>
    normalizeProfileExceptionEntry(entry, index, filePath)
  );
  const ids = new Set<string>();

  for (const exception of normalized) {
    if (ids.has(exception.id)) {
      throw new Error(
        `Governance profile at ${filePath} has duplicate exception id "${exception.id}".`
      );
    }

    ids.add(exception.id);
  }

  return normalized.sort((left, right) => left.id.localeCompare(right.id));
}

function normalizeProfileExceptionEntry(
  entry: unknown,
  index: number,
  filePath: string
): GovernanceException {
  if (!entry || typeof entry !== 'object') {
    throw new Error(
      `Governance profile at ${filePath} has invalid exception at index ${index}: expected an object.`
    );
  }

  const candidate = entry as Partial<GovernanceException>;
  const candidateId =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id.trim()
      : `#${index}`;

  try {
    return normalizeGovernanceException(candidate as GovernanceException);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unknown exception error.';

    throw new Error(
      `Governance profile at ${filePath} has invalid exception "${candidateId}" at index ${index}: ${message}`
    );
  }
}
