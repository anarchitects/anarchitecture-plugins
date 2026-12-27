// Inspect the modules Vite actually resolved, including modules removed
// during tree shaking. The npm packages also contain Node-only entry points.
import assert from 'node:assert/strict';

export default {
  base: './',
  build: { target: 'esnext', assetsInlineLimit: 0 },
  plugins: [
    {
      name: 'verify-modeling-browser',
      generateBundle() {
        const ids = [...this.getModuleIds()];
        for (const name of ['modeling-core', 'modeling-metamodel']) {
          const base = '/@anarchitects/' + name + '/';
          const modules = ids
            .filter((id) => id.includes(base))
            .map((id) => id.split(base)[1]);
          for (const file of [
            'index.mjs',
            'loader.mjs',
            'adapter.mjs',
            'backend.mjs',
          ])
            assert(modules.includes('wasm/' + file), name + ' missing ' + file);
          for (const file of modules) assert.match(file, /^wasm\/[^/]+\.mjs$/);
        }
        assert(
          !ids.some((id) => id.includes('/native/') || id.endsWith('.node'))
        );
      },
    },
  ],
};
