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
  ['/.netlify/functions/community-submit', path.resolve(process.cwd(), 'netlify/functions/community-submit.mjs')],
  ['/.netlify/functions/community-archive', path.resolve(process.cwd(), 'netlify/functions/community-archive.mjs')],
  ['/.netlify/functions/community-score', path.resolve(process.cwd(), 'netlify/functions/community-score.mjs')],
]);

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      const val = match[2].replace(/^["']|["']$/g, '').trim();
      if (val) process.env[match[1]] = val;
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
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (Array.isArray(value)) {
              for (const item of value) headers.append(key, item);
            } else if (typeof value === 'string') {
              headers.set(key, value);
            }
          }
          if (!headers.has('x-nf-client-connection-ip')) {
            headers.set('x-nf-client-connection-ip', req.socket?.remoteAddress || '127.0.0.1');
          }
          const method = (req.method || 'GET').toUpperCase();
          /** @type {RequestInit} */
          const init = { method, headers };
          if (method !== 'GET' && method !== 'HEAD') {
            const chunks = [];
            for await (const chunk of req) {
              chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
            }
            if (chunks.length > 0) {
              init.body = Buffer.concat(chunks);
            }
          }
          const response = await mod.default(new Request(url.href, init));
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
