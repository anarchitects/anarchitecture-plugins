import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const { BASE, HEAD, GITHUB_OUTPUT } = process.env;
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: 'utf8' }).trim();

function required() {
  if (
    ![BASE, HEAD].every((sha) => /^[0-9a-f]{40}$/.test(sha)) ||
    run('git', 'rev-parse', 'HEAD') !== HEAD
  )
    return true;
  // Include proof inputs outside the Nx project. The project graph owns
  // package and dependency selection.
  const files = run(
    'git',
    'diff',
    '--name-only',
    '--no-renames',
    BASE,
    HEAD,
    '--',
    'tools/testing/rust-*',
    'tools/testing/select-rust-portability.mjs',
    'tools/testing/package-archive.mjs',
    '.github/workflows/rust-portability.yml',
    'nx.json',
    'package.json',
    'yarn.lock',
    '.yarnrc.yml',
    '.nvmrc'
  );
  if (files) return true;
  const projects = JSON.parse(
    run(
      'yarn',
      'nx',
      'show',
      'projects',
      '--affected',
      '--base=' + BASE,
      '--head=' + HEAD,
      '--json'
    )
  );
  return !Array.isArray(projects) || projects.includes('nx-rust');
}

let selected = true;
try {
  selected = required();
} catch (error) {
  console.warn(
    'Cannot establish affected projects. Running native checks.',
    error.message
  );
}
console.log('Rust native checks required', selected);
if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, 'required=' + selected + '\n');
