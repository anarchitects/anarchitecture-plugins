import { formatFiles, Tree } from '@nx/devkit';
import { updateRegistration } from '../registration.js';
import type { AddExtensionGeneratorSchema } from './schema.js';

export default async function addExtensionGenerator(
  tree: Tree,
  schema: AddExtensionGeneratorSchema
): Promise<void> {
  const packageName = normalizePackageName(schema.package);
  const shouldUpdateOptional = schema.optional !== undefined;

  updateRegistration(tree, (extensions) => {
    const existingIndex = extensions.findIndex(
      (entry) => entry.package === packageName
    );

    if (existingIndex === -1) {
      extensions.push({
        package: packageName,
        optional: schema.optional ?? true,
      });
    } else if (shouldUpdateOptional) {
      extensions[existingIndex] = {
        ...extensions[existingIndex],
        optional: schema.optional,
      };
    }
  });

  if (!schema.skipFormat) {
    await formatFiles(tree);
  }
}

function normalizePackageName(packageName: string): string {
  if (typeof packageName !== 'string' || packageName.trim().length === 0) {
    throw new Error('Governance extension package must be a non-empty string.');
  }

  return packageName.trim();
}
