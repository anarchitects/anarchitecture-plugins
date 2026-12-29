import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { receipt } from './native';
import { digest } from './native-inputs';
import { reserveOutput, sourceFile } from './native-stage';

// Only the intermediate directory is restored by Nx. The check and the
// consumer-facing publication must run on every invocation, even on hits.
export function localArtifacts(
  root: string,
  outputPath: string,
  suffix: '-generated' | '-compiled',
  label: string,
  names: string[],
  key: () => string,
  executables = new Set<string>()
) {
  const output = join(root, outputPath);
  const generated = output + suffix;
  const inputs = output + '-inputs';
  const inputFile = 'key.txt';

  function check() {
    const writer = reserveOutput(root, inputs, [inputFile]);
    try {
      reserveOutput(root, output, names).cleanup();
      reserveOutput(root, generated, [...names, receipt]).cleanup();
      writeFileSync(join(writer.pending, inputFile), key(), { flag: 'wx' });
      writer.commit();
    } finally {
      writer.cleanup();
    }
  }

  function verifyKey(current: string) {
    const expected = sourceFile(
      root,
      join(inputs, inputFile),
      label + ' input digest'
    );
    if (readFileSync(expected, 'utf8') !== current)
      throw new Error(
        label + ' inputs changed during the build. Retry without localCache.'
      );
  }

  function signature(dir: string, destination?: string, scratch?: string) {
    const current = key();
    verifyKey(current);
    const hashes = names.map((name) => {
      const bytes = readFileSync(
        sourceFile(root, join(dir, name), label + ' output')
      );
      if (scratch && bytes.includes(basename(scratch)))
        throw new Error(
          label +
            ' embeds a temporary build path in ' +
            name +
            '. Remove localCache.'
        );
      if (destination)
        writeFileSync(join(destination, name), bytes, {
          flag: 'wx',
          mode: executables.has(name) ? 0o755 : 0o666,
        });
      return digest(bytes);
    });
    return digest(JSON.stringify([current, hashes]));
  }

  function publish() {
    const writer = reserveOutput(root, output, names);
    try {
      const marker = sourceFile(
        root,
        join(generated, receipt),
        label + ' receipt'
      );
      if (
        readdirSync(generated).length !== names.length + 1 ||
        readFileSync(marker, 'utf8') !== signature(generated, writer.pending)
      )
        throw new Error(
          label + ' digest mismatch. Rebuild without localCache.'
        );
      writer.commit();
    } finally {
      writer.cleanup();
    }
  }
  function seal(dir: string, scratch?: string) {
    writeFileSync(join(dir, receipt), signature(dir, undefined, scratch), {
      flag: 'wx',
    });
  }

  return { check, signature, verifyKey, seal, publish };
}
