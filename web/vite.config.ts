import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * The two plain scripts in public/ (theme-init.js, intro.js) keep their names, so index.html asks for them with a
 * stamp of their content: after a deploy every browser loads the new one at once, never a copy it kept.
 */
function stampPublicScripts(): Plugin {
  return {
    name: 'oto-stamp-public-scripts',
    transformIndexHtml(html) {
      return html.replace(/src="\/(theme-init|intro)\.js"/g, (_m, name: string) => {
        const file = path.resolve(import.meta.dirname, 'public', `${name}.js`);
        const v = createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10);
        return `src="/${name}.js?v=${v}"`;
      });
    },
  };
}

/** Miko's Screening 112 app (public/s112/report.html, 7 MB) also goes out compressed: the server sends the .br or .gz copy. */
function compressS112(): Plugin {
  return {
    name: 'oto-compress-s112',
    apply: 'build',
    closeBundle() {
      const file = path.resolve(import.meta.dirname, 'dist', 's112', 'report.html');
      if (!fs.existsSync(file)) return;
      const raw = fs.readFileSync(file);
      fs.writeFileSync(`${file}.br`, zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }));
      fs.writeFileSync(`${file}.gz`, zlib.gzipSync(raw, { level: 9 }));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), stampPublicScripts(), compressS112()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
});
