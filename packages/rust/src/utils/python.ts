import { readFileSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';
import { parse } from 'smol-toml';
import type { discover } from './discovery';
import { inside, manifestPath, nxRelative } from './options';
import type { Owner } from './targets';

type PythonBinding = NonNullable<ReturnType<typeof discover>[number]['python']>;

function table(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function distribution(root: string, file: string, binding: string) {
  const path = manifestPath(root, file, 'pyproject.toml');
  const pyproject = nxRelative(root, path);
  let data;
  try {
    data = parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(
      `${pyproject}: cannot read Python metadata (${error}). Check the TOML.`
    );
  }
  const { name, version, dynamic } = table(data.project);
  if (
    typeof name !== 'string' ||
    !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i.test(name)
  )
    throw new Error(`${pyproject}: declare a valid Python project.name.`);
  const dynamicVersion = Array.isArray(dynamic) && dynamic.includes('version');
  if (
    dynamicVersion
      ? version !== undefined
      : typeof version !== 'string' || !version.trim()
  )
    throw new Error(
      `${pyproject}: declare project.version or list version in project.dynamic, never both.`
    );

  const maturin = table(table(data.tool).maturin);
  if (
    table(data['build-system'])['build-backend'] !== 'maturin' ||
    (maturin.bindings !== undefined && maturin.bindings !== 'pyo3')
  )
    throw new Error(
      `${pyproject}: python requires the maturin build backend with PyO3 bindings.`
    );
  const moduleName = maturin['module-name'];
  if (
    moduleName !== undefined &&
    (typeof moduleName !== 'string' || !moduleName.trim())
  )
    throw new Error(`${pyproject}: set a nonempty tool.maturin.module-name.`);

  // Maturin paths start at the Python project, unlike plugin options.
  const relative = maturin['manifest-path'] ?? 'Cargo.toml';
  if (
    typeof relative !== 'string' ||
    win32.parse(relative).root ||
    manifestPath(root, join(dirname(pyproject), relative)) !== binding
  )
    throw new Error(
      `${pyproject}: point tool.maturin.manifest-path at ${nxRelative(
        root,
        binding
      )} relative to the Python project.`
    );
  return {
    pyproject,
    name,
    ...(typeof version === 'string' ? { version } : { dynamicVersion: true }),
    ...(typeof moduleName === 'string' && { moduleName }),
  };
}

// A Python host can depend on the semantic library through a shared runtime.
// Follow normal edges only, retaining the actual Cargo graph rather than
// manufacturing a direct edge from the host to a transitive dependency.
export function pythonMetadata(
  root: string,
  { pkg, options, inferred }: PythonBinding,
  ownerAt: (path: string) => Owner | undefined,
  target: string
) {
  const { semanticManifest, pyproject, consumers = [] } = options;
  const selected = semanticManifest && manifestPath(root, semanticManifest);
  const candidates = new Set<string>();
  const pending = new Set([pkg.id]);
  for (const id of pending) {
    for (const dep of inferred.get(id)?.dependencies ?? []) {
      if (!dep.normal || dep.source !== null || dep.name === 'pyo3') continue;
      if (selected) pending.add(dep.id);
      if (!selected || dep.manifest_path === selected)
        candidates.add(dep.manifest_path);
    }
  }
  const [path] = candidates;
  if (
    candidates.size !== 1 ||
    path === pkg.manifest_path ||
    !inside(root, path)
  )
    throw new Error(
      `${nxRelative(
        root,
        pkg.manifest_path
      )}: select one reachable local normal dependency with python.semanticManifest. Include intermediate Cargo members.`
    );
  const manifest = nxRelative(root, path);
  const owner = ownerAt(dirname(manifest));
  if (!owner)
    throw new Error(`Include ${manifest} or declare its explicit Nx project.`);
  return {
    target,
    semantic: { manifest, project: owner.project },
    distribution: distribution(root, pyproject, pkg.manifest_path),
    consumers,
  };
}
