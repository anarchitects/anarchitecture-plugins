// SPDX-License-Identifier: MIT
import type { HttpPlatform } from '../../utils/http-platform';
/** Native application options; defaults and validation belong to Nest's schema. */
export interface ApplicationGeneratorSchema {
  /** Explicit HTTP adapter overlay; omission retains native Nest behavior. */
  platform?: HttpPlatform;
  typescriptProject?: 'standalone' | 'solution';
  e2eProject?: 'native' | 'separate';
  e2eDirectory?: string;
  e2eCi?: boolean;
  e2eTestRunner?: 'vitest' | 'jest';
  unitTestRunner?: 'native' | 'vitest';
  vitestSharedConfig?: string;
  linter?: 'native' | 'eslint' | 'oxlint';
  oxlintSharedConfig?: string;
  skipInstall?: boolean;
  name: string | number;
  directory?: string;
  author?: string;
  description?: string;
  strict?: boolean;
  version?: string;
  type?: 'esm' | 'cjs';
  language?: string;
  packageManager?: string;
  dependencies?: string;
  devDependencies?: string;
  /** Native documentation metadata only. No agent skills are installed. */
  skills?: ('all' | 'agents' | 'claude' | 'cursor')[];
  spec?: boolean;
  specFileSuffix?: string;
  format?: boolean;
  observe?: boolean;
  minimal?: boolean;
}
