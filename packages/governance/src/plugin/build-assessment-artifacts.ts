import type {
  GovernanceAssessment,
  GovernanceCapability,
  GovernanceDiagnostic,
  GovernanceExceptionApplicationResult,
  GovernanceSignal,
  GovernanceWorkspaceAdapterResult,
} from '@anarchitects/governance-core';
import type { GovernanceExtensionDiagnostic } from '../extensions/diagnostics.js';
import type { GovernanceProfileRuntimeConfig } from '../profile/runtime-profile.js';
import type {
  ConformanceSnapshot,
  NativeConformanceResult,
} from '../conformance-adapter/conformance-adapter.js';

export interface GovernanceAssessmentArtifacts {
  nativeConformance?: NativeConformanceResult &
    Pick<ConformanceSnapshot, 'source' | 'findings'>;
  assessment: GovernanceAssessment;
  signals: GovernanceSignal[];
  exceptionApplication: GovernanceExceptionApplicationResult;
  extensionDiagnostics: GovernanceExtensionDiagnostic[];
  adapterResult?: GovernanceWorkspaceAdapterResult;
  capabilities?: GovernanceCapability[];
  diagnostics?: GovernanceDiagnostic[];
  runtimeConfig?: GovernanceProfileRuntimeConfig;
}
