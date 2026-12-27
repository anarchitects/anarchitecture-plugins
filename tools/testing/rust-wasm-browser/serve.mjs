// Exercise all three clean Vite builds in distinct URL spaces in one Safari tab.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const prefix = '/' + randomUUID() + '/';
const restored = process.argv.includes('--restored');
const builds = restored
  ? { baseline: 'dist/app' }
  : {
      baseline: 'dist/baseline',
      web: 'dist/web-edit',
      semantic: 'dist/app',
    };
const mime = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.wasm': 'application/wasm',
};
const assets = new Map();
const requests = new Set();
let baselineFetches = 0;
const results = {};
let safari;
const done = Promise.withResolvers();
for (const [name, dir] of Object.entries(builds)) {
  for (const file of readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (file.isDirectory()) continue;
    assert(file.isFile() && mime[extname(file.name)], file.name);
    const path = join(file.parentPath, file.name);
    assets.set(
      prefix + name + '/' + path.slice(dir.length + 1),
      readFileSync(path)
    );
  }
}
const server = createServer((req, res) => {
  const url = req.url;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' && url === prefix) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(
      '<title>nx-rust browser check</title>' +
        Object.keys(builds)
          .map((name) => '<iframe src="./' + name + '/index.html"></iframe>')
          .join('')
    );
  }
  if (req.method === 'GET' && assets.has(url)) {
    if (url.startsWith(prefix + 'baseline/') && url.endsWith('.wasm')) {
      baselineFetches++;
      // Exercise the guide's one retry on fresh builds.
      if (!restored && baselineFetches === 1) return res.writeHead(503).end();
    }
    requests.add(url);
    res.setHeader('Content-Type', mime[extname(url)]);
    return res.end(assets.get(url));
  }
  for (const name of Object.keys(builds)) {
    const route = prefix + name + '/result/';
    if (req.method === 'POST' && url.startsWith(route)) {
      res.end();
      const agent = req.headers['user-agent'] ?? '';
      safari = /Version\/([\d.]+).*Safari\//.exec(agent)?.[1];
      if (!safari)
        return done.reject(new Error('Unexpected browser: ' + agent));
      results[name] = url.slice(route.length);
      if (Object.keys(results).length === Object.keys(builds).length)
        done.resolve();
      return;
    }
  }
  res.writeHead(404).end();
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const timeout = setTimeout(
  () => done.reject(new Error('Safari timed out: ' + JSON.stringify(results))),
  60000
);
try {
  execFileSync('open', [
    '-g',
    '-b',
    'com.apple.Safari',
    'http://127.0.0.1:' + server.address().port + prefix,
  ]);
  await done.promise;
  assert.equal(baselineFetches, restored ? 1 : 2);
  assert.deepEqual(
    results,
    restored
      ? { baseline: '42' }
      : { baseline: '42', web: '43', semantic: '44' }
  );
  const hashes = {};
  for (const name of Object.keys(builds)) {
    const files = [...requests].filter((path) =>
      path.startsWith(prefix + name + '/')
    );
    assert(files.some((file) => file.endsWith('.js')));
    const modules = files.filter((file) => file.endsWith('.wasm'));
    assert.equal(modules.length, 1);
    hashes[name] = createHash('sha256')
      .update(assets.get(modules[0]))
      .digest('hex');
  }
  writeFileSync('browser.json', JSON.stringify({ safari, results, hashes }));
} finally {
  clearTimeout(timeout);
  server.close();
  server.closeAllConnections();
}
