import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative } from 'node:path';

const [mode, archives, npm, vite] = process.argv.slice(2);
const names = ['modeling-core', 'modeling-metamodel'];
const json = (file) => JSON.parse(readFileSync(file));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const installed = (name) => 'node_modules/@anarchitects/' + name;
const execute = (cli, ...args) =>
  execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const install = (...args) =>
  execute(
    npm,
    ...args,
    '--offline',
    '--ignore-scripts',
    '--no-audit',
    '--no-fund'
  );
assert.deepEqual(readdirSync(process.env.PATH), ['node']);
const saved = mode === 'baseline' ? undefined : json('baseline.json');
if (mode === 'restore') {
  writeFileSync('package.json', saved.manifest);
  writeFileSync('package-lock.json', saved.lock);
} else {
  const dependencies = Object.fromEntries(
    names.map((name) => [
      '@anarchitects/' + name,
      'file:' + relative('.', join(archives, name + '.tgz')),
    ])
  );
  writeFileSync(
    'package.json',
    JSON.stringify({ private: true, type: 'module', dependencies })
  );
  // Both pairs have the same versions. Never let a prior lock select one.
  install('install', '--package-lock-only');
}
const lock = readFileSync('package-lock.json', 'utf8');
for (const name of names) {
  const pkg = JSON.parse(lock).packages[installed(name)];
  const bytes = readFileSync(join(archives, name + '.tgz'));
  assert.equal(
    pkg.integrity,
    'sha512-' + createHash('sha512').update(bytes).digest('base64')
  );
}
install('ci');
assert.equal(readFileSync('package-lock.json', 'utf8'), lock);
const files = {};
const modules = new Map();
for (const name of names) {
  const dir = installed(name);
  const pkg = json(dir + '/package.json');
  assert.equal(pkg.version, '0.1.1');
  assert.equal(pkg.name, '@anarchitects/' + name);
  assert.deepEqual(pkg.exports['.'].default, pkg.exports['./wasm']);
  assert.equal(pkg.exports['./wasm'].import, './wasm/index.mjs');
  if (name === 'modeling-metamodel')
    assert.equal(pkg.dependencies['@anarchitects/modeling-core'], '0.1.1');
  for (const entry of readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (entry.isDirectory()) continue;
    assert(entry.isFile());
    const file = join(entry.parentPath, entry.name);
    const sha = digest(readFileSync(file));
    if (file.endsWith('/wasm/backend_bg.wasm')) modules.set(sha, name);
    if (!/\/wasm\/backend(?:\.mjs|_bg\.wasm)$/.test(file)) files[file] = sha;
  }
}
assert.equal(modules.size, 2);
if (mode === 'baseline') {
  writeFileSync(
    'baseline.json',
    JSON.stringify({
      files,
      manifest: readFileSync('package.json', 'utf8'),
      lock,
    })
  );
  process.exit(0);
}
assert.deepEqual(files, saved.files);
if (mode === 'restore') assert.equal(lock, saved.lock);
console.log(
  mode,
  process.version,
  'npm',
  execute(npm, '--version').trim(),
  execute(vite, '--version').trim()
);
execute(vite, 'build');
const prefix = '/' + randomUUID() + '/';
const assets = new Map();
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
};
for (const entry of readdirSync('dist', {
  recursive: true,
  withFileTypes: true,
})) {
  if (entry.isDirectory()) continue;
  const file = join(entry.parentPath, entry.name);
  assert(mime[extname(file)]);
  assets.set(prefix + relative('dist', file), readFileSync(file));
}
const requests = { 'modeling-core': 0, 'modeling-metamodel': 0 };
const done = Promise.withResolvers();
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const route = prefix + 'result/';
  if (req.method === 'POST' && req.url.startsWith(route)) {
    res.end();
    done.resolve({
      result: decodeURIComponent(req.url.slice(route.length)),
      agent: req.headers['user-agent'],
    });
    return;
  }
  const bytes = assets.get(req.url);
  if (!bytes) {
    res.writeHead(404).end();
    return;
  }
  const ext = extname(req.url);
  res.setHeader('Content-Type', mime[ext]);
  if (ext === '.wasm') {
    const name = modules.get(digest(bytes));
    if (!name) {
      done.reject(new Error('Unrecognized WASM'));
      res.writeHead(500).end();
      return;
    }
    requests[name]++;
    if (name === 'modeling-metamodel') {
      if (requests[name] === 1) {
        res.writeHead(503).end();
        return;
      }
      if (requests[name] === 2) {
        res.end('invalid');
        return;
      }
    }
  }
  res.end(bytes);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const timeout = setTimeout(
  () => done.reject(new Error('Safari timed out ' + JSON.stringify(requests))),
  60000
);
try {
  execFileSync('/usr/bin/open', [
    '-g',
    '-b',
    'com.apple.Safari',
    'http://127.0.0.1:' + server.address().port + prefix + 'index.html',
  ]);
  const { result, agent } = await done.promise;
  assert.match(agent, /Version\/[\d.]+.*Safari\//);
  assert.equal(result, '001 catalog');
  assert.deepEqual(requests, { 'modeling-core': 1, 'modeling-metamodel': 3 });
  console.log(mode, agent, result, requests);
} finally {
  clearTimeout(timeout);
  server.close();
  server.closeAllConnections();
}
