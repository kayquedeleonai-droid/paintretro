import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';

const VERSION = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');

// Generates dist/sw.js (with the list of built files to cache offline) and dist/version.json.
function pwa() {
  return {
    name: 'paintretro-pwa',
    apply: 'build',
    closeBundle() {
      const dist = path.resolve('dist'); const files = [];
      const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else files.push('/' + path.relative(dist, p).split(path.sep).join('/')); } };
      walk(dist);
      const assets = ['/', ...files.filter((f) => !/^\/(sw\.js|_headers|version\.json)$/.test(f) && !f.endsWith('.map'))];
      const tpl = fs.readFileSync('sw-template.js', 'utf8').replaceAll('__VERSION__', VERSION).replace('__ASSETS__', JSON.stringify(assets));
      fs.writeFileSync(path.join(dist, 'sw.js'), tpl);
      fs.writeFileSync(path.join(dist, 'version.json'), JSON.stringify({ version: VERSION }));
    },
  };
}

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  build: { chunkSizeWarningLimit: 1500, target: 'es2022' },
  plugins: [pwa()],
});
