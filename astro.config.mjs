// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';

const NETLIFY_FUNCTIONS = new Map([
  ['/.netlify/functions/animelist', path.resolve(process.cwd(), 'netlify/functions/animelist.mjs')],
  ['/.netlify/functions/anilist-list', path.resolve(process.cwd(), 'netlify/functions/anilist-list.mjs')],
]);

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
}

function netlifyFunctionsDevPlugin() {
  return {
    name: 'netlify-functions-dev',
    /** @param {{ middlewares: { use: (fn: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => void | Promise<void>) => void } }} server */
    configureServer(server) {
      loadDotEnv();
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) {
          next();
          return;
        }
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        const fnPath = NETLIFY_FUNCTIONS.get(url.pathname);
        if (!fnPath) {
          next();
          return;
        }
        try {
          const stat = fs.statSync(fnPath);
          const mod = await import(`${pathToFileURL(fnPath).href}?t=${stat.mtimeMs}`);
          const response = await mod.default(new Request(url.href, { method: req.method || 'GET' }));
          res.statusCode = response.status;
          response.headers.forEach((/** @type {string} */ value, /** @type {string} */ key) => {
            res.setHeader(key, value);
          });
          res.end(await response.text());
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Function invocation failed',
            })
          );
        }
      });
    },
  };
}

// https://astro.build/config
export default defineConfig({
  site: "https://www.opguessr.com",
  vite: {
    plugins: [tailwindcss(), netlifyFunctionsDevPlugin()],
    // @astrojs/react delegates to @astrojs/react-renderer under pnpm; ensure Vite pre-bundles CJS react-dom/client in dev.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client'],
    },
  },
  integrations: [react(), sitemap()]
});
