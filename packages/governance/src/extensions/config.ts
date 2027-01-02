export interface GovernanceExtensionRegistration {
  package: string;
  optional?: boolean;
  options?: Record<string, unknown>;
}

export interface GovernanceExtensionConfig {
  extensions: GovernanceExtensionRegistration[];
}

export interface GovernanceExtensionConfigInput {
  extensions?: unknown;
}

export type GovernanceExtensionConfigDiagnosticCode =
  | 'invalid-extensions'
  | 'invalid-extension-entry'
  | 'invalid-extension-package'
  | 'invalid-extension-optional'
  | 'invalid-extension-options'
  | 'duplicate-extension-package';

export interface GovernanceExtensionConfigDiagnostic {
  code: GovernanceExtensionConfigDiagnosticCode;
  path: string;
  message: string;
}

export interface GovernanceExtensionConfigParseResult {
  config?: GovernanceExtensionConfig;
  diagnostics: GovernanceExtensionConfigDiagnostic[];
}

export function validateGovernanceExtensionConfig(
  input: GovernanceExtensionConfigInput = {},
  location = 'governance'
): GovernanceExtensionConfigParseResult {
  const diagnostics: GovernanceExtensionConfigDiagnostic[] = [];
  const extensions = input.extensions;
  if (extensions === undefined) {
    return { diagnostics, config: { extensions: [] } };
  }

  if (!Array.isArray(extensions)) {
    diagnostics.push({
      code: 'invalid-extensions',
      path: `${location}.extensions`,
      message: `Invalid governance extension config: ${location}.extensions must be an array.`,
    });

    return {
      diagnostics,
    };
  }

  const registrations: GovernanceExtensionRegistration[] = [];
  const seenPackages = new Set<string>();

  for (const [index, entry] of extensions.entries()) {
    const parsedRegistration = parseRegistration(entry, index, location);

    if ('diagnostic' in parsedRegistration) {
      diagnostics.push(parsedRegistration.diagnostic);
      continue;
    }

    if (seenPackages.has(parsedRegistration.registration.package)) {
      diagnostics.push({
        code: 'duplicate-extension-package',
        path: `${location}.extensions[${index}].package`,
        message: `Invalid governance extension config: duplicate extension package "${parsedRegistration.registration.package}" is not allowed.`,
      });
      continue;
    }

    seenPackages.add(parsedRegistration.registration.package);
    registrations.push(parsedRegistration.registration);
  }

  if (diagnostics.length > 0) {
    return {
      diagnostics,
    };
  }

  return {
    diagnostics: [],
    config: {
      extensions: registrations,
    },
  };
}

export function parseGovernanceExtensionConfig(
  input: GovernanceExtensionConfigInput = {},
  location = 'governance'
): GovernanceExtensionConfig {
  const result = validateGovernanceExtensionConfig(input, location);
  const diagnostic = result.diagnostics[0];

  if (diagnostic) {
    throw new Error(diagnostic.message);
  }

  return result.config ?? { extensions: [] };
}

function parseRegistration(
  entry: unknown,
  index: number,
  location: string
):
  | {
      registration: GovernanceExtensionRegistration;
    }
  | {
      diagnostic: GovernanceExtensionConfigDiagnostic;
    } {
  const record = asRecord(entry);

  if (!record) {
    return {
      diagnostic: {
        code: 'invalid-extension-entry',
        path: `${location}.extensions[${index}]`,
        message: `Invalid governance extension config: ${location}.extensions[${index}] must be an object.`,
      },
    };
  }

  const extras = Object.keys(record).filter(
    (key) => !['package', 'optional', 'options'].includes(key)
  );
  if (extras.length) {
    return {
      diagnostic: {
        code: 'invalid-extension-entry',
        path: `${location}.extensions[${index}]`,
        message: `Invalid governance extension config: ${location}.extensions[${index}] has unsupported fields: ${extras.join(
          ', '
        )}.`,
      },
    };
  }

  const packageName = record.package;
  if (typeof packageName !== 'string' || packageName.trim().length === 0) {
    return {
      diagnostic: {
        code: 'invalid-extension-package',
        path: `${location}.extensions[${index}].package`,
        message: `Invalid governance extension config: ${location}.extensions[${index}].package must be a non-empty string.`,
      },
    };
  }

  const optional = record.optional;
  if (optional !== undefined && typeof optional !== 'boolean') {
    return {
      diagnostic: {
        code: 'invalid-extension-optional',
        path: `${location}.extensions[${index}].optional`,
        message: `Invalid governance extension config: ${location}.extensions[${index}].optional must be a boolean when provided.`,
      },
    };
  }

  const registration: GovernanceExtensionRegistration = {
    package: packageName.trim(),
  };

  if (optional !== undefined) {
    registration.optional = optional;
  }

  if (record.options !== undefined) {
    const parsedOptions = asRecord(record.options);
    if (!parsedOptions) {
      return {
        diagnostic: {
          code: 'invalid-extension-options',
          path: `${location}.extensions[${index}].options`,
          message: `Invalid governance extension config: ${location}.extensions[${index}].options must be an object when provided.`,
        },
      };
    }

    registration.options = { ...parsedOptions };
  }

  return {
    registration,
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
