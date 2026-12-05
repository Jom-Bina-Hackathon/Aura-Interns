import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Runs the Vercel functions in /api inside the Vite dev server, so `npm run dev`
 * works end to end without the Vercel CLI. Production uses Vercel itself.
 */
function devApi(): Plugin {
  return {
    name: 'anchor-dev-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const m = url.pathname.match(/^\/api\/([a-z]+)$/);
        if (!m) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${m[1]}.ts`);
          const r = req as IncomingMessage & { query: Record<string, string>; body?: unknown };
          r.query = Object.fromEntries(url.searchParams);
          const ctype = String(req.headers['content-type'] || '');
          if (ctype.includes('application/json')) {
            const chunks: Buffer[] = [];
            for await (const c of req) chunks.push(c as Buffer);
            r.body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
          }
          const out = res as ServerResponse & {
            status: (n: number) => typeof out;
            json: (b: unknown) => void;
            send: (b: unknown) => void;
          };
          out.status = (n: number) => ((res.statusCode = n), out);
          out.json = (b: unknown) => {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(b));
          };
          out.send = (b: unknown) => res.end(b as Buffer);
          await mod.default(r, out);
        } catch (e) {
          res.statusCode = 500;
          res.end(String(e));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Make server-only vars from .env available to the dev API (never bundled into the client).
  const env = loadEnv(mode, process.cwd(), '');
  for (const k of Object.keys(env)) if (k.startsWith('ILMU_') && !process.env[k]) process.env[k] = env[k];
  return {
    plugins: [react(), devApi()],
    server: { host: true, port: 5173 },
  };
});
