import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { list } from 'tar';

// The standard Windows Node installation ships npm.cmd. Invoke the CLI
// through Node directly so paths with spaces never pass through cmd.exe.
export function runNpm(args, options) {
  return process.platform === 'win32'
    ? execFileSync(
        process.execPath,
        [
          join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
          ...args,
        ],
        options
      )
    : execFileSync('npm', args, options);
}

// Development targets can pack locally. Release checks must consume the
// candidate selected by preparation, including when Nx schedules a prerequisite.
export function packageArchive(cwd, temporary) {
  const manifest = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  const supplied = process.env.RELEASE_ARCHIVES;
  let archive;
  if (supplied !== undefined) {
    const item = JSON.parse(supplied)[manifest.name];
    assert(item, 'Missing release archive for ' + manifest.name);
    archive = item.file;
    assert.equal(
      createHash('sha256').update(readFileSync(archive)).digest('hex'),
      item.sha256,
      'Changed release archive'
    );
  } else {
    const [packed] = JSON.parse(
      runNpm(
        ['pack', '--ignore-scripts', '--json', '--pack-destination', temporary],
        {
          cwd,
          encoding: 'utf8',
          env: {
            ...process.env,
            npm_config_cache: join(temporary, 'npm-cache'),
          },
        }
      )
    );
    archive = join(temporary, packed.filename);
  }
  // Inspect the same bytes consumers use. Avoid platform tar variants, shell
  // quoting and newline-delimited listings. npm packs regular files only.
  const entries = new Map();
  list({
    file: archive,
    sync: true,
    strict: true,
    onReadEntry(entry) {
      const [prefix, ...parts] = entry.path.split('/');
      assert(
        prefix === 'package' &&
          parts.length &&
          entry.type === 'File' &&
          parts.every(
            (part) => part && !/[\\:\r\n]/.test(part) && !/[ .]$/.test(part)
          ),
        'Unsafe package entry: ' + entry.path
      );
      const name = parts.join('/');
      assert(!entries.has(name), 'Duplicate package entry: ' + name);
      const chunks = [];
      entry.on('data', (chunk) => chunks.push(chunk));
      entry.on('end', () => entries.set(name, Buffer.concat(chunks)));
    },
  });
  const packed = JSON.parse(entries.get('package.json'));
  assert.deepEqual(packed, manifest, 'Packed manifest mismatch');
  return { archive, files: [...entries.keys()], manifest, entries };
}
